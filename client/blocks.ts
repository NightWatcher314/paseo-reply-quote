/** One quotable piece of a reply: a paragraph, list item, heading, blockquote, table or code block. */
export interface QuoteBlock {
  readonly kind: "text" | "list" | "heading" | "quote" | "table" | "code";
  /** Raw Markdown quoted into the composer (list items carry no outer indent; depth records nesting). */
  readonly text: string;
  /** Markdown content without outer structural syntax (list marker, `# `, `> `, code fences). */
  readonly body?: string;
  /** Heading level 1..6 when kind === "heading". */
  readonly level?: number;
  /** Visual nesting depth (0-based) for list items. */
  readonly depth?: number;
  /** Display marker for list items, e.g. "•", "◦", "1.", "☐", "☑". */
  readonly marker?: string;
  /** Fence language label when kind === "code". */
  readonly lang?: string;
  /** Set on sentences: the block they came from and their place in it, so neighbours rejoin. */
  readonly group?: string;
  readonly part?: number;
  /** Whether whitespace separated this sentence from the previous one in the source text. */
  readonly leadingSpace?: boolean;
}

/** One styled span inside inline Markdown text. */
export interface InlineRun {
  readonly kind: "text" | "bold" | "italic" | "code" | "strike";
  readonly text: string;
}

