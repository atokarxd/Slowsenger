import { AppUserSummary } from '../supabase/supabase.types';

// Commitments ("vállalások") recognised in conversations. This is the thesis part of the app,
// kept apart from the chat code it builds on.

/** Month names, weekday names and dates in the calendar views follow this locale (e.g. 'hu-HU'). */
export const DATE_LOCALE = 'en-GB';

/**
 * proposed → accepted → completed / rejected / overdue, plus withdrawn (docs/BUSINESS_RULES.md).
 * A proposal only becomes a commitment once the person concerned accepts it, an overdue
 * commitment can still be completed, and a withdrawn one stays on record.
 */
export type CommitmentStatus = 'proposed' | 'accepted' | 'completed' | 'rejected' | 'withdrawn' | 'overdue';

/** The chat message a commitment was recognised in. */
export interface CommitmentSource {
  threadTitle: string;
  authorName: string;
  sentByMe: boolean;
  text: string;
  /** Id of the message (the same for everyone in the conversation) and its thread; null if not found. */
  messageId: string | null;
  threadId: string | null;
}

/** What a change proposal would set; fields left out stay as they are. */
export interface CommitmentChange {
  title?: string;
  due?: string | null;
  hasTime?: boolean;
  owner?: AppUserSummary;
}

/** One entry of a commitment's history. The history is only ever appended to. */
export interface CommitmentEvent {
  at: string;
  actorId: string;
  action: string;
  from: CommitmentStatus;
  to: CommitmentStatus;
  reason?: string;
  /** For changes: the values before and after. */
  before?: CommitmentChange;
  after?: CommitmentChange;
}

export interface Commitment {
  id: string;
  title: string;
  /** null when the conversation does not say who: it has to be clarified, not guessed. */
  owner: AppUserSummary | null;
  ownedByMe: boolean;
  /** ISO date-time; null when no deadline was agreed. */
  due: string | null;
  /** false: due by the end of that day. */
  hasTime: boolean;
  status: CommitmentStatus;
  /** detected: suggested by the recogniser from a message; manual: added by a user. */
  origin: 'detected' | 'manual';
  /** null for commitments added manually without a message. */
  source: CommitmentSource | null;
  /** Who added it (null: the recogniser), and who asked for it (null: taken on unasked). */
  createdBy: string | null;
  requestedBy: string | null;
  /** A change waiting for acceptance; the commitment keeps its current values until then. */
  pendingChange: { change: CommitmentChange; proposedBy: string; at: string } | null;
  history: CommitmentEvent[];
  /**
   * Made in a group (null or left out: in a direct conversation). Every member of the group can read it,
   * but it is only the business of its owner and whoever asked for it (concernsMe).
   */
  groupId?: string | null;
  /**
   * Several owners ("Anna and Péter do it"): one part each, sharing this id. Each owner accepts, rejects,
   * completes or withdraws their own part alone; one card in the group shows them all (partsOf).
   */
  bundleId?: string | null;
}

export const STATUS_LABELS: Record<CommitmentStatus, string> = {
  proposed: 'Needs confirmation',
  accepted: 'Accepted',
  completed: 'Completed',
  rejected: 'Rejected',
  withdrawn: 'Withdrawn',
  overdue: 'Overdue',
};

/** When the commitment is due: the end of the day if no time was given. */
export function deadlineOf(commitment: Commitment): Date | null {
  if (!commitment.due) return null;
  const deadline = new Date(commitment.due);
  if (!commitment.hasTime) deadline.setHours(23, 59, 59, 999);
  return deadline;
}

/** The status to show: an accepted commitment past its deadline is overdue. */
export function effectiveStatus(commitment: Commitment, now: Date = new Date()): CommitmentStatus {
  const deadline = deadlineOf(commitment);
  if (commitment.status === 'accepted' && deadline && deadline < now) return 'overdue';
  return commitment.status;
}

/**
 * Whether the commitment is the signed-in user's business: theirs to do, or asked for or added by them.
 * Everything of a direct conversation is (only its two people can read it). Of a group commitment the
 * other members read the parts too, on its card, but they stay out of their calendar.
 */
export function concernsMe(commitment: Commitment, myId: string | null): boolean {
  if (!commitment.groupId) return true;
  return !!myId && (commitment.owner?.id === myId || commitment.requestedBy === myId || commitment.createdBy === myId);
}

/** All parts of the commitment's group commitment, owners in name order; itself alone if it has none. */
export function partsOf(commitment: Commitment, all: Commitment[]): Commitment[] {
  if (!commitment.bundleId) return [commitment];
  const parts = all.filter((c) => c.bundleId === commitment.bundleId);
  if (!parts.some((c) => c.id === commitment.id)) parts.push(commitment);
  return parts.sort((a, b) => (a.owner?.name ?? '').localeCompare(b.owner?.name ?? ''));
}

/**
 * Where a commitment of several parts stands as a whole: proposed while anyone still has to decide; then
 * accepted (overdue if a part taken on is late) until every part taken on is completed; withdrawn if all
 * who took it on gave it back, rejected if nobody took it on. For one part, its own status.
 */
export function overallStatus(parts: Commitment[], now: Date = new Date()): CommitmentStatus {
  const statuses = parts.map((part) => effectiveStatus(part, now));
  const order: CommitmentStatus[] = ['proposed', 'overdue', 'accepted', 'completed', 'withdrawn'];
  return order.find((status) => statuses.includes(status)) ?? 'rejected';
}

/** "Anna", "Anna and Béla", "Anna, Béla and Cili", "Anna, Béla and 2 others". */
export function namesLine(names: string[]): string {
  if (names.length <= 1) return names[0] ?? '';
  if (names.length > 3) return `${names.slice(0, 2).join(', ')} and ${names.length - 2} others`;
  return `${names.slice(0, -1).join(', ')} and ${names.at(-1)}`;
}

/** Earliest deadline first; commitments without a deadline last. */
export function compareByDeadline(a: Commitment, b: Commitment): number {
  const time = (commitment: Commitment) => deadlineOf(commitment)?.getTime() ?? Number.MAX_SAFE_INTEGER;
  return time(a) - time(b);
}

/** Local calendar day as 'YYYY-MM-DD'. */
export function dayKey(date: Date): string {
  const pad = (value: number) => String(value).padStart(2, '0');
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
}

/** Commitments with a deadline, by dayKey, earliest deadline first. Undated ones are left out. */
export function groupByDay(commitments: Commitment[]): Map<string, Commitment[]> {
  const byDay = new Map<string, Commitment[]>();
  for (const commitment of [...commitments].sort(compareByDeadline)) {
    if (!commitment.due) continue;
    const key = dayKey(new Date(commitment.due));
    byDay.set(key, [...(byDay.get(key) ?? []), commitment]);
  }
  return byDay;
}
