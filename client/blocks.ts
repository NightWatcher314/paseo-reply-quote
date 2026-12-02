/** One quotable piece of a reply: a paragraph, a list item, a heading, a table or a fenced code block. */
export interface QuoteBlock {
  readonly kind: "text" | "list" | "heading" | "table" | "code";
  readonly text: string;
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

/** The plain text a set of selected blocks quotes, in reply order, separated by blank lines. */
export function joinBlocks(blocks: readonly QuoteBlock[]): string {
  return blocks.map((block) => block.text).join("\n\n");
}

/**
 * The composer prompt after appending a quote: the existing draft, one blank line, the quote,
 * one blank line, ready for the reply.
 */
export function appendQuote(prompt: string, quote: string): string {
  const head = prompt.replace(/\s+$/, "");
  return `${head ? `${head}\n\n` : ""}${quote}\n\n`;
}
