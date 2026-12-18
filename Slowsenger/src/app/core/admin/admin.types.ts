// Administration (docs/ADMINISTRATION.md): the rows the offline stand-in keeps, and what the admin pages get.

export type AlertCategory = 'harassment' | 'fraud' | 'spam' | 'threat' | 'other';
export type AlertSeverity = 'low' | 'medium' | 'high';
/** new → opened (details seen) → dismissed or actioned (warned, signed out, banned). */
export type AlertStatus = 'new' | 'opened' | 'dismissed' | 'actioned';
/** Behaviour that is a warning sign on its own (signals.ts). */
export type SignalKind = 'many-new-people' | 'same-message';
export type AdminAction = 'open-details' | 'dismiss' | 'warn' | 'sign-out-everywhere' | 'ban' | 'lift-ban';

/** Someone reported a person of a conversation they are in, saying why. */
export interface ReportRow {
  id: string;
  reporter_id: string;
  reported_user_id: string;
  conversation: string;
  /** The last messages of the conversation before the report: the context an admin may open. */
  message_ids: string[];
  reason: string;
  created_at: string;
}

/** What the admin is told about a person: from reports, signals, or both. */
export interface AlertRow {
  id: string;
  user_id: string;
  status: AlertStatus;
  category: AlertCategory;
  severity: AlertSeverity;
  /** The AI's neutral summary: no names, no quotes. */
  summary: string;
  report_ids: string[];
  signals: SignalKind[];
  /** The messages it carries: the reports' context and the signals' messages. */
  message_ids: string[];
  created_at: string;
  updated_at: string;
}

/** One step of an admin. Only ever added to. */
export interface AdminLogRow {
  id: string;
  admin_id: string;
  action: AdminAction;
  target_user_id: string;
  alert_id: string | null;
  reason: string;
  /** A ban's end; null: for good. Only for bans. */
  until?: string | null;
  at: string;
}

export interface BanRow {
  user_id: string;
  /** null: for good. */
  until: string | null;
  reason: string;
  by: string;
  at: string;
}

/** A warning, shown to the person the next time they sign in. */
export interface NoticeRow {
  user_id: string;
  text: string;
  at: string;
  seen: boolean;
}

/** The administration's part of the offline "database". */
export interface OfflineAdminState {
  /** User ids of the admins; set in the data only, never from the app. */
  admins: string[];
  reports: ReportRow[];
  alerts: AlertRow[];
  log: AdminLogRow[];
  bans: BanRow[];
  notices: NoticeRow[];
  /** Who was active on each day ('YYYY-MM-DD'): only to count them. Kept for 30 days. */
  activity: Record<string, string[]>;
  /** Page visits by day and page, without the person. */
  pageViews: Record<string, Record<string, number>>;
  /** When each person was last signed out everywhere. */
  signedOutAt: Record<string, string>;
  /** When the AI key expires ('YYYY-MM-DD'), as the admin entered it. */
  aiKeyExpires: string | null;
}

export function emptyAdminState(): OfflineAdminState {
  return { admins: [], reports: [], alerts: [], log: [], bans: [], notices: [], activity: {}, pageViews: {}, signedOutAt: {}, aiKeyExpires: null };
}

// ─── What the admin pages get ─────────────────────────────────────────────────

/** An alert as the admin first sees it: nothing that tells who. */
export interface AlertSummary {
  id: string;
  status: AlertStatus;
  category: AlertCategory;
  severity: AlertSeverity;
  summary: string;
  reports: number;
  signals: SignalKind[];
  created_at: string;
  updated_at: string;
}

export interface AlertPerson {
  id: string;
  name: string;
  username: string;
  avatarUrl: string;
}

/** Opened with a reason: who it is about, with whom, what was reported and why. */
export interface AlertDetails extends AlertSummary {
  person: AlertPerson;
  /** Whether the person is banned now, and until when (null: for good). */
  ban: { until: string | null; reason: string } | null;
  conversations: Array<{
    key: string;
    title: string;
    people: AlertPerson[];
    messages: Array<{ id: string; senderName: string; byPerson: boolean; text: string; at: string }>;
  }>;
  reasons: Array<{ reporterName: string; reason: string; at: string }>;
}

export interface LogEntry {
  id: string;
  adminName: string;
  action: AdminAction;
  targetName: string;
  alertId: string | null;
  reason: string;
  until: string | null | undefined;
  at: string;
}

/** A number for today and for each of the last 7 days (oldest first, today last). */
export interface DailyCount {
  today: number;
  days: Array<{ day: string; count: number }>;
}

export interface AdminStats {
  activeUsers: DailyCount;
  pageViews: DailyCount;
  /** Today's page visits by page, most first. */
  pagesToday: Array<{ page: string; count: number }>;
  messages: DailyCount;
  commitments: DailyCount;
  aiConsent: { on: number; users: number };
  recognizer: { suggested: number; accepted: number; rejected: number; waiting: number };
}

export interface SystemStatus {
  aiKeyExpires: string | null;
  /** Days left until it expires (negative: expired); null if not entered. */
  aiKeyDaysLeft: number | null;
  users: number;
  conversations: number;
  messages: number;
  /** How much the data takes (bytes): offline of the browser's storage, online the database. */
  storageBytes: number;
  /** Where the data is kept. */
  storedIn: 'browser' | 'database';
}

export const BAN_DAYS = [1, 7, 30] as const;
/** A report's reason: how long it has to be at least, and may be at most. */
export const REASON_MIN = 10;
export const REASON_MAX = 300;
/** How many messages before a report go with it. */
export const REPORT_CONTEXT = 10;
