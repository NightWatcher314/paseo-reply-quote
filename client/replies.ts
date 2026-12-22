import { displayText, splitBlocks, type QuoteBlock } from "./blocks";

/** One message (prompt or assistant reply), split into quotable blocks. */
export interface ReplyMessage {
  readonly key: string;
  readonly blocks: readonly QuoteBlock[];
}

export type PromptSource = "user" | "agent" | "system";

/** One incoming prompt (user message, cross-session agent message, or heartbeat) split into quotable blocks. */
export interface PromptMessage extends ReplyMessage {
  readonly source: PromptSource;
  /** Sender title or label when available (e.g. another session's title). */
  readonly sender?: string;
}

/**
 * One agent turn: incoming trigger message(s) (`prompts`) and what the agent wrote in answer.
 * `final` is its last assistant message, usually the answer; `steps` are the messages it wrote
 * earlier in the turn, between tool calls.
 */
export interface Reply {
  readonly key: string;
  readonly timestamp: string;
  /** Incoming prompt messages that triggered (or were steered into) this turn. */
  readonly prompts: readonly PromptMessage[];
  readonly final?: ReplyMessage;
  readonly steps: readonly ReplyMessage[];
}

/** The fields of a timeline entry this plugin reads. */
export interface TimelineEntryLike {
  readonly turnId?: string;
  readonly timestamp: string;
  readonly seqStart: number;
  readonly item: {
    readonly type: string;
    readonly text?: string;
    readonly messageId?: string;
    readonly callId?: string;
    readonly name?: string;
    readonly detail?: { readonly type: string; readonly label?: string; readonly text?: string };
    readonly agentMessage?: {
      readonly event: string;
      readonly sender: { readonly id: string; readonly title?: string };
      readonly text: string;
    };
  };
}

/** Tool calls the Paseo daemon projects from prompts it delivered: schedules, messages, notifications. */
const DELIVERED_PROMPT_TOOL_NAMES = new Set([
  "heartbeat",
  "agent_message",
  "agent_finished",
  "agent_errored",
  "agent_needs_permission",
  "agent_closed",
]);

interface RawPrompt {
  readonly key: string;
  readonly source: PromptSource;
  readonly sender?: string;
  readonly text?: string;
}

interface Turn {
  key: string;
  turnId?: string;
  timestamp: string;
  prompts: RawPrompt[];
  messages: { key: string; text: string }[];
}

function extractTrigger(entry: TimelineEntryLike): RawPrompt | null {
  const { item } = entry;
  if (item.type === "user_message") {
    return {
      key: `u-${item.messageId ?? entry.seqStart}`,
      source: "user",
      text: item.text?.trim() || undefined,
    };
  }
  if (item.type === "tool_call" && (item.agentMessage || (item.name && DELIVERED_PROMPT_TOOL_NAMES.has(item.name)))) {
    const plainDetail = item.detail?.type === "plain_text" ? item.detail : undefined;
    const text = (item.agentMessage?.text ?? plainDetail?.text)?.trim() || undefined;
    const sender = (item.agentMessage?.sender.title ?? item.agentMessage?.sender.id ?? plainDetail?.label)?.trim() || undefined;
    const source: PromptSource = item.name === "heartbeat" ? "system" : "agent";
    return {
      key: `t-${item.callId ?? entry.seqStart}`,
      source,
      sender,
      text,
    };
  }
  return null;
}

/**
 * Mirrors Paseo 0.22.0 visual turn boundaries: every `user_message` opens a new turn even when
 * steered into the same runtime `turnId`; non-user triggers still group by `turnId` when present.
 */
function continuesTurn(
  turn: Turn | null,
  nextTurnId: string | undefined,
  nextTrigger: RawPrompt | null,
): boolean {
  if (!turn) return false;
  if (nextTrigger?.source === "user") return false;
  if (turn.turnId !== undefined && nextTurnId !== undefined) {
    return turn.turnId === nextTurnId;
  }
  return !nextTrigger;
}

/**
 * Groups the messages of a timeline page by visual turn, oldest first. Every `user_message` starts
 * a new turn (even if steered into an active `turnId`); daemon-delivered prompt `tool_call`
 * triggers (`agent_message`, `agent_finished`, `heartbeat`, etc.) still group by `turnId`.
 */
export function collectReplies(entries: readonly TimelineEntryLike[]): Reply[] {
  const turns: Turn[] = [];
  let turn: Turn | null = null;
  for (const entry of entries) {
    const trigger = extractTrigger(entry);
    if (trigger) {
      if (!continuesTurn(turn, entry.turnId, trigger)) {
        turn = {
          key: trigger.key,
          turnId: entry.turnId,
          timestamp: entry.timestamp,
          prompts: [],
          messages: [],
        };
        turns.push(turn);
      } else if (turn && turn.turnId === undefined && entry.turnId !== undefined) {
        turn.turnId = entry.turnId;
      }
      if (trigger.text && turn && !turn.prompts.some((existing) => existing.key === trigger.key)) {
        turn.prompts.push(trigger);
      }
      if (turn && turn.messages.length === 0) turn.timestamp = entry.timestamp;
      continue;
    }

    const text = entry.item.text;
    if (entry.item.type !== "assistant_message" || !text?.trim()) continue;
    if (!continuesTurn(turn, entry.turnId, null)) {
      turn = {
        key: `a-${entry.item.messageId ?? entry.seqStart}`,
        turnId: entry.turnId,
        timestamp: entry.timestamp,
        prompts: [],
        messages: [],
      };
      turns.push(turn);
    } else if (turn && turn.turnId === undefined && entry.turnId !== undefined) {
      turn.turnId = entry.turnId;
    }
    if (!turn) continue;
    const messageKey = entry.item.messageId ?? `seq-${entry.seqStart}`;
    const last = turn.messages[turn.messages.length - 1];
    // A message can reach the page twice; keep one copy.
    if (turn.messages.some((message) => message.key === messageKey) || last?.text === text) continue;
    turn.messages.push({ key: messageKey, text });
    turn.timestamp = entry.timestamp;
  }

  const replies: Reply[] = [];
  for (const { key, timestamp, prompts, messages } of turns) {
    const parsedPrompts: PromptMessage[] = [];
    for (const prompt of prompts) {
      if (!prompt.text) continue;
      const blocks = splitBlocks(prompt.text);
      if (blocks.length > 0) {
        parsedPrompts.push({
          key: `${key}/prompt/${prompt.key}`,
          source: prompt.source,
          sender: prompt.sender,
          blocks,
        });
      }
    }
    const split = messages
      .map((message) => ({ key: `${key}/${message.key}`, blocks: splitBlocks(message.text) }))
      .filter((message) => message.blocks.length > 0);
    const final = split.pop();
    if (final || parsedPrompts.length > 0) {
      replies.push({ key, timestamp, prompts: parsedPrompts, final, steps: split });
    }
  }
  return replies;
}

