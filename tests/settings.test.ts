import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  DEFAULT_SHORTCUTS,
  normalizeShortcutKey,
  resolveDesktopEntry,
  resolveShortcuts,
  resolveTurnQuoteButton,
} from "../shared/settings.ts";

describe("resolveDesktopEntry", () => {
  it("prefers explicit desktopEntry and falls back to legacy showPillOnDesktop", () => {
    assert.equal(resolveDesktopEntry({}), "none");
    assert.equal(resolveDesktopEntry({ showPillOnDesktop: true }), "pill");
    assert.equal(resolveDesktopEntry({ showPillOnDesktop: true, desktopEntry: "header" }), "header");
    assert.equal(resolveDesktopEntry({ showPillOnDesktop: true, desktopEntry: "none" }), "none");
  });
});

describe("resolveTurnQuoteButton", () => {
  it("defaults to true when unset and honors explicit false", () => {
    assert.equal(resolveTurnQuoteButton({}), true);
    assert.equal(resolveTurnQuoteButton({ turnQuoteButton: true }), true);
    assert.equal(resolveTurnQuoteButton({ turnQuoteButton: false }), false);
  });
});

describe("normalizeShortcutKey & resolveShortcuts", () => {
  it("normalizes single ASCII letters and replaces on new key input", () => {
    assert.equal(normalizeShortcutKey("Q"), "q");
    assert.equal(normalizeShortcutKey("QE"), "e");
    assert.equal(normalizeShortcutKey("  c "), "c");
    assert.equal(normalizeShortcutKey("1"), "");
    assert.equal(normalizeShortcutKey(""), "");
  });

  it("fills defaults and normalizes custom keys", () => {
    assert.deepEqual(resolveShortcuts(undefined), DEFAULT_SHORTCUTS);
    assert.deepEqual(
      resolveShortcuts({ enabled: true, quoteKey: "QE", copyKey: "C", phraseDigits: false }),
      { enabled: true, quoteKey: "e", copyKey: "c", phraseDigits: false },
    );
  });
});
