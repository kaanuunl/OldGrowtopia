/** Chat constants and types. ("use server" files can only export async functions.) */
export const CHAT_MAX_LENGTH = 300;
export const CHAT_PAGE_SIZE = 60;
export const CHAT_COOLDOWN_MS = 3000;

export type ChatMessageView = {
  id: string;
  text: string;
  deleted: boolean;
  createdAt: string;
  growId: string;
  role: string;
  userId: string;
  /** Titles in the game (shown only for staff). */
  titles?: number;
};

export type ChatFeed = {
  messages: ChatMessageView[];
  activeCount: number;
  /** false if the session dropped - the window closes itself. */
  signedIn: boolean;
  /** true if staff closed the chat (only staff can write). */
  closed?: boolean;
};

export type ChatPulse = {
  latestId: string | null;
  latestAt: string | null;
  /** Does the newest message belong to me (my own message is not counted as unread). */
  mine?: boolean;
};
