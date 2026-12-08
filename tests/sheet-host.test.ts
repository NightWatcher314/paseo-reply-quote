import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  createSheetModalStore,
  detectHostCapabilities,
  LEGACY_DESKTOP_SHEET_HEIGHT,
  QUOTE_ACTIONS,
  QUOTE_DEFAULT_KEYBINDINGS,
  RAW_DESKTOP_POPOVER_HEIGHT,
  RAW_DESKTOP_POPOVER_WIDTH,
  resolveQuoteSheetAgentId,
  resolveSheetLayout,
  type QuoteSheetBaseProps,
} from "../client/sheet-host.ts";

describe("detectHostCapabilities", () => {
  it("enables 0.20 capabilities when declarative pill and action APIs are present", () => {
    const caps = detectHostCapabilities({
      addComposerPillItem: (() => () => {}) as never,
      addAction: (() => () => {}) as never,
      addKeybinding: (() => () => {}) as never,
    });
    assert.deepEqual(caps, {
      declarativePill: true,
      rawPopoverCanvas: true,
      nativeActions: true,
    });
  });

  it("falls back cleanly on <= 0.19 hosts without 0.20 APIs", () => {
    const caps = detectHostCapabilities({});
    assert.deepEqual(caps, {
      declarativePill: false,
      rawPopoverCanvas: false,
      nativeActions: false,
    });
  });
});

describe("resolveSheetLayout", () => {
  it("uses fixed-header/footer inner scroll layout on Paseo >= 0.20 compact sheets", () => {
    const layout = resolveSheetLayout({
      compact: true,
      boundedCanvas: true,
      surface: "popover",
      windowHeight: 844,
    });
    assert.equal(layout.useOwnScroll, true);
    assert.equal(layout.reverseOutlineOrder, false);
    assert.equal(layout.showTopQuickInsert, false);
    assert.equal(layout.sheetStyle.flex, 1);
    assert.equal(layout.sheetStyle.paddingHorizontal, 14);
  });

  it("preserves single-scroll fallback on Paseo <= 0.19 compact sheets", () => {
    const layout = resolveSheetLayout({
      compact: true,
      boundedCanvas: false,
      surface: "popover",
      windowHeight: 844,
    });
    assert.equal(layout.useOwnScroll, false);
    assert.equal(layout.reverseOutlineOrder, true);
    assert.equal(layout.showTopQuickInsert, true);
    assert.equal(layout.sheetStyle.flex, undefined);
    assert.equal(layout.sheetStyle.paddingHorizontal, undefined);
  });

  it("fits Paseo >= 0.20 raw desktop popovers inside 420x440 with internal padding", () => {
    const layout = resolveSheetLayout({
      compact: false,
      boundedCanvas: true,
      surface: "popover",
      windowHeight: 900,
    });
    assert.equal(layout.useOwnScroll, true);
    assert.equal(layout.sheetStyle.width, RAW_DESKTOP_POPOVER_WIDTH);
    assert.equal(layout.sheetStyle.height, RAW_DESKTOP_POPOVER_HEIGHT);
    assert.equal(layout.sheetStyle.paddingHorizontal, 12);
  });

  it("fills desktop Modal canvas when opened via shortcut or Command Center", () => {
    const layout = resolveSheetLayout({
      compact: false,
      boundedCanvas: true,
      surface: "modal",
      windowHeight: 900,
    });
    assert.equal(layout.useOwnScroll, true);
    assert.equal(layout.sheetStyle.flex, 1);
    assert.equal(layout.sheetStyle.width, "100%");
  });

  it("keeps legacy 404px box on <= 0.19 desktop popovers", () => {
    const layout = resolveSheetLayout({
      compact: false,
      boundedCanvas: false,
      surface: "popover",
      windowHeight: 900,
    });
    assert.equal(layout.useOwnScroll, true);
    assert.equal(layout.sheetStyle.height, LEGACY_DESKTOP_SHEET_HEIGHT);
    assert.equal(layout.sheetStyle.paddingHorizontal, undefined);
  });
});

describe("resolveQuoteSheetAgentId", () => {
  const base = { theme: {} as never, host: {} as never, layout: { compact: false } as never, close() {} };

  it("reads agentId from declarative composer pill popover props", () => {
    const props = {
      ...base,
      workspaceId: "ws-1",
      agentId: "agent-1",
      openScreen() {},
    } as QuoteSheetBaseProps;
    assert.equal(resolveQuoteSheetAgentId(props, () => "dom-agent"), "agent-1");
  });

  it("reads agentId from imperative agent button props", () => {
    const props = {
      ...base,
      context: "agent",
      workspaceId: "ws-1",
      agentId: "agent-2",
    } as QuoteSheetBaseProps;
    assert.equal(resolveQuoteSheetAgentId(props, () => "dom-agent"), "agent-2");
  });

  it("falls back to active DOM agent for workspace header button", () => {
    const props = {
      ...base,
      context: "workspace",
      workspaceId: "ws-1",
    } as QuoteSheetBaseProps;
    assert.equal(resolveQuoteSheetAgentId(props, () => "dom-agent"), "dom-agent");
  });
});

describe("createSheetModalStore", () => {
  it("deduplicates modal ownership when the same agent is mounted in multiple panes", () => {
    const store = createSheetModalStore();
    store.claimHost("agent-1", 1);
    store.claimHost("agent-1", 2);

    store.toggle("agent-1");
    assert.equal(store.getOpenAgentId(), "agent-1");
    assert.equal(store.isModalHost("agent-1", 1), true);
    assert.equal(store.isModalHost("agent-1", 2), false);

    // Releasing the first host transfers ownership to the second.
    store.releaseHost("agent-1", 1);
    assert.equal(store.isModalHost("agent-1", 2), true);

    // Toggling closes it; releasing the last host also clears stale open state.
    store.toggle("agent-1");
    assert.equal(store.getOpenAgentId(), null);

    store.open("agent-1");
    store.releaseHost("agent-1", 2);
    assert.equal(store.getOpenAgentId(), null);
  });
});

describe("QUOTE_DEFAULT_KEYBINDINGS", () => {
  it("covers every declared action without duplicate combos in the same scope", () => {
    const actions = new Set(Object.values(QUOTE_ACTIONS));
    const bound = new Set(QUOTE_DEFAULT_KEYBINDINGS.map((b) => b.action));
    assert.deepEqual(bound, actions);
    const seen = new Set<string>();
    for (const binding of QUOTE_DEFAULT_KEYBINDINGS) {
      const scope = "when" in binding ? binding.when.scope : "global";
      const key = `${scope}:${binding.combo}`;
      assert.equal(seen.has(key), false, `duplicate keybinding ${key}`);
      seen.add(key);
    }
  });
});
