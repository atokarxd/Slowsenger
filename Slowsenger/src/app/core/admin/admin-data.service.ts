import { Injectable, inject } from '@angular/core';
import { EMPTY, Observable, catchError, concat, defer, distinctUntilChanged, map, merge, of, shareReplay, skip, switchMap } from 'rxjs';
import { DEFAULT_AVATAR } from '../default-avatar';
import { conversationKey } from '../supabase/conversation-key';
import { SupabaseService } from '../supabase/supabase.service';
import { AppUserSummary } from '../supabase/supabase.types';
import { AdminAction, AdminStats, AlertDetails, AlertPerson, AlertSummary, LogEntry, SystemStatus } from './admin.types';

// The administration (docs/ADMINISTRATION.md) online: database functions (supabase/migrations/
// 20261218_administration.sql) that check who may take each step and that a reason is given, and log it; and
// the Edge Function moderate-alert for the AI summary. The same calls as the offline app's stand-in, so the
// pages are the same.

/** The actions on an alert; opening the details and lifting a ban have their own methods. */
export type AlertAction = Extract<AdminAction, 'dismiss' | 'warn' | 'sign-out-everywhere' | 'ban'>;

/** Until supabase/migrations/20261218_administration.sql has been run. */
const NOT_SET_UP = 'The administration is not set up on the server yet.';

/** What the list shows while the AI is still writing an alert's summary. */
const SUMMARY_PENDING = 'The summary is being written…';

type ServerSummary = AlertSummary & { needs_summary?: boolean };
type ServerPerson = Omit<AlertPerson, 'avatarUrl'> & { avatarUrl: string | null };
type ServerDetails = Omit<AlertDetails, 'person' | 'conversations'> & {
  needs_summary?: boolean;
  person: ServerPerson;
  conversations: Array<Omit<AlertDetails['conversations'][number], 'people'> & { people: ServerPerson[] }>;
};

@Injectable({ providedIn: 'root' })
export class AdminDataService {
  private readonly base = inject(SupabaseService);

  private get supabase() {
    return this.base.client;
  }

  /** Calls a database function; its error (an exception's text) becomes the error's message. */
  private call<T>(name: string, params?: Record<string, unknown>): Observable<T> {
    return defer(async () => {
      const { data, error } = await this.supabase.rpc(name, params);
      // PGRST202: no such function, the migration has not been run yet
      if (error) throw new Error(error.code === 'PGRST202' ? NOT_SET_UP : error.message);
      return data as T;
    });
  }

  /**
   * Whether the signed-in user is an administrator, again after each sign-in and sign-out (the taskbar,
   * adminGuard). The server tells; the first answer waits for the session to be read, so a reload of the
   * administration page is not turned away before it is known who is signed in.
   */
  readonly isAdmin$: Observable<boolean> = merge(
    defer(() => this.base.getSession()).pipe(map(({ data }) => data.session?.user.id ?? null)),
    this.base.user$.pipe(skip(1), map((user) => user?.id ?? null)),
  ).pipe(
    distinctUntilChanged(),
    switchMap((id) => (id ? this.call<boolean>('i_am_admin').pipe(map((admin) => admin === true), catchError(() => of(false))) : of(false))),
    shareReplay({ bufferSize: 1, refCount: false }),
  );

  // ─── Everyone ────────────────────────────────────────────────────────────────

  /**
   * Reports a person of a conversation the signed-in user is in, saying why (section 3). The last
   * messages of the conversation go with it; the AI sums the alert up right after, for the administrators.
   */
  report(reportedUserId: string, conversation: string, reason: string): Observable<void> {
    return this.call<string>('report_person', { p_reported_user_id: reportedUserId, p_conversation: conversation, p_reason: reason }).pipe(
      map((alertId) => {
        this.summarize(alertId).catch(() => undefined); // written again when an administrator looks, if this fails
      }),
    );
  }

  /** report(), for a conversation as the chat knows it: a person, or a group. */
  reportIn(conversation: Pick<AppUserSummary, 'id' | 'members'>, reportedUserId: string, reason: string): Observable<void> {
    return defer(() => this.base.getSession()).pipe(
      switchMap(({ data }) => {
        const me = data.session?.user.id;
        if (!me) throw new Error('User session not found');
        return this.report(reportedUserId, conversationKey(me, conversation), reason);
      }),
    );
  }

  /** Counts a page visit, without the person; and the signed-in person as active today (section 8). */
  recordVisit(page: string): void {
    // Only counted: nothing waits for it, and a visit not counted is no error
    this.supabase.rpc('record_visit', { p_page: page }).then(() => undefined, () => undefined);
  }

