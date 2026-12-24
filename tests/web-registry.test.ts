import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { DEFAULT_SHORTCUTS } from "../shared/settings.ts";
import {
  joinWebQuote,
  WEB_QUOTE_REGISTRY_KEY,
  type WebQuoteMember,
  type WebQuoteRegistry,
} from "../client/web-registry.ts";

/** A fake installation whose host runs `agents`; `focused` is the focused agent, if on this host. */
function member(name: string, agents: string[], focused: string | null = null) {
  const quoted: Array<{ text: string; agentId: string | null }> = [];
  const value: WebQuoteMember = {
    owns: (agentId) => (agentId === null ? focused !== null : agents.includes(agentId)),
    async quote(text, agentId) {
      if (!(agentId === null ? focused !== null : agents.includes(agentId))) return false;
      quoted.push({ text, agentId });
      return true;
    },
    resolveMarkdown: async () => null,
    copy: async () => {},
    followUps: () => [{ label: name, text: name }],
    shortcuts: () => DEFAULT_SHORTCUTS,
    turnQuoteButton: () => true,
    refresh: () => {},
    text: (key) => `${name}:${key}`,
  };
  return { value, quoted };
}

/** Counts how often the shared UI is mounted and torn down, and keeps the registry it got. */
function installer() {
  const calls = { installs: 0, teardowns: 0 };
  let registry: WebQuoteRegistry | null = null;
  const install = (next: WebQuoteRegistry) => {
    calls.installs += 1;
    registry = next;
    return () => {
      calls.teardowns += 1;
    };
  };
  return { calls, install, registry: () => registry! };
}

/** What the shared bar does on Quote: route to the owner of the chat, or report no composer. */
async function quoteThrough(registry: WebQuoteRegistry, text: string, agentId: string | null) {
  const owner = registry.owner(agentId);
  return owner ? owner.quote(text, agentId, "") : false;
}

describe("joinWebQuote", () => {
  it("mounts one selection bar for every installation in the window", () => {
    const scope = {};
    const ui = installer();
    const a = joinWebQuote(member("a", ["agent-a"]).value, ui.install, scope);
    const b = joinWebQuote(member("b", ["agent-b"]).value, ui.install, scope);
    assert.equal(ui.calls.installs, 1);
    a.leave();
    b.leave();
  });

  it("routes a quote to the installation whose host runs the agent", async () => {
    const scope = {};
    const ui = installer();
    const a = member("a", ["agent-a"]);
    const b = member("b", ["agent-b"]);
    const joinedA = joinWebQuote(a.value, ui.install, scope);
    const joinedB = joinWebQuote(b.value, ui.install, scope);
    const registry = ui.registry();

    assert.equal(await quoteThrough(registry, "from b", "agent-b"), true);
    assert.equal(await quoteThrough(registry, "from a", "agent-a"), true);
    assert.deepEqual(a.quoted, [{ text: "from a", agentId: "agent-a" }]);
    assert.deepEqual(b.quoted, [{ text: "from b", agentId: "agent-b" }]);
    assert.equal(registry.owner("agent-b")?.text("quote"), "b:quote");
    joinedA.leave();
    joinedB.leave();
  });

  it("uses the installation of the focused agent when the chat names no agent", () => {
    const scope = {};
    const ui = installer();
    const a = joinWebQuote(member("a", ["agent-a"]).value, ui.install, scope);
    const b = joinWebQuote(member("b", ["agent-b"], "agent-b").value, ui.install, scope);
    assert.equal(ui.registry().owner(null)?.text("quote"), "b:quote");
    a.leave();
    b.leave();
  });

  it("finds no owner for a chat on a host without the plugin, so no bar shows there", async () => {
    const scope = {};
    const ui = installer();
    const a = joinWebQuote(member("a", ["agent-a"]).value, ui.install, scope);
    assert.equal(ui.registry().owner("agent-on-other-host"), null);
    assert.equal(ui.registry().owner(null), null);
    assert.equal(await quoteThrough(ui.registry(), "x", "agent-on-other-host"), false);
    a.leave();
  });

  it("keeps working for the remaining installation after one leaves", async () => {
    const scope = {};
    const ui = installer();
    const b = member("b", ["agent-b"]);
    const joinedA = joinWebQuote(member("a", ["agent-a"]).value, ui.install, scope);
    const joinedB = joinWebQuote(b.value, ui.install, scope);
    const changes: number[] = [];
    const stop = ui.registry().onChange(() => changes.push(1));

    joinedA.leave();
    assert.equal(ui.calls.teardowns, 0);
    assert.equal(changes.length, 1);
    assert.equal(ui.registry().owner("agent-a"), null);
    assert.equal(await quoteThrough(ui.registry(), "still", "agent-b"), true);
    assert.deepEqual(b.quoted, [{ text: "still", agentId: "agent-b" }]);

    stop();
    joinedB.leave();
  });

  it("tears the shared UI down when the last installation leaves, and mounts it again on rejoin", () => {
    const scope: Record<symbol, unknown> = {};
    const ui = installer();
    const a = joinWebQuote(member("a", ["agent-a"]).value, ui.install, scope);
    const b = joinWebQuote(member("b", ["agent-b"]).value, ui.install, scope);
    b.leave();
    a.leave();
    a.leave();
    assert.equal(ui.calls.teardowns, 1);
    assert.equal(WEB_QUOTE_REGISTRY_KEY in scope, false);

    const again = joinWebQuote(member("c", ["agent-c"]).value, ui.install, scope);
    assert.equal(ui.calls.installs, 2);
    again.leave();
    assert.equal(ui.calls.teardowns, 2);
  });

  it("tells the shared UI when an installation changes its settings", () => {
    const scope = {};
    const ui = installer();
    const a = joinWebQuote(member("a", ["agent-a"]).value, ui.install, scope);
    let changes = 0;
    ui.registry().onChange(() => {
      changes += 1;
    });
    a.changed();
    assert.equal(changes, 1);
    a.leave();
    a.changed();
    assert.equal(changes, 1);
  });
});
