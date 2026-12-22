import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  buildOutlineEntry,
  collectReplies,
  matchAssistantMarkdown,
  mergeNewer,
  mergeOlder,
  repliesOverlap,
  type TimelineEntryLike,
} from "../client/replies.ts";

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
    assert.equal(replies[0].prompts.length, 1);
    assert.equal(replies[0].prompts[0].source, "user");
    assert.equal(replies[0].prompts[0].blocks[0].text, "First question");
    assert.equal(replies[0].steps.length, 1);
    assert.equal(replies[0].final?.blocks[0].text, "Final answer 1.");
    assert.equal(replies[1].prompts[0].blocks[0].text, "Second question");
    assert.equal(replies[1].steps.length, 0);
  });

  it("keeps a turn that only has a user message so it can be quoted before the reply arrives", () => {
    const replies = collectReplies([
      { timestamp: "2026-12-07T01:02:00Z", seqStart: 10, item: { type: "user_message", messageId: "u3", text: "Pending prompt" } },
    ]);
    assert.equal(replies.length, 1);
    assert.equal(replies[0].prompts[0].blocks[0].text, "Pending prompt");
    assert.equal(replies[0].final, undefined);
  });

  it("splits turns on cross-session agent_message, agent_finished, and heartbeat tool calls", () => {
    const entries: TimelineEntryLike[] = [
      { timestamp: "2026-12-07T01:00:00Z", seqStart: 1, item: { type: "user_message", messageId: "u1", text: "Start task" } },
      { timestamp: "2026-12-07T01:00:05Z", seqStart: 2, item: { type: "assistant_message", messageId: "a1", text: "Delegated to worker." } },
      {
        timestamp: "2026-12-07T01:01:00Z",
        seqStart: 3,
        item: {
          type: "tool_call",
          callId: "c1",
          name: "agent_message",
          agentMessage: {
            event: "message",
            sender: { id: "ag-2", title: "Worker A" },
            text: "Build finished with 0 errors.",
          },
          detail: { type: "plain_text", label: "Worker A", text: "Build finished with 0 errors." },
        },
      },
      { timestamp: "2026-12-07T01:01:10Z", seqStart: 4, item: { type: "assistant_message", messageId: "a2", text: "Great, proceeding to deploy." } },
      {
        timestamp: "2026-12-07T01:02:00Z",
        seqStart: 5,
        item: {
          type: "tool_call",
          callId: "c2",
          name: "agent_finished",
          detail: { type: "plain_text", label: "Deployer", text: "Deployed v1.3.3." },
        },
      },
      { timestamp: "2026-12-07T01:02:10Z", seqStart: 6, item: { type: "assistant_message", messageId: "a3", text: "All done!" } },
      {
        timestamp: "2026-12-07T01:05:00Z",
        seqStart: 7,
        item: {
          type: "tool_call",
          callId: "c3",
          name: "heartbeat",
          detail: { type: "plain_text", label: "Watchdog", text: "Check service health" },
        },
      },
      { timestamp: "2026-12-07T01:05:05Z", seqStart: 8, item: { type: "assistant_message", messageId: "a4", text: "Service is healthy." } },
    ];

    const replies = collectReplies(entries);
    assert.equal(replies.length, 4);

    assert.equal(replies[0].prompts[0].source, "user");
    assert.equal(replies[0].final?.blocks[0].text, "Delegated to worker.");
    assert.equal(replies[0].steps.length, 0);

    assert.equal(replies[1].prompts[0].source, "agent");
    assert.equal(replies[1].prompts[0].sender, "Worker A");
    assert.equal(replies[1].prompts[0].blocks[0].text, "Build finished with 0 errors.");
    assert.equal(replies[1].final?.blocks[0].text, "Great, proceeding to deploy.");

    assert.equal(replies[2].prompts[0].source, "agent");
    assert.equal(replies[2].prompts[0].sender, "Deployer");
    assert.equal(replies[2].prompts[0].blocks[0].text, "Deployed v1.3.3.");
    assert.equal(replies[2].final?.blocks[0].text, "All done!");

    assert.equal(replies[3].prompts[0].source, "system");
    assert.equal(replies[3].prompts[0].sender, "Watchdog");
    assert.equal(replies[3].prompts[0].blocks[0].text, "Check service health");
    assert.equal(replies[3].final?.blocks[0].text, "Service is healthy.");
  });

  it("respects turnId boundaries and keeps steered triggers in the same turn", () => {
    const entries: TimelineEntryLike[] = [
      {
        turnId: "turn-1",
        timestamp: "2026-12-07T01:00:00Z",
        seqStart: 1,
        item: {
          type: "tool_call",
          callId: "c1",
          name: "agent_message",
          agentMessage: { event: "message", sender: { id: "a", title: "Peer 1" }, text: "First ping" },
        },
      },
      {
        turnId: "turn-1",
        timestamp: "2026-12-07T01:00:01Z",
        seqStart: 2,
        item: {
          type: "tool_call",
          callId: "c2",
          name: "agent_message",
          agentMessage: { event: "message", sender: { id: "b", title: "Peer 2" }, text: "Second ping" },
        },
      },
      {
        turnId: "turn-1",
        timestamp: "2026-12-07T01:00:05Z",
        seqStart: 3,
        item: { type: "assistant_message", messageId: "m1", text: "Handled both pings." },
      },
      {
        turnId: "turn-2",
        timestamp: "2026-12-07T01:01:00Z",
        seqStart: 4,
        item: { type: "assistant_message", messageId: "m2", text: "Separate turn reply." },
      },
    ];

    const replies = collectReplies(entries);
    assert.equal(replies.length, 2);
    assert.equal(replies[0].prompts.length, 2);
    assert.equal(replies[0].prompts[0].sender, "Peer 1");
    assert.equal(replies[0].prompts[1].sender, "Peer 2");
    assert.equal(replies[0].final?.blocks[0].text, "Handled both pings.");
    assert.equal(replies[1].prompts.length, 0);
    assert.equal(replies[1].final?.blocks[0].text, "Separate turn reply.");
  });

  it("splits visual turns on every user_message even when steered into the same turnId", () => {
    const entries: TimelineEntryLike[] = [
      { turnId: "turn-1", timestamp: "2026-12-07T01:00:00Z", seqStart: 1, item: { type: "user_message", messageId: "u1", text: "First prompt" } },
      { turnId: "turn-1", timestamp: "2026-12-07T01:00:05Z", seqStart: 2, item: { type: "assistant_message", messageId: "a1", text: "Working on first." } },
      { turnId: "turn-1", timestamp: "2026-12-07T01:00:08Z", seqStart: 3, item: { type: "user_message", messageId: "u2", text: "Steered follow-up" } },
      { turnId: "turn-1", timestamp: "2026-12-07T01:00:12Z", seqStart: 4, item: { type: "assistant_message", messageId: "a2", text: "Handling follow-up." } },
    ];

    const replies = collectReplies(entries);
    assert.equal(replies.length, 2);
    assert.equal(replies[0].prompts[0].blocks[0].text, "First prompt");
    assert.equal(replies[0].final?.blocks[0].text, "Working on first.");
    assert.equal(replies[1].prompts[0].blocks[0].text, "Steered follow-up");
    assert.equal(replies[1].final?.blocks[0].text, "Handling follow-up.");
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
    assert.equal(repliesOverlap(cached, fresh), true);
  });

  it("detects when cached and fresh tail slices are disjoint so intermediate turns are not skipped", () => {
    const cached = collectReplies([
      { timestamp: "2026-12-07T01:00:00Z", seqStart: 1, item: { type: "user_message", messageId: "u1", text: "Turn 1" } },
      { timestamp: "2026-12-07T01:00:05Z", seqStart: 2, item: { type: "assistant_message", messageId: "a1", text: "Answer 1" } },
    ]);
    const fresh = collectReplies([
      { timestamp: "2026-12-07T01:05:00Z", seqStart: 10, item: { type: "user_message", messageId: "u3", text: "Turn 3" } },
      { timestamp: "2026-12-07T01:05:05Z", seqStart: 11, item: { type: "assistant_message", messageId: "a3", text: "Answer 3" } },
    ]);

    assert.equal(repliesOverlap(cached, fresh), false);
    assert.equal(repliesOverlap([], fresh), false);
  });

  it("builds prompt-delimited outline entries with source, preview, and search text", () => {
    const replies = collectReplies([
      {
        turnId: "t1",
        timestamp: "2026-12-07T02:00:00Z",
        seqStart: 1,
        item: {
          type: "tool_call",
          callId: "c1",
          name: "agent_message",
          agentMessage: { event: "message", sender: { id: "ag-2", title: "Reviewer" }, text: "## Check logs\nDetails here" },
        },
      },
      { turnId: "t1", timestamp: "2026-12-07T02:00:05Z", seqStart: 2, item: { type: "assistant_message", messageId: "a1", text: "Looks good." } },
      { turnId: "t2", timestamp: "2026-12-07T02:01:00Z", seqStart: 3, item: { type: "assistant_message", messageId: "a2", text: "Orphan reply" } },
    ]);

    const first = buildOutlineEntry(replies[0]);
    assert.equal(first.source, "agent");
    assert.equal(first.sender, "Reviewer");
    assert.equal(first.preview, "Check logs");
    assert.ok(first.searchText.includes("reviewer"));
    assert.ok(first.searchText.includes("looks good"));

    const second = buildOutlineEntry(replies[1]);
    assert.equal(second.source, "assistant");
    assert.equal(second.preview, "Orphan reply");
  });
});