  /** The warnings the signed-in user has not seen yet; from now on they count as seen. */
  takeNotices(): Observable<string[]> {
    return defer(() => this.base.getSession()).pipe(
      switchMap(({ data }) => (data.session ? this.call<string[]>('take_my_notices') : of([]))),
      map((notices) => notices ?? []),
    );
  }

  // ─── Administrators only ─────────────────────────────────────────────────────

  /**
   * The alerts, newest news first, as the administrator first sees them: nothing that tells who (section 2).
   * Alerts with news their summary does not cover yet are summed up by the AI; then the list comes again.
   */
  alerts(): Observable<AlertSummary[]> {
    return this.call<ServerSummary[]>('admin_alert_list').pipe(
      switchMap((list) => {
        const pending = (list ?? []).filter((alert) => alert.needs_summary).map((alert) => alert.id);
        const first = of(list.map((alert) => this.summaryOf(alert)));
        if (!pending.length) return first;
        const again = defer(() => Promise.allSettled(pending.map((id) => this.summarize(id)))).pipe(
          switchMap(() => this.call<ServerSummary[]>('admin_alert_list')),
          map((next) => next.map((alert) => this.summaryOf(alert))),
          catchError(() => EMPTY), // a list that could not come again leaves the first one standing
        );
        return concat(first, again);
      }),
    );
  }

  /** The details of an alert, for a reason that goes into the log (section 2). */
  openDetails(alertId: string, reason: string): Observable<AlertDetails> {
    return this.call<ServerDetails>('admin_open_details', { p_alert_id: alertId, p_reason: reason }).pipe(map((details) => this.detailsOf(details)));
  }

  /** Dismisses the alert, or warns, signs out everywhere or bans its person (section 6). */
  act(alertId: string, action: AlertAction, reason: string, banDays: number | null = null): Observable<AlertDetails> {
    return this.call<ServerDetails>('admin_act', { p_alert_id: alertId, p_action: action, p_reason: reason, p_ban_days: banDays })
      .pipe(map((details) => this.detailsOf(details)));
  }

  /** Lets a banned person sign in again. */
  liftBan(alertId: string, reason: string): Observable<AlertDetails> {
    return this.call<ServerDetails>('admin_lift_ban', { p_alert_id: alertId, p_reason: reason }).pipe(map((details) => this.detailsOf(details)));
  }

  /** Every administrative step, newest first (section 7). */
  log(): Observable<LogEntry[]> {
    return this.call<LogEntry[]>('admin_log_entries').pipe(
      // A ban's end goes with bans only (null: for good)
      map((entries) => (entries ?? []).map((entry) => ({ ...entry, until: entry.action === 'ban' ? entry.until : undefined }))),
    );
  }

  /** Counts for today and the 6 days before it; none of them tells who (section 8). */
  stats(): Observable<AdminStats> {
    return this.call<AdminStats>('admin_stats');
  }

  system(): Observable<SystemStatus> {
    return this.call<Omit<SystemStatus, 'storedIn'>>('admin_system').pipe(map((status) => ({ ...status, storedIn: 'database' as const })));
  }

  /** When the AI key expires ('YYYY-MM-DD'), or null if unknown. */
  setAiKeyExpiry(date: string | null): Observable<void> {
    if (date !== null && !/^\d{4}-\d{2}-\d{2}$/.test(date)) return defer(() => { throw new Error('Please give a date.'); });
    return this.call<void>('admin_set_ai_key_expiry', { p_date: date });
  }

  // ─── Helpers ─────────────────────────────────────────────────────────────────

  /** Has the AI sum the alert up (the Edge Function moderate-alert). */
  private async summarize(alertId: string): Promise<void> {
    const { error } = await this.supabase.functions.invoke('moderate-alert', { body: { alert: alertId } });
    if (error) throw error;
  }

  private summaryOf(alert: ServerSummary): AlertSummary {
    const { needs_summary: _, ...summary } = alert;
    return { ...summary, summary: summary.summary || SUMMARY_PENDING };
  }

  private personOf(person: ServerPerson): AlertPerson {
    return { ...person, avatarUrl: person.avatarUrl ?? DEFAULT_AVATAR };
  }

  private detailsOf(details: ServerDetails): AlertDetails {
    const { needs_summary: _, ...rest } = details;
    return {
      ...rest,
      summary: rest.summary || SUMMARY_PENDING,
      person: this.personOf(rest.person),
      conversations: rest.conversations.map((conversation) => ({ ...conversation, people: conversation.people.map((p) => this.personOf(p)) })),
    };
  }
}
