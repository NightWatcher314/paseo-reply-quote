import type { PluginComposer } from "@getpaseo/plugin/client";
import { appendQuote, toBlockquote } from "./blocks";

/**
 * Appends `text` to the composer's draft as a Markdown blockquote, followed by `followUp` when
 * given, then puts the cursor at the end. The draft keeps what was already typed.
 */
export async function insertQuote(composer: PluginComposer, text: string, followUp = ""): Promise<void> {
  const prompt = appendQuote(composer.prompt, toBlockquote(text), followUp);
  composer.setPrompt(prompt);
  try {
    await composer.focus({ selection: { start: prompt.length, end: prompt.length } });
  } catch {
    // The quote is in the composer; focus is a convenience.
  }
}