const FENCE = /^(\s*)(`{3,}|~{3,})(.*)$/;
const LIST_ITEM = /^(\s*)([-*+]|\d+[.)])\s+(.*)$/;
const TASK_BOX = /^\[([ xX])\]\s+(.*)$/;
const HEADING = /^(#{1,6})\s+(.*)$/;
const QUOTE_LINE = /^\s*>\s?(.*)$/;
const TABLE_ROW = /^\s*\|/;

interface IndentFrame {
  readonly indent: number;
  readonly ordered: boolean;
}

/**
 * Splits a Markdown reply into blocks that keep the reply's real structure on a phone: headings
 * keep their level, each list item (including nested children) is its own pickable node with
 * nesting depth and marker, blockquotes keep their kind, and fenced code and tables stay whole.
 */
export function splitBlocks(markdown: string): QuoteBlock[] {
  const lines = markdown.replace(/\r\n?/g, "\n").split("\n");
  const blocks: QuoteBlock[] = [];
  const indentStack: IndentFrame[] = [];
  let buffer: string[] = [];
  let kind: QuoteBlock["kind"] = "text";
  let listMeta: { depth: number; marker: string; prefix: string; bodyLines: string[] } | null = null;
  let quoteBodyLines: string[] = [];

  const flush = () => {
    if (kind === "list" && listMeta) {
      const text = trimBlankLines(buffer).join("\n");
      const body = trimBlankLines(listMeta.bodyLines).join("\n");
      if (text.trim()) {
        blocks.push({
          kind: "list",
          text,
          body,
          depth: listMeta.depth,
          marker: listMeta.marker,
        });
      }
    } else if (kind === "quote") {
      const text = trimBlankLines(buffer).join("\n");
      const body = trimBlankLines(quoteBodyLines).join("\n");
      if (text.trim()) blocks.push({ kind: "quote", text, body });
    } else {
      const text = trimBlankLines(buffer).join("\n");
      if (text.trim()) blocks.push({ kind, text });
    }
    buffer = [];
    kind = "text";
    listMeta = null;
    quoteBodyLines = [];
  };

  for (let index = 0; index < lines.length; index++) {
    const line = lines[index];

    const fence = FENCE.exec(line);
    if (fence) {
      flush();
      if (!fence[1].length) indentStack.length = 0;
      const marker = fence[2];
      const lang = fence[3].trim().split(/\s+/)[0] || undefined;
      const code = [line];
      while (++index < lines.length) {
        code.push(lines[index]);
        const trimmed = lines[index].trim();
        if (trimmed.startsWith(marker) && !trimmed.slice(marker.length).trim()) break;
      }
      const rawText = dedentLines(code).join("\n");
      const inner = code.slice(1, code.length > 1 && code[code.length - 1].trim().startsWith(marker) ? -1 : undefined);
      blocks.push({
        kind: "code",
        text: rawText,
        body: dedentLines(inner).join("\n"),
        lang,
      });
      continue;
    }

    if (!line.trim()) {
      flush();
      const next = nextNonBlankLine(lines, index + 1);
      if (next === null || !LIST_ITEM.test(next)) indentStack.length = 0;
      continue;
    }

    const heading = HEADING.exec(line);
    if (heading) {
      flush();
      indentStack.length = 0;
      blocks.push({
        kind: "heading",
        text: line.trim(),
        body: heading[2].trim(),
        level: heading[1].length,
      });
      continue;
    }

    if (TABLE_ROW.test(line)) {
      if (kind !== "table") {
        flush();
        indentStack.length = 0;
      }
      kind = "table";
      buffer.push(line);
      continue;
    }
    if (kind === "table") flush();

    const quote = QUOTE_LINE.exec(line);
    if (quote) {
      if (kind !== "quote") {
        flush();
        indentStack.length = 0;
        kind = "quote";
      }
      buffer.push(line.trimStart());
      quoteBodyLines.push(quote[1]);
      continue;
    }
    if (kind === "quote") flush();

    const item = LIST_ITEM.exec(line);
    if (item) {
      flush();
      const indent = indentWidth(item[1]);
      const rawMarker = item[2];
      const ordered = /\d/.test(rawMarker[0]);
      while (indentStack.length > 0 && indentStack[indentStack.length - 1].indent >= indent) {
        indentStack.pop();
      }
      const depth = indentStack.length;
      const unorderedAncestors = indentStack.filter((frame) => !frame.ordered).length;
      indentStack.push({ indent, ordered });

      let body = item[3];
      let marker: string;
      let prefix = `${rawMarker} `;
      const task = !ordered ? TASK_BOX.exec(body) : null;
      if (task) {
        marker = /x/i.test(task[1]) ? "☑" : "☐";
        prefix = `${rawMarker} [${task[1]}] `;
        body = task[2];
      } else if (ordered) {
        marker = rawMarker;
      } else {
        marker = unorderedAncestors === 0 ? "•" : unorderedAncestors === 1 ? "◦" : "▪";
      }

      kind = "list";
      listMeta = { depth, marker, prefix, bodyLines: [body] };
      buffer = [`${prefix}${body}`];
      continue;
    }

    if (kind === "list" && listMeta) {
      const trimmed = line.trim();
      listMeta.bodyLines.push(trimmed);
      buffer.push(`  ${trimmed}`);
      continue;
    }

    indentStack.length = 0;
    buffer.push(line);
  }
  flush();
  return blocks;
}

function indentWidth(spaces: string): number {
  let width = 0;
  for (const ch of spaces) width += ch === "\t" ? 2 : 1;
  return width;
}

function nextNonBlankLine(lines: readonly string[], start: number): string | null {
  for (let i = start; i < lines.length; i++) {
    if (lines[i].trim()) return lines[i];
  }
  return null;
}

function dedentLines(lines: readonly string[]): string[] {
  let minIndent = Infinity;
  for (const line of lines) {
    if (!line.trim()) continue;
    const leading = /^\s*/.exec(line)?.[0].length ?? 0;
    if (leading < minIndent) minIndent = leading;
  }
  if (!Number.isFinite(minIndent) || minIndent === 0) return [...lines];
  return lines.map((line) => (line.trim() ? line.slice(minIndent) : ""));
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
 * The plain Markdown text a set of selected blocks quotes, in reply order. Neighbouring sentences
 * of one block rejoin as written; neighbouring code lines from the same code block rejoin into one
 * fenced block; contiguous list items preserve their relative nesting depth without ever
 * introducing leading 4-space code indentation on isolated child items.
 */
export function joinBlocks(blocks: readonly QuoteBlock[]): string {
  // First rejoin neighbouring sentences or code lines belonging to the same parent block.
  interface Merged {
    readonly block: QuoteBlock;
    text: string;
    lastPart: number | undefined;
    readonly isListHead: boolean;
    readonly isCodeLine: boolean;
  }
  const merged: Merged[] = [];
  for (const block of blocks) {
    const isCodeLine = block.kind === "code" && block.group !== undefined && block.part !== undefined;
    const prev = merged[merged.length - 1];
    if (
      prev &&
      block.group !== undefined &&
      block.group === prev.block.group &&
      block.part === (prev.lastPart ?? -2) + 1
    ) {
      if (isCodeLine) {
        prev.text += "\n" + block.text;
      } else {
        const sep =
          block.leadingSpace !== undefined
            ? block.leadingSpace
              ? " "
              : ""
            : /[\x00-\x7f]$/.test(prev.text) && /^[\x00-\x7f]/.test(block.text)
              ? " "
              : "";
        prev.text += sep + block.text;
      }
      prev.lastPart = block.part;
      continue;
    }
    const isListHead = block.kind === "list" && (block.part === undefined || block.part === 0);
    merged.push({ block, text: block.text, lastPart: block.part, isListHead, isCodeLine });
  }

  // Emit merged blocks; contiguous list heads normalize their minimum depth to 0 and join with "\n".
  const chunks: string[] = [];
  for (let i = 0; i < merged.length; ) {
    if (!merged[i].isListHead) {
      const item = merged[i];
      if (item.isCodeLine) {
        const dedented = dedentLines(item.text.split("\n")).join("\n");
        chunks.push(wrapFencedCode(dedented, item.block.lang));
      } else {
        chunks.push(item.text);
      }
      i++;
      continue;
    }
    let j = i;
    let minDepth = Infinity;
    while (j < merged.length && merged[j].isListHead) {
      const depth = merged[j].block.depth ?? 0;
      if (depth < minDepth) minDepth = depth;
      j++;
    }
    const listLines: string[] = [];
    for (let k = i; k < j; k++) {
      const rel = Math.max(0, (merged[k].block.depth ?? 0) - minDepth);
      const pad = "  ".repeat(rel);
      const indented = merged[k].text
        .split("\n")
        .map((line) => (line.trim() ? `${pad}${line}` : line))
        .join("\n");
      listLines.push(indented);
    }
    chunks.push(listLines.join("\n"));
    i = j;
  }
  return chunks.join("\n\n");
}

/** Wraps code in a Markdown fence whose backtick length exceeds any backtick run in `code`. */
export function wrapFencedCode(code: string, lang?: string): string {
  let maxTicks = 2;
  for (const match of code.matchAll(/`+/g)) {
    if (match[0].length > maxTicks) maxTicks = match[0].length;
  }
  const fence = "`".repeat(maxTicks + 1);
  return `${fence}${lang ?? ""}\n${code}\n${fence}`;
}