describe("matchAssistantMarkdown", () => {
  it("matches exact rendered plain text back to raw Markdown", () => {
    const raw = "## Summary\n\nUse **cache** with `foo()`.\n\n```ts\nconst x = 1;\n```";
    const entries: TimelineEntryLike[] = [
      { timestamp: "2026-12-07T02:00:00Z", seqStart: 1, item: { type: "user_message", messageId: "u1", text: "Explain" } },
      { timestamp: "2026-12-07T02:00:05Z", seqStart: 2, item: { type: "assistant_message", messageId: "a1", text: raw } },
    ];
    assert.equal(matchAssistantMarkdown(entries, "Summary Use cache with foo(). const x = 1;"), raw);
  });

  it("prefers the newest matching reply and returns null when unmatched", () => {
    const entries: TimelineEntryLike[] = [
      { timestamp: "2026-12-07T02:00:00Z", seqStart: 1, item: { type: "assistant_message", messageId: "a1", text: "Done." } },
      { timestamp: "2026-12-07T02:01:00Z", seqStart: 2, item: { type: "assistant_message", messageId: "a2", text: "Done." } },
    ];
    assert.equal(matchAssistantMarkdown(entries, "Done."), "Done.");
    assert.equal(matchAssistantMarkdown(entries, "Completely unrelated text"), null);
  });

  it("tolerates minor DOM vs Markdown differences on longer replies", () => {
    const raw =
      "First check the configuration file and then run the verification suite to confirm every single test passes cleanly.";
    const entries: TimelineEntryLike[] = [
      { timestamp: "2026-12-07T02:00:00Z", seqStart: 1, item: { type: "assistant_message", messageId: "a1", text: raw } },
    ];
    const dom =
      "First check the configuration file and then run the verification suite to confirm every single test passes cleanly";
    assert.equal(matchAssistantMarkdown(entries, dom), raw);
  });
});
