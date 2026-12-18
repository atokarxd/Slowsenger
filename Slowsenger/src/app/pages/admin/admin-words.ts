import { AdminAction, AlertCategory, AlertSeverity, AlertStatus, SignalKind } from '../../core/admin/admin.types';

// How the administration pages name things (docs/ADMINISTRATION.md).

export const CATEGORY_NAMES: Record<AlertCategory, string> = {
  harassment: 'Harassment',
  fraud: 'Fraud',
  spam: 'Spam',
  threat: 'Threat',
  other: 'Other',
};

export const SEVERITY_NAMES: Record<AlertSeverity, string> = { low: 'Low', medium: 'Medium', high: 'High' };

export const STATUS_NAMES: Record<AlertStatus, string> = {
  new: 'New',
  opened: 'Opened',
  dismissed: 'Dismissed',
  actioned: 'Actioned',
};

export const SIGNAL_NAMES: Record<SignalKind, string> = {
  'many-new-people': 'Wrote first to many people within an hour',
  'same-message': 'Sent the same message into many conversations',
};

/** What a step did, as the log says it: "{admin} {phrase} {person}". */
export const ACTION_PHRASES: Record<AdminAction, string> = {
  'open-details': 'opened the details about',
  dismiss: 'dismissed the alert about',
  warn: 'warned',
  'sign-out-everywhere': 'signed out everywhere',
  ban: 'banned',
  'lift-ban': 'lifted the ban on',
};

export const PAGE_NAMES: Record<string, string> = {
  chat: 'Chats',
  calendar: 'Calendar',
  admin: 'Administration',
  login: 'Sign in',
  registration: 'Registration',
  welcome: 'Welcome',
  other: 'Other',
};

const DAY = new Intl.DateTimeFormat('en-GB', { weekday: 'short', day: 'numeric', month: 'short' });
const MOMENT = new Intl.DateTimeFormat('en-GB', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });
const DATE = new Intl.DateTimeFormat('en-GB', { day: 'numeric', month: 'long', year: 'numeric' });

/** A day ('YYYY-MM-DD'), e.g. "Tue 15 Dec". */
export function dayName(day: string): string {
  const [year, month, date] = day.split('-').map(Number);
  return DAY.format(new Date(year, month - 1, date));
}

/** A moment, e.g. "16 Dec, 13:20". */
export function momentName(iso: string): string {
  return MOMENT.format(new Date(iso));
}

/** A date, e.g. "23 December 2026". */
export function dateName(iso: string): string {
  return DATE.format(new Date(iso));
}

/** Until when a ban lasts: "for good", or the day it ends. */
export function banUntil(until: string | null): string {
  return until ? `until ${momentName(until)}` : 'for good';
}
