import { splitBlocks, type QuoteBlock } from "./blocks";

/** One assistant message, split into quotable blocks. */
export interface ReplyMessage {
  readonly key: string;
  readonly blocks: readonly QuoteBlock[];
}

/**
 * One agent turn. `final` is its last assistant message, usually the answer; `steps` are the
 * messages the agent wrote earlier in the turn, between tool calls.
 */
export interface Reply {
  readonly key: string;
  readonly timestamp: string;
  readonly final: ReplyMessage;
  readonly steps: readonly ReplyMessage[];
}

/** The fields of a timeline entry this plugin reads. */
export interface TimelineEntryLike {
  readonly turnId?: string;
  readonly timestamp: string;
  readonly seqStart: number;
  readonly item: { readonly type: string; readonly text?: string; readonly messageId?: string };
}

/** Groups the assistant messages of a timeline page by turn, oldest first. */
export function collectReplies(entries: readonly TimelineEntryLike[]): Reply[] {
  const turns = new Map<string, { timestamp: string; messages: { key: string; text: string }[] }>();
  for (const entry of entries) {
    const text = entry.item.text;
    if (entry.item.type !== "assistant_message" || !text?.trim()) continue;
    const turnKey = entry.turnId ?? `seq-${entry.seqStart}`;
    const messageKey = entry.item.messageId ?? `seq-${entry.seqStart}`;
    let turn = turns.get(turnKey);
    if (!turn) {
      turn = { timestamp: entry.timestamp, messages: [] };
      turns.set(turnKey, turn);
    }
    const last = turn.messages[turn.messages.length - 1];
    // A message can reach the page twice; keep one copy.
    if (turn.messages.some((message) => message.key === messageKey) || last?.text === text) continue;
    turn.messages.push({ key: messageKey, text });
    turn.timestamp = entry.timestamp;
  }
  const replies: Reply[] = [];
  for (const [key, turn] of turns) {
    const messages = turn.messages
      .map((message) => ({ key: `${key}/${message.key}`, blocks: splitBlocks(message.text) }))
      .filter((message) => message.blocks.length > 0);
    const final = messages.pop();
    if (final) replies.push({ key, timestamp: turn.timestamp, final, steps: messages });
  }
  return replies;
}

/** Merges an older page in front of the replies already loaded, keeping one reply per turn. */
export function mergeOlder(older: readonly Reply[], loaded: readonly Reply[]): Reply[] {
  const seen = new Set(loaded.map((reply) => reply.key));
  return [...older.filter((reply) => !seen.has(reply.key)), ...loaded];
}
