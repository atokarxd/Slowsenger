import { AppUserSummary, UnifiedThreadRow } from './supabase.types';

/** Nicknames are at most this long. */
export const NICKNAME_MAX_LENGTH = 40;

/**
 * The key of a conversation, the same for everyone in it: "group:<id>" for a group, and for two people
 * "dm:<id>:<id>" with their ids sorted, so both of them arrive at the same key.
 */
export function conversationKey(viewerId: string, conversation: Pick<AppUserSummary, 'id' | 'members'>): string {
  return conversation.members ? `group:${conversation.id}` : `dm:${[viewerId, conversation.id].sort().join(':')}`;
}

/** The conversation a thread of someone's list is of ("user:<id>" or "group:<id>"). */
export function threadConversation(thread: Pick<UnifiedThreadRow, 'owner_user_id' | 'external_thread_id'>): string {
  const [kind, id] = thread.external_thread_id.split(':');
  return conversationKey(thread.owner_user_id, { id, members: kind === 'group' ? [] : undefined });
}

/** Cleared from its owner's list, with nothing written in it since: not shown in the list. */
export function isCleared(thread: Pick<UnifiedThreadRow, 'cleared_at' | 'last_message_at'>): boolean {
  if (!thread.cleared_at) return false;
  return !thread.last_message_at || Date.parse(thread.last_message_at) <= Date.parse(thread.cleared_at);
}
