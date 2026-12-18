// What the sign-in page tells a banned person (docs/ADMINISTRATION.md, section 6). The same offline and
// online: offline the ban comes from the stand-in's data, online from the function ban_notice.

/** Where a banned person can appeal. */
export const APPEAL_EMAIL = 'appeal@slowsenger.local';

const UNTIL_FORMAT = new Intl.DateTimeFormat('en-GB', { day: 'numeric', month: 'long', year: 'numeric', hour: '2-digit', minute: '2-digit' });

/** A ban as the sign-in page tells it: until when (null: for good), and why. */
export interface BanNotice {
  until: string | null;
  reason: string;
}

export function banMessage(ban: BanNotice): string {
  const until = ban.until ? ` until ${UNTIL_FORMAT.format(new Date(ban.until))}` : '';
  const reason = /[.!?]$/.test(ban.reason.trim()) ? ban.reason.trim() : `${ban.reason.trim()}.`;
  return `This account is suspended${until}. Reason: ${reason} You can appeal by e-mail: ${APPEAL_EMAIL}`;
}
