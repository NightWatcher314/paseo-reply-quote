/** One quotable piece of a reply: a paragraph, a list item, a heading, a table or a fenced code block. */
export interface QuoteBlock {
  readonly kind: "text" | "list" | "heading" | "table" | "code";
  readonly text: string;
  /** Set on sentences: the block they came from and their place in it, so neighbours rejoin. */
  readonly group?: string;
  readonly part?: number;
}

const FENCE = /^\s*(```|~~~)/;
const LIST_ITEM = /^(\s*)([-*+]|\d+[.)])\s+/;
const HEADING = /^#{1,6}\s+/;
const TABLE_ROW = /^\s*\|/;

/**
 * Splits a Markdown reply into blocks a person can pick on a phone. Fenced code and tables stay
 * whole, each top-level list item is one block (with its nested lines), and the rest splits on
 * blank lines.
 */
export function splitBlocks(markdown: string): QuoteBlock[] {
  const lines = markdown.replace(/\r\n?/g, "\n").split("\n");
  const blocks: QuoteBlock[] = [];
  let buffer: string[] = [];
  let kind: QuoteBlock["kind"] = "text";
  let listIndent = 0;

  const flush = () => {
    const text = trimBlankLines(buffer).join("\n");
    if (text.trim()) blocks.push({ kind, text });
    buffer = [];
    kind = "text";
  };

  for (let index = 0; index < lines.length; index++) {
    const line = lines[index];

    const fence = FENCE.exec(line);
    if (fence) {
      flush();
      const marker = fence[1];
      const code = [line];
      while (++index < lines.length) {
        code.push(lines[index]);
        if (lines[index].trim().startsWith(marker)) break;
      }
      kind = "code";
      buffer = code;
      flush();
      continue;
    }

    if (!line.trim()) {
      // A blank line inside a list item that continues indented stays with the item.
      if (kind === "list" && isListContinuation(lines, index, listIndent)) {
        buffer.push(line);
        continue;
      }
      flush();
      continue;
    }

    if (HEADING.test(line)) {
      flush();
      kind = "heading";
      buffer = [line];
      flush();
      continue;
    }

    if (TABLE_ROW.test(line)) {
      if (kind !== "table") flush();
      kind = "table";
      buffer.push(line);
      continue;
    }
    if (kind === "table") flush();

    const item = LIST_ITEM.exec(line);
    if (item && (kind !== "list" || item[1].length <= listIndent)) {
      flush();
      kind = "list";
      listIndent = item[1].length;
      buffer = [line];
      continue;
    }

    buffer.push(line);
  }
  flush();
  return blocks;
}

function isListContinuation(lines: readonly string[], blankIndex: number, listIndent: number): boolean {
  let next = blankIndex + 1;
  while (next < lines.length && !lines[next].trim()) next++;
  if (next >= lines.length) return false;
  const indent = /^\s*/.exec(lines[next])?.[0].length ?? 0;
  return indent > listIndent;
}

function trimBlankLines(lines: readonly string[]): string[] {
  let start = 0;
  let end = lines.length;
  while (start < end && !lines[start].trim()) start++;
  while (end > start && !lines[end - 1].trim()) end--;
  return lines.slice(start, end);
}

/** Turns text into a Markdown blockquote: every line gets `> `, blank lines become `>`. */
export function toBlockquote(text: string): string {
  return trimBlankLines(text.replace(/\r\n?/g, "\n").split("\n"))
    .map((line) => (line.trim() ? `> ${line}` : ">"))
    .join("\n");
}

/**
 * The plain text a set of selected blocks quotes, in reply order. Blocks are separated by blank
 * lines; neighbouring sentences of one block run on as they were written.
 */
export function joinBlocks(blocks: readonly QuoteBlock[]): string {
  let text = "";
  blocks.forEach((block, index) => {
    const previous = blocks[index - 1];
    if (!previous) text = block.text;
    else if (block.group !== undefined && block.group === previous.group && block.part === (previous.part ?? -2) + 1)
      text += (/[\x00-\x7f]$/.test(text) && /^[\x00-\x7f]/.test(block.text) ? " " : "") + block.text;
    else text += "\n\n" + block.text;
  });
  return text;
}

/**
 * Sentence ends: Chinese and full-width marks, and ASCII ones followed by a space or line end.
 * A period after a digit is a list number ("1. "), and one after a common abbreviation such as
 * "e.g." or "Dr." is not an end either.
 */
const SENTENCE_END =
  /[。！？；…]+[”’」』）)]*|(?:(?<!\d)(?<!\b(?:e\.g|i\.e|etc|vs|cf|approx|Mr|Mrs|Ms|Dr|St))\.+|[!?;]+)["')\]*_]*(?=\s|$)|\n+/g;
/** Pieces shorter than this join the next one: a lone "1." or "OK." is not worth a row. */
const MIN_SENTENCE = 4;

/**
 * Splits prose into sentences, for quoting one sentence without editing. Code, tables and
 * headings stay whole. Each sentence keeps a reference to its block so neighbours rejoin.
 */
export function splitSentences(block: QuoteBlock, group: string): QuoteBlock[] {
  if (block.kind !== "text" && block.kind !== "list") return [block];
  const pieces: string[] = [];
  let start = 0;
  for (const match of block.text.matchAll(SENTENCE_END)) {
    const end = (match.index ?? 0) + match[0].length;
    pieces.push(block.text.slice(start, end));
    start = end;
  }
  pieces.push(block.text.slice(start));
  const sentences: string[] = [];
  let carry = "";
  for (const piece of pieces) {
    const text = carry + piece;
    if (text.replace(/\s/g, "").length < MIN_SENTENCE) carry = text;
    else {
      sentences.push(text.trim());
      carry = "";
    }
  }
  if (carry.trim()) {
    if (sentences.length) sentences[sentences.length - 1] += carry.trimEnd();
    else sentences.push(carry.trim());
  }
  if (sentences.length < 2) return [block];
  return sentences.map((text, part) => ({ kind: block.kind, text, group, part }));
}

/**
 * The composer prompt after appending a quote: the existing draft, one blank line, the quote,
 * one blank line, then the follow-up line if there is one, ready for the reply.
 */
export function appendQuote(prompt: string, quote: string, followUp = ""): string {
  const head = prompt.replace(/\s+$/, "");
  return `${head ? `${head}\n\n` : ""}${quote}\n\n${followUp}`;
}

/**
 * How a block reads on screen: prose without Markdown marks, so a phone shows words rather than
 * `**` and backticks. Code and tables stay as written. The quote itself keeps the Markdown.
 */
export function displayText(block: QuoteBlock): string {
  if (block.kind === "table") return block.text;
  // The fence lines are noise in the picker; the quote itself keeps them.
  if (block.kind === "code") return block.text.replace(/^\s*(`{3,}|~{3,})[^\n]*\n?/, "").replace(/\n?\s*(`{3,}|~{3,})\s*$/, "");
  return block.text
    .split("\n")
    .map((line) =>
      line
        .replace(/^(\s*)#{1,6}\s+/, "$1")
        .replace(/^(\s*)[-*+]\s+(\[[ xX]\]\s+)?/, (_, indent: string, box?: string) =>
          `${indent}${box ? (/x/i.test(box) ? "☑ " : "☐ ") : "• "}`,
        )
        .replace(/!?\[([^\]]*)\]\([^)]*\)/g, "$1")
        .replace(/(\*\*|__)(?=\S)(.+?)(?<=\S)\1/g, "$2")
        .replace(/(^|[^*\w])\*(?=\S)([^*]+?)(?<=\S)\*(?!\*)/g, "$1$2")
        .replace(/~~(?=\S)(.+?)(?<=\S)~~/g, "$1")
        .replace(/`([^`]+)`/g, "$1"),
    )
    .join("\n");
}
