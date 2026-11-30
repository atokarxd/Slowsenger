import { DestroyRef, Injectable, computed, inject, signal } from '@angular/core';
import type { RealtimeChannel } from '@supabase/supabase-js';
import { Observable, forkJoin, from, map, switchMap, tap } from 'rxjs';
import { ToastService } from '../toast/toast.service';
import { SlowsengerDataService } from '../supabase/slowsenger-data.service';
import { SupabaseService } from '../supabase/supabase.service';
import { AppUserSummary } from '../supabase/supabase.types';
import { Commitment } from './commitment';
import { COMMITMENT_COLUMNS, CommitmentRow, toActionPayload, toCommitment } from './commitment-rows';
import { CommitmentAction, transition } from './lifecycle';

/** A commitment invite: set up by hand and sent into the chat as a card (it starts as a proposal). */
export interface InviteDraft {
  title: string;
  owner: AppUserSummary | null;
  /** Into a group (partner.members): the people named, one part each; owner is not used then. */
  owners?: AppUserSummary[];
  due: string | null;
  hasTime: boolean;
  partner: AppUserSummary;
}

/** The plain text of an invite card, for message previews. */
export function inviteSummary(title: string): string {
  return `Commitment invite: ${title}`;
}

/** The plain text of a suggestion's card, for message previews (the same as the server's). */
export function suggestionSummary(title: string): string {
  return `Suggested commitment: ${title}`;
}

/** A commitment added by hand from a chat message (it starts as a proposal). */
export interface CommitmentDraft {
  title: string;
  owner: AppUserSummary | null;
  due: string | null;
  hasTime: boolean;
  /** The chat partner and the message it comes from. */
  partner: AppUserSummary;
  message: { id: string; text: string; sentByMe: boolean };
}

// The commitments live in Supabase (supabase/migrations/20261116_commitments.sql): both people of
// the conversation can read them, and every change goes through a database function that checks
// the lifecycle rules and the permissions. The same rules run here first, so the screen answers at
// once; the server has the last word, and what it says replaces the guess.
@Injectable({ providedIn: 'root' })
export class CommitmentService {
  private readonly data = inject(SlowsengerDataService);
  private readonly supabaseBase = inject(SupabaseService);
  private readonly toast = inject(ToastService);

  private readonly profiles = signal<AppUserSummary[]>([]);
  /** The signed-in user's groups, for where a group commitment was said. */
  private readonly groups = signal<AppUserSummary[]>([]);
  private readonly store = signal<Commitment[]>([]);

  /** The signed-in user. */
  readonly me = signal<AppUserSummary | null>(null);
  readonly myId = computed(() => this.me()?.id ?? null);
  /** Commitments from the signed-in user's conversations. */
  readonly commitments = this.store.asReadonly();

  /** Changes to the signed-in user's commitments as they happen (the other person accepting an invite, say). */
  private channel: RealtimeChannel | null = null;

  constructor() {
    inject(DestroyRef).onDestroy(() => this.unsubscribe());
  }

  private get supabase() {
    return this.supabaseBase.client;
  }

  /** Loads the commitments into `commitments` (and returns them), and follows their changes from then on. */
  load(): Observable<Commitment[]> {
    return forkJoin({
      profiles: this.data.listProfiles(), profile: this.data.getProfile(), rows: this.fetch(), groups: this.data.getGroups(),
    }).pipe(
      map(({ profiles, profile, rows, groups }) => {
        this.profiles.set(profiles);
        this.groups.set(groups);
        this.me.set(profiles.find((p) => p.id === profile?.id) ?? null);
        return rows.map((row) => this.toCommitment(row));
      }),
      tap((commitments) => {
        this.store.set(commitments);
        this.subscribe();
      }),
    );
  }

  /**
   * Sends an invite: a proposal both people see, and a card in the chat that shows it, made together by
   * the send_commitment_invite database function. The owner (who is to do it) accepts or rejects it on the card.
   */
  invite(draft: InviteDraft): Observable<Commitment> {
    const title = draft.title.trim();
    if (draft.partner.members) return this.inviteGroup(draft, title);
    const request = this.supabase.rpc('send_commitment_invite', {
      p_partner_id: draft.partner.id,
      p_title: title,
      p_owner_id: draft.owner?.id ?? null,
      p_due: draft.due,
      p_has_time: draft.hasTime,
      p_content: inviteSummary(title),
    });
    return from(request).pipe(
      map(({ data, error }) => {
        if (error) throw error;
        return data as string;
      }),
      switchMap((id) => this.fetchOne(id)),
      map((row) => {
        if (!row) throw new Error('The new commitment could not be read back.');
        const commitment = this.toCommitment(row);
        this.put(commitment);
        return commitment;
      }),
    );
  }

  /**
   * An invite into a group (send_group_commitment_invite): a part for each person named, sharing one
   * bundle id, and one card in the group. Returns the part the card shows (the first by owner id).
   */
  private inviteGroup(draft: InviteDraft, title: string): Observable<Commitment> {
    const request = this.supabase.rpc('send_group_commitment_invite', {
      p_group_id: draft.partner.id,
      p_title: title,
      p_owner_ids: [...new Set((draft.owners ?? []).map((person) => person.id))],
      p_due: draft.due,
      p_has_time: draft.hasTime,
      p_content: inviteSummary(title),
    });
    return from(request).pipe(
      map(({ data, error }) => {
        if (error) throw error;
        return data as string;
      }),
      switchMap((bundleId) => this.fetchBundle(bundleId)),
      map((rows) => {
        if (!rows.length) throw new Error('The new commitment could not be read back.');
        const parts = rows.map((row) => this.toCommitment(row));
        parts.forEach((part) => this.put(part));
        return [...parts].sort((a, b) => (a.owner?.id ?? '').localeCompare(b.owner?.id ?? ''))[0];
      }),
    );
  }