/**
 * Splits a fenced code block into individual line blocks so users can pick a subset of lines
 * without having to quote and manually trim an entire file.
 */
export function splitCodeLines(block: QuoteBlock, group: string): QuoteBlock[] {
  if (block.kind !== "code") return [block];
  const lines = blockBody(block).split("\n");
  if (lines.length < 2) return [block];
  return lines.map((line, part) => ({
    kind: "code",
    text: line,
    body: line,
    lang: block.lang,
    group,
    part,
  }));
}

/**
 * Sentence ends: Chinese and full-width marks, and ASCII ones followed by a space or line end.
 * A period after a digit is a list number ("1. "), and one after a common abbreviation such as
 * "e.g." or "Dr." is not an end either.
 */
const SENTENCE_END =
  /[。！？；…]+[”’」』）)]*|(?:(?<!\d)(?<!\b(?:e\.g|i\.e|etc|vs|cf|approx|Mr|Mrs|Ms|Dr|St))\.+|[!?;]+)["')\]*_]*(?=\s|$)|\n+/g;
/** Pieces shorter than this join the next one: a lone "1." or "OK." is not worth a tap target. */
const MIN_SENTENCE = 4;

/**
 * Splits prose (paragraphs, list item bodies, and blockquotes) into sentences so the sheet can
 * highlight and quote individual sentences in place without breaking paragraph or list structure.
 */
export function splitSentences(block: QuoteBlock, group: string): QuoteBlock[] {
  if (block.kind !== "text" && block.kind !== "list" && block.kind !== "quote") return [block];
  const source = blockBody(block);
  const pieces: string[] = [];
  let start = 0;
  for (const match of source.matchAll(SENTENCE_END)) {
    const end = (match.index ?? 0) + match[0].length;
    pieces.push(source.slice(start, end));
    start = end;
  }
  pieces.push(source.slice(start));

  const sentences: { body: string; leadingSpace: boolean }[] = [];
  let carry = "";
  for (const piece of pieces) {
    const raw = carry + piece;
    if (raw.replace(/\s/g, "").length < MIN_SENTENCE) {
      carry = raw;
      continue;
    }
    const leadingSpace = sentences.length > 0 && /^\s/.test(raw);
    sentences.push({ body: raw.trim(), leadingSpace });
    carry = "";
  }
  if (carry.trim()) {
    if (sentences.length) sentences[sentences.length - 1].body += carry.trimEnd();
    else sentences.push({ body: carry.trim(), leadingSpace: false });
  }
  if (sentences.length < 2) return [block];

  const prefixMatch =
    block.kind === "list" ? /^(\s*(?:[-*+]|\d+[.)])\s+(?:\[[ xX]\]\s+)?)/.exec(block.text) : null;
  const listPrefix = prefixMatch ? prefixMatch[1] : "";

  return sentences.map(({ body, leadingSpace }, part) => ({
    kind: block.kind,
    text: block.kind === "list" && part === 0 ? `${listPrefix}${body}` : body,
    body,
    depth: block.depth,
    marker: block.marker,
    group,
    part,
    leadingSpace,
  }));
}

/**
 * The composer prompt after appending a quote: the existing draft, one blank line, the quote,
 * one blank line, then the follow-up line if there is one, ready for the reply.
 */
