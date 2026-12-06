import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  appendQuote,
  joinBlocks,
  splitBlocks,
  splitCodeLines,
  splitSentences,
  toBlockquote,
  wrapFencedCode,
} from "../client/blocks.ts";

describe("splitBlocks", () => {
  it("parses headings, paragraphs, blockquotes, tables, and fenced code blocks", () => {
    const md = [
      "## Summary",
      "",
      "First paragraph with `code`.",
      "",
      "> Quoted note",
      "",
      "| A | B |",
      "| - | - |",
      "| 1 | 2 |",
      "",
      "```ts",
      "const x = 1;",
      "console.log(x);",
      "```",
    ].join("\n");

    const blocks = splitBlocks(md);
    assert.deepEqual(
      blocks.map((b) => b.kind),
      ["heading", "text", "quote", "table", "code"],
    );
    assert.equal(blocks[0].level, 2);
    assert.equal(blocks[4].lang, "ts");
    assert.equal(blocks[4].body, "const x = 1;\nconsole.log(x);");
  });

  it("preserves nested list depth and task checkboxes", () => {
    const md = [
      "- Parent",
      "  - Child A",
      "    - Grandchild",
      "- [x] Done task",
      "- [ ] Open task",
    ].join("\n");

    const blocks = splitBlocks(md);
    assert.equal(blocks.length, 5);
    assert.deepEqual(
      blocks.map((b) => b.depth),
      [0, 1, 2, 0, 0],
    );
    assert.equal(blocks[3].marker, "☑");
    assert.equal(blocks[4].marker, "☐");
  });
});

describe("splitSentences & joinBlocks", () => {
  it("splits English and Chinese sentences and rejoins adjacent selections", () => {
    const [para] = splitBlocks("First sentence here. Second sentence here. Third one.");
    const sentences = splitSentences(para, "m:0");
    assert.equal(sentences.length, 3);
    assert.equal(joinBlocks([sentences[0], sentences[1]]), "First sentence here. Second sentence here.");
    assert.equal(joinBlocks([sentences[0], sentences[2]]), "First sentence here.\n\nThird one.");

    const [zh] = splitBlocks("第一句话在这里。第二句话在这里！第三句话。");
    const zhParts = splitSentences(zh, "m:1");
    assert.equal(zhParts.length, 3);
    assert.equal(joinBlocks([zhParts[0], zhParts[1]]), "第一句话在这里。第二句话在这里！");
  });

  it("normalizes indentation when quoting nested list sub-items", () => {
    const blocks = splitBlocks("- Parent\n  - Child A\n    - Grandchild");
    assert.equal(joinBlocks([blocks[1], blocks[2]]), "- Child A\n  - Grandchild");
  });
});

describe("splitCodeLines & wrapFencedCode", () => {
  it("merges contiguous code lines into one fenced block and splits non-contiguous groups", () => {
    const [code] = splitBlocks("```ts\nfunction a() {\n  const x = 1;\n  const y = 2;\n  return x + y;\n}\n```");
    const lines = splitCodeLines(code, "m:0");
    assert.equal(lines.length, 5);

    // Contiguous lines 2..3 dedent and merge into one ts fence.
    assert.equal(joinBlocks([lines[1], lines[2]]), "```ts\nconst x = 1;\nconst y = 2;\n```");

    // Non-contiguous lines emit two separate fenced blocks.
    assert.equal(joinBlocks([lines[0], lines[3]]), "```ts\nfunction a() {\n```\n\n```ts\nreturn x + y;\n```");
  });

  it("uses longer backtick fence when code contains triple backticks", () => {
    assert.equal(wrapFencedCode("const md = '```js';", "ts"), "````ts\nconst md = '```js';\n````");
  });
});

describe("toBlockquote & appendQuote", () => {
  it("formats multiline blockquotes and appends follow-up cleanly", () => {
    const quoted = toBlockquote("line 1\n\nline 2");
    assert.equal(quoted, "> line 1\n>\n> line 2");
    assert.equal(appendQuote("Existing draft", quoted, "Expand?"), "Existing draft\n\n> line 1\n>\n> line 2\n\nExpand?");
  });
});
