/**
 * Pure message-handling core for the chat service (Issue #9).
 *
 * Separated from `index.ts` so the delivery rules are testable without binding
 * a socket server.
 */
import type { CensorClient } from './censor-client';

export interface SendMessagePayload {
  conversationId?: string;
  senderId?: string;
  text?: string;
}

export interface PersistedMessage {
  id: string;
  conversationId: string;
  senderId: string;
  text: string;
  sanitizedText: string;
  isCensored: boolean;
  createdAt: Date;
}

export interface MessageDeps {
  censor: Pick<CensorClient, 'censor'>;
  persist: (m: Omit<PersistedMessage, 'id' | 'createdAt'>) => Promise<PersistedMessage>;
}

/**
 * Screens and stores a message, then returns the *user-facing* form.
 *
 * The raw text is persisted for admin/dispute review, but the returned object
 * carries only `sanitizedText` — that is what gets emitted to the room.
 */
export async function handleIncomingMessage(
  payload: SendMessagePayload,
  deps: MessageDeps,
): Promise<PersistedMessage> {
  const { conversationId, senderId, text } = payload;

  if (!conversationId || !senderId || typeof text !== 'string' || text.trim() === '') {
    throw new Error('conversationId, senderId and a non-empty text are required');
  }

  const result = await deps.censor.censor(text);

  const stored = await deps.persist({
    conversationId,
    senderId,
    text,
    sanitizedText: result.sanitizedText,
    isCensored: result.isCensored,
  });

  // Deliver the sanitized copy only — overriding `text` is the whole point.
  return { ...stored, text: stored.sanitizedText };
}