  /** Live changes of the commitments the signed-in user may read (the database sends only those). */
  private subscribe(): void {
    if (this.channel) return;
    this.channel = this.supabase
      .channel('commitments')
      .on('postgres_changes', { event: '*', schema: 'public', table: 'commitments' }, (payload) => {
        const id = ((payload.new as { id?: string } | null)?.id ?? (payload.old as { id?: string } | null)?.id) ?? null;
        if (id) this.reload(id);
      })
      .subscribe();
  }

  private unsubscribe(): void {
    if (this.channel) void this.supabase.removeChannel(this.channel);
    this.channel = null;
  }

  /**
   * After the signed-in user sent partner (a person or a group) a message: the recognizer's suggestions
   * from it, each a proposal from nobody (origin 'detected') with a card from the app in their chat, which
   * the person concerned accepts or rejects there (in a group, each owner their own part). The Edge Function
   * recognize-commitments does it with the AI, only where everyone in the conversation has turned on AI
   * suggestions; the commitments and cards come in through realtime. Returns how many it suggested.
   */
  recognize(partner: AppUserSummary): Observable<number> {
    return this.data.recognizeCommitments(partner);
  }

  /** Runs a lifecycle action as the signed-in user. Returns why it was refused, or null. */
  apply(id: string, action: CommitmentAction): string | null {
    const actorId = this.myId();
    const commitment = this.store().find((c) => c.id === id);
    if (!actorId || !commitment) return 'Commitment not found.';
    const result = transition(commitment, action, { actorId, now: new Date() });
    if (!result.ok) return result.error;
    this.put({ ...result.commitment, ownedByMe: result.commitment.owner?.id === actorId });

    const request = this.supabase.rpc('apply_commitment_action', {
      p_commitment_id: id,
      p_action: action.type,
      p_payload: toActionPayload(action),
    });
    from(request).pipe(
      map(({ error }) => {
        if (error) throw error;
      }),
    ).subscribe({
      next: () => this.reload(id),
      error: (error: { message?: string }) => {
        // Refused (the other person got there first, say) or not sent: back to what the server has
        this.put(commitment);
        this.toast.show(error.message || 'Could not save the change.', 'error', 5000);
        this.reload(id);
      },
    });
    return null;
  }

  /** Adds a proposal linked to a chat message; the owner still has to accept it. */
  create(draft: CommitmentDraft): Observable<Commitment> {
    const request = this.supabase.rpc('create_commitment', {
      p_partner_id: draft.partner.id,
      p_title: draft.title.trim(),
      p_owner_id: draft.owner?.id ?? null,
      p_due: draft.due,
      p_has_time: draft.hasTime,
      p_source_message_id: draft.message.id,
    });
    return from(request).pipe(
      map(({ data, error }) => {
        if (error) throw error;
        return data as string;
      }),
      switchMap((id) => this.fetchOne(id)),
      map((row) => {
        if (!row) throw new Error('The new commitment could not be read back.');
        const commitment = this.toCommitment(row);
        this.put(commitment);
        return commitment;
      }),
    );
  }

  /** "You" for the signed-in user, otherwise the person's name. */
  nameOf(userId: string | null): string {
    if (!userId) return 'nobody';
    if (userId === this.myId()) return 'You';
    return this.profiles().find((p) => p.id === userId)?.name ?? 'someone';
  }

  private toCommitment(row: CommitmentRow): Commitment {
    return toCommitment(row, (userId) => this.profiles().find((p) => p.id === userId), this.myId(),
      (groupId) => this.groups().find((g) => g.id === groupId)?.name);
  }

  /** Replaces the commitment with the same id, or adds it. */
  private put(commitment: Commitment): void {
    this.store.update((commitments) => commitments.some((c) => c.id === commitment.id)
      ? commitments.map((c) => (c.id === commitment.id ? commitment : c))
      : [...commitments, commitment]);
  }

  /** Takes the commitment as the server has it now. */
  private reload(id: string): void {
    this.fetchOne(id).subscribe({
      next: (row) => {
        if (row) this.put(this.toCommitment(row));
        else this.store.update((commitments) => commitments.filter((c) => c.id !== id));
      },
      error: () => undefined, // the next load brings it
    });
  }

  private fetch(): Observable<CommitmentRow[]> {
    return from(
      this.supabase
        .from('commitments')
        .select(COMMITMENT_COLUMNS)
        .order('created_at', { ascending: true })
    ).pipe(
      map(({ data, error }) => {
        if (error) throw error;
        return (data ?? []) as unknown as CommitmentRow[];
      }),
    );
  }

  private fetchBundle(bundleId: string): Observable<CommitmentRow[]> {
    return from(this.supabase.from('commitments').select(COMMITMENT_COLUMNS).eq('bundle_id', bundleId)).pipe(
      map(({ data, error }) => {
        if (error) throw error;
        return (data ?? []) as unknown as CommitmentRow[];
      }),
    );
  }

  private fetchOne(id: string): Observable<CommitmentRow | null> {
    return from(this.supabase.from('commitments').select(COMMITMENT_COLUMNS).eq('id', id).maybeSingle()).pipe(
      map(({ data, error }) => {
        if (error) throw error;
        return data as unknown as CommitmentRow | null;
      }),
    );
  }
}