export function appendQuote(prompt: string, quote: string, followUp = ""): string {
  const head = prompt.replace(/\s+$/, "");
  return `${head ? `${head}\n\n` : ""}${quote}\n\n${followUp}`;
}

/** Structural-marker-free Markdown body used for rendering a block on screen. */
export function blockBody(block: QuoteBlock): string {
  if (block.body !== undefined) return block.body;
  if (block.kind === "code") {
    return block.text
      .replace(/^\s*(`{3,}|~{3,})[^\n]*\n?/, "")
      .replace(/\n?\s*(`{3,}|~{3,})\s*$/, "");
  }
  if (block.kind === "heading") return block.text.replace(/^#{1,6}\s+/, "");
  if (block.kind === "quote") {
    return block.text
      .split("\n")
      .map((line) => line.replace(/^\s*>\s?/, ""))
      .join("\n");
  }
  if (block.kind === "list") {
    const first = LIST_ITEM.exec(block.text);
    if (first) {
      const task = TASK_BOX.exec(first[3]);
      return task ? task[2] : first[3];
    }
  }
  return block.text;
}

/**
 * Parses inline Markdown (code, bold, italic, strikethrough, links) into flat styled runs so
 * React Native can render visual landmarks like **bold** and `code` without a DOM.
 */
export function parseInline(text: string): InlineRun[] {
  const runs: InlineRun[] = [];
  let plain = "";
  let i = 0;

  const flushPlain = () => {
    if (plain) {
      runs.push({ kind: "text", text: plain });
      plain = "";
    }
  };

  while (i < text.length) {
    const ch = text[i];

    // Inline code: `...`
    if (ch === "`") {
      const end = text.indexOf("`", i + 1);
      if (end > i + 1 && !text.slice(i + 1, end).includes("\n")) {
        flushPlain();
        runs.push({ kind: "code", text: text.slice(i + 1, end) });
        i = end + 1;
        continue;
      }
    }

    // Links and images: [label](url) or ![alt](url)
    if (ch === "[" || (ch === "!" && text[i + 1] === "[")) {
      const startBracket = ch === "!" ? i + 1 : i;
      const closeBracket = text.indexOf("]", startBracket + 1);
      if (closeBracket > startBracket && text[closeBracket + 1] === "(") {
        const closeParen = text.indexOf(")", closeBracket + 2);
        if (closeParen > closeBracket + 1 && !text.slice(closeBracket + 2, closeParen).includes("\n")) {
          const label = text.slice(startBracket + 1, closeBracket);
          plain += label;
          i = closeParen + 1;
          continue;
        }
      }
    }

    // Bold: **...** or __...__
    if ((ch === "*" && text[i + 1] === "*") || (ch === "_" && text[i + 1] === "_")) {
      const delim = ch + ch;
      const end = text.indexOf(delim, i + 2);
      if (
        end > i + 2 &&
        !/\s/.test(text[i + 2]) &&
        !/\s/.test(text[end - 1]) &&
        !text.slice(i + 2, end).includes("\n")
      ) {
        flushPlain();
        runs.push({ kind: "bold", text: text.slice(i + 2, end) });
        i = end + 2;
        continue;
      }
    }

    // Strikethrough: ~~...~~
    if (ch === "~" && text[i + 1] === "~") {
      const end = text.indexOf("~~", i + 2);
      if (
        end > i + 2 &&
        !/\s/.test(text[i + 2]) &&
        !/\s/.test(text[end - 1]) &&
        !text.slice(i + 2, end).includes("\n")
      ) {
        flushPlain();
        runs.push({ kind: "strike", text: text.slice(i + 2, end) });
        i = end + 2;
        continue;
      }
    }

    // Italic: *...*
    if (ch === "*" && text[i + 1] !== "*" && (i === 0 || !/\w/.test(text[i - 1]))) {
      const end = text.indexOf("*", i + 1);
      if (
        end > i + 1 &&
        text[end + 1] !== "*" &&
        !/\s/.test(text[i + 1]) &&
        !/\s/.test(text[end - 1]) &&
        !text.slice(i + 1, end).includes("\n")
      ) {
        flushPlain();
        runs.push({ kind: "italic", text: text.slice(i + 1, end) });
        i = end + 1;
        continue;
      }
    }

    plain += ch;
    i++;
  }

  flushPlain();
  return runs;
}

/**
 * Plain-text fallback of a block (for accessibility labels and plain previews).
 */
export function displayText(block: QuoteBlock): string {
  const body = blockBody(block);
  if (block.kind === "code" || block.kind === "table") return body;
  const plain = parseInline(body)
    .map((run) => run.text)
    .join("");
  return block.kind === "list" && block.marker ? `${block.marker} ${plain}` : plain;
}
