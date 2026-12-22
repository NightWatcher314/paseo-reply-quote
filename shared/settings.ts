import { defineSettings } from "@getpaseo/plugin";
import { z } from "zod";

/** A button that inserts the quote followed by a ready-made line, such as a follow-up question. */
export const FollowUpSchema = z.object({
  label: z.string(),
  text: z.string(),
});
export type FollowUp = z.infer<typeof FollowUpSchema>;

/** Where the Quote sheet entry appears on desktop/web (mobile always uses the composer pill). */
export const DesktopEntrySchema = z.enum(["none", "header", "pill"]);
export type DesktopEntry = z.infer<typeof DesktopEntrySchema>;

/** Keyboard shortcuts active while the desktop floating selection bar is visible. */
export const ShortcutsSchema = z.object({
  enabled: z.boolean().default(true),
  quoteKey: z.string().default("q"),
  copyKey: z.string().default(""),
  phraseDigits: z.boolean().default(true),
});
export type ShortcutsConfig = z.infer<typeof ShortcutsSchema>;

export const DEFAULT_SHORTCUTS: ShortcutsConfig = {
  enabled: true,
  quoteKey: "q",
  copyKey: "",
  phraseDigits: true,
};

/** The most follow-ups the bar shows; each gets a number key. */
export const MAX_FOLLOW_UPS = 9;

export const quoteSettings = defineSettings({
  id: "quote",
  scope: "host",
  version: 1,
  schema: z.object({
    // Unset until the user saves their own; the client then shows defaults in the app's language.
    followUps: z.array(FollowUpSchema).max(MAX_FOLLOW_UPS).optional(),
    /** Legacy boolean kept for backward compatibility with v1.0–v1.2 settings. */
    showPillOnDesktop: z.boolean().default(false),
    desktopEntry: DesktopEntrySchema.optional(),
    shortcuts: ShortcutsSchema.optional(),
    /** Show a quick Quote button in each completed turn's footer row on desktop/web. */
    turnQuoteButton: z.boolean().optional(),
  }),
});

/** Follow-ups worth showing: both fields filled in. */
export function usableFollowUps(followUps: readonly FollowUp[]): FollowUp[] {
  return followUps
    .map((followUp) => ({ label: followUp.label.trim(), text: followUp.text.trim() }))
    .filter((followUp) => followUp.label && followUp.text)
    .slice(0, MAX_FOLLOW_UPS);
}

/** Resolves the effective desktop entry mode, honoring legacy `showPillOnDesktop`. */
export function resolveDesktopEntry(values: {
  desktopEntry?: DesktopEntry;
  showPillOnDesktop?: boolean;
}): DesktopEntry {
  if (values.desktopEntry) return values.desktopEntry;
  return values.showPillOnDesktop ? "pill" : "none";
}

/** Whether the desktop/web per-turn footer quote button is enabled (default true). */
export function resolveTurnQuoteButton(values: { turnQuoteButton?: boolean }): boolean {
  return values.turnQuoteButton ?? true;
}

/**
 * Normalizes a single-letter shortcut input (A–Z, case-insensitive).
 * Uses the last character so typing a new key replaces the old one without needing backspace.
 */
export function normalizeShortcutKey(raw: string): string {
  const trimmed = raw.trim();
  if (!trimmed) return "";
  const ch = trimmed.slice(-1).toLowerCase();
  return /^[a-z]$/.test(ch) ? ch : "";
}

/** Resolves shortcut configuration with defaults and normalized single-letter keys. */
export function resolveShortcuts(raw?: Partial<ShortcutsConfig>): ShortcutsConfig {
  return {
    enabled: raw?.enabled ?? DEFAULT_SHORTCUTS.enabled,
    quoteKey: normalizeShortcutKey(raw?.quoteKey ?? DEFAULT_SHORTCUTS.quoteKey),
    copyKey: normalizeShortcutKey(raw?.copyKey ?? DEFAULT_SHORTCUTS.copyKey),
    phraseDigits: raw?.phraseDigits ?? DEFAULT_SHORTCUTS.phraseDigits,
  };
}