/** Merges an older page in front of the replies already loaded, keeping one reply per turn. */
export function mergeOlder(older: readonly Reply[], loaded: readonly Reply[]): Reply[] {
  const seen = new Set(loaded.map((reply) => reply.key));
  return [...older.filter((reply) => !seen.has(reply.key)), ...loaded];
}

/** Whether two reply slices share at least one turn key (safe to merge without skipping turns). */
export function repliesOverlap(loaded: readonly Reply[], fresh: readonly Reply[]): boolean {
  if (!loaded.length || !fresh.length) return false;
  const loadedKeys = new Set(loaded.map((reply) => reply.key));
  return fresh.some((reply) => loadedKeys.has(reply.key));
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

export interface OutlineEntry {
  readonly key: string;
  readonly timestamp: string;
  /** Prompt source if the turn has a prompt; "assistant" when the turn only has assistant replies. */
  readonly source: PromptSource | "assistant";
  readonly sender?: string;
  readonly extraPrompts: number;
  /** Concise single-line preview of the prompt (or final reply when there is no prompt). */
  readonly preview: string;
  /** Lowercased text across prompts and final reply for fast outline search. */
  readonly searchText: string;
}

/** Builds a prompt-delimited outline item for one turn. */
export function buildOutlineEntry(reply: Reply): OutlineEntry {
  const firstPrompt = reply.prompts[0];
  const primaryBlocks = firstPrompt?.blocks ?? reply.final?.blocks ?? reply.steps[0]?.blocks ?? [];
  const rawPreview = primaryBlocks.map((block) => displayText(block).trim()).find(Boolean) ?? "";
  const preview = rawPreview.replace(/\s+/g, " ").trim();
  const parts: string[] = [];
  for (const prompt of reply.prompts) {
    if (prompt.sender) parts.push(prompt.sender);
    for (const block of prompt.blocks) parts.push(displayText(block));
  }
  for (const step of reply.steps) {
    for (const block of step.blocks) parts.push(displayText(block));
  }
  if (reply.final) {
    for (const block of reply.final.blocks) parts.push(displayText(block));
  }
  return {
    key: reply.key,
    timestamp: reply.timestamp,
    source: firstPrompt ? firstPrompt.source : "assistant",
    sender: firstPrompt?.sender,
    extraPrompts: Math.max(0, reply.prompts.length - 1),
    preview,
    searchText: parts.join(" ").toLowerCase(),
  };
}

/** Collapses whitespace and strips Markdown markers so rendered DOM text matches raw Markdown reliably. */
export function normalizeMatchText(text: string): string {
  return text.replace(/\s+/g, " ").trim().toLowerCase();
}

function markdownToMatchText(markdown: string): string {
  const blocks = splitBlocks(markdown);
  return normalizeMatchText(blocks.map((block) => displayText(block)).join(" "));
}

/**
 * Finds the raw Markdown of an `assistant_message` in `entries` whose rendered plain text matches
 * `domText`. Checks newest entries first so repeated short replies resolve to the latest turn.
 */
export function matchAssistantMarkdown(
  entries: readonly TimelineEntryLike[],
  domText: string,
): string | null {
  const target = normalizeMatchText(domText);
  if (!target) return null;

  let bestPartial: { markdown: string; score: number } | null = null;
  for (let i = entries.length - 1; i >= 0; i--) {
    const item = entries[i].item;
    if (item.type !== "assistant_message" || !item.text?.trim()) continue;
    const raw = item.text.trim();
    const candidate = markdownToMatchText(raw);
    if (!candidate) continue;
    if (candidate === target) return raw;

    // Tolerance for minor DOM vs Markdown differences (links, math, table borders, inline icons).
    const minLen = Math.min(target.length, candidate.length);
    const maxLen = Math.max(target.length, candidate.length);
    if (minLen >= 24 && minLen / maxLen >= 0.72) {
      const prefix = target.slice(0, Math.min(48, minLen));
      const suffix = target.slice(Math.max(0, target.length - Math.min(48, minLen)));
      if (candidate.startsWith(prefix) || candidate.includes(prefix) || candidate.endsWith(suffix)) {
        const score = minLen / maxLen;
        if (!bestPartial || score > bestPartial.score) {
          bestPartial = { markdown: raw, score };
        }
      }
    }
  }
  return bestPartial?.markdown ?? null;
}
