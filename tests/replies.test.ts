import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { collectReplies, mergeNewer, mergeOlder, type TimelineEntryLike } from "../client/replies.ts";

describe("collectReplies & mergeOlder", () => {
  it("groups assistant messages by user turn, separates intermediate steps, and deduplicates", () => {
    const entries: TimelineEntryLike[] = [
      { timestamp: "2026-12-07T01:00:00Z", seqStart: 1, item: { type: "user_message", messageId: "u1", text: "First question" } },
      { timestamp: "2026-12-07T01:00:05Z", seqStart: 2, item: { type: "assistant_message", messageId: "a1", text: "Checking files…" } },
      { timestamp: "2026-12-07T01:00:05Z", seqStart: 3, item: { type: "assistant_message", messageId: "a1", text: "Checking files…" } },
      { timestamp: "2026-12-07T01:00:10Z", seqStart: 4, item: { type: "assistant_message", messageId: "a2", text: "Final answer 1." } },
      { timestamp: "2026-12-07T01:01:00Z", seqStart: 5, item: { type: "user_message", messageId: "u2", text: "Second question" } },
      { timestamp: "2026-12-07T01:01:10Z", seqStart: 6, item: { type: "assistant_message", messageId: "a3", text: "Final answer 2." } },
    ];

    const replies = collectReplies(entries);
    assert.equal(replies.length, 2);
    assert.equal(replies[0].question, "First question");
    assert.equal(replies[0].prompt?.blocks[0].text, "First question");
    assert.equal(replies[0].steps.length, 1);
    assert.equal(replies[0].final?.blocks[0].text, "Final answer 1.");
    assert.equal(replies[1].question, "Second question");
    assert.equal(replies[1].steps.length, 0);
  });

  it("keeps a turn that only has a user message so it can be quoted before the reply arrives", () => {
    const replies = collectReplies([
      { timestamp: "2026-12-07T01:02:00Z", seqStart: 10, item: { type: "user_message", messageId: "u3", text: "Pending prompt" } },
    ]);
    assert.equal(replies.length, 1);
    assert.equal(replies[0].prompt?.blocks[0].text, "Pending prompt");
    assert.equal(replies[0].final, undefined);
  });

  it("merges older pages in front without duplicating existing turns", () => {
    const older = collectReplies([
      { timestamp: "2026-12-07T00:50:00Z", seqStart: 1, item: { type: "user_message", messageId: "u0", text: "Old" } },
      { timestamp: "2026-12-07T00:50:05Z", seqStart: 2, item: { type: "assistant_message", messageId: "a0", text: "Old answer" } },
      { timestamp: "2026-12-07T01:00:00Z", seqStart: 3, item: { type: "user_message", messageId: "u1", text: "Overlap" } },
      { timestamp: "2026-12-07T01:00:05Z", seqStart: 4, item: { type: "assistant_message", messageId: "a1", text: "Overlap answer" } },
    ]);
    const loaded = collectReplies([
      { timestamp: "2026-12-07T01:00:00Z", seqStart: 3, item: { type: "user_message", messageId: "u1", text: "Overlap" } },
      { timestamp: "2026-12-07T01:00:05Z", seqStart: 4, item: { type: "assistant_message", messageId: "a1", text: "Overlap answer" } },
    ]);

    const merged = mergeOlder(older, loaded);
    assert.equal(merged.length, 2);
    assert.deepEqual(
      merged.map((r) => r.key),
      ["u-u0", "u-u1"],
    );
  });

  it("merges fresher tail replies in place and appends new turns", () => {
    const cached = collectReplies([
      { timestamp: "2026-12-07T01:00:00Z", seqStart: 1, item: { type: "user_message", messageId: "u1", text: "Q1" } },
      { timestamp: "2026-12-07T01:00:05Z", seqStart: 2, item: { type: "assistant_message", messageId: "a1", text: "Partial" } },
    ]);
    const fresh = collectReplies([
      { timestamp: "2026-12-07T01:00:00Z", seqStart: 1, item: { type: "user_message", messageId: "u1", text: "Q1" } },
      { timestamp: "2026-12-07T01:00:10Z", seqStart: 3, item: { type: "assistant_message", messageId: "a1b", text: "Final Q1" } },
      { timestamp: "2026-12-07T01:01:00Z", seqStart: 4, item: { type: "user_message", messageId: "u2", text: "Q2" } },
      { timestamp: "2026-12-07T01:01:05Z", seqStart: 5, item: { type: "assistant_message", messageId: "a2", text: "Answer Q2" } },
    ]);

    const merged = mergeNewer(cached, fresh);
    assert.equal(merged.length, 2);
    assert.equal(merged[0].final?.blocks[0].text, "Final Q1");
    assert.equal(merged[1].final?.blocks[0].text, "Answer Q2");
  });
});
