import { splitBlocks, type QuoteBlock } from "./blocks";

/** One assistant message, split into quotable blocks. */
export interface ReplyMessage {
  readonly key: string;
  readonly blocks: readonly QuoteBlock[];
}

/**
 * One agent turn: the incoming user/session message (`prompt`) and what the agent wrote in answer.
 * `final` is its last assistant message, usually the answer; `steps` are the messages it wrote
 * earlier in the turn, between tool calls.
 */
export interface Reply {
  readonly key: string;
  readonly timestamp: string;
  /** The user message the turn answers, when it is on the page. */
  readonly question?: string;
  /** The user/incoming message split into quotable blocks, when present on the page. */
  readonly prompt?: ReplyMessage;
  readonly final?: ReplyMessage;
  readonly steps: readonly ReplyMessage[];
}

/** The fields of a timeline entry this plugin reads. */
export interface TimelineEntryLike {
  readonly turnId?: string;
  readonly timestamp: string;
  readonly seqStart: number;
  readonly item: { readonly type: string; readonly text?: string; readonly messageId?: string };
}

interface Turn {
  key: string;
  timestamp: string;
  question?: string;
  messages: { key: string; text: string }[];
}

/**
 * Groups the assistant messages of a timeline page by turn, oldest first. A turn starts at each
 * user message (entries carry no turn id in practice); messages before the first user message on
 * the page form a turn of their own.
 */
export function collectReplies(entries: readonly TimelineEntryLike[]): Reply[] {
  const turns: Turn[] = [];
  let turn: Turn | null = null;
  for (const entry of entries) {
    const text = entry.item.text;
    if (entry.item.type === "user_message") {
      turn = {
        key: `u-${entry.item.messageId ?? entry.seqStart}`,
        timestamp: entry.timestamp,
        question: text?.trim() || undefined,
        messages: [],
      };
      turns.push(turn);
      continue;
    }
    if (entry.item.type !== "assistant_message" || !text?.trim()) continue;
    if (!turn) {
      turn = { key: `a-${entry.item.messageId ?? entry.seqStart}`, timestamp: entry.timestamp, messages: [] };
      turns.push(turn);
    }
    const messageKey = entry.item.messageId ?? `seq-${entry.seqStart}`;
    const last = turn.messages[turn.messages.length - 1];
    // A message can reach the page twice; keep one copy.
    if (turn.messages.some((message) => message.key === messageKey) || last?.text === text) continue;
    turn.messages.push({ key: messageKey, text });
    turn.timestamp = entry.timestamp;
  }
  const replies: Reply[] = [];
  for (const { key, timestamp, question, messages } of turns) {
    const promptBlocks = question ? splitBlocks(question) : [];
    const prompt: ReplyMessage | undefined =
      promptBlocks.length > 0 ? { key: `${key}/prompt`, blocks: promptBlocks } : undefined;
    const split = messages
      .map((message) => ({ key: `${key}/${message.key}`, blocks: splitBlocks(message.text) }))
      .filter((message) => message.blocks.length > 0);
    const final = split.pop();
    if (final || prompt) replies.push({ key, timestamp, question, prompt, final, steps: split });
  }
  return replies;
}

/** Merges an older page in front of the replies already loaded, keeping one reply per turn. */
export function mergeOlder(older: readonly Reply[], loaded: readonly Reply[]): Reply[] {
  const seen = new Set(loaded.map((reply) => reply.key));
  return [...older.filter((reply) => !seen.has(reply.key)), ...loaded];
}

/**
 * Merges a freshly fetched tail page into already-loaded replies: updates existing turns in place
 * (e.g. if the latest reply finished streaming) and appends any new turns at the end.
 */
export function mergeNewer(loaded: readonly Reply[], fresh: readonly Reply[]): Reply[] {
  if (!fresh.length) return [...loaded];
  if (!loaded.length) return [...fresh];
  const byKey = new Map(fresh.map((reply) => [reply.key, reply]));
  const out = loaded.map((reply) => byKey.get(reply.key) ?? reply);
  const seen = new Set(loaded.map((reply) => reply.key));
  for (const reply of fresh) {
    if (!seen.has(reply.key)) out.push(reply);
  }
  return out;
}
