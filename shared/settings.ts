import { defineSettings } from "@getpaseo/plugin";
import { z } from "zod";

/** A button that inserts the quote followed by a ready-made line, such as a follow-up question. */
export const FollowUpSchema = z.object({
  label: z.string(),
  text: z.string(),
});
export type FollowUp = z.infer<typeof FollowUpSchema>;

/** The most follow-ups the bar shows; each gets a number key. */
export const MAX_FOLLOW_UPS = 9;

export const quoteSettings = defineSettings({
  id: "quote",
  scope: "host",
  version: 1,
  schema: z.object({
    // Unset until the user saves their own; the client then shows defaults in the app's language.
    followUps: z.array(FollowUpSchema).max(MAX_FOLLOW_UPS).optional(),
    showPillOnDesktop: z.boolean().default(false),
  }),
});

/** Follow-ups worth showing: both fields filled in. */
export function usableFollowUps(followUps: readonly FollowUp[]): FollowUp[] {
  return followUps
    .map((followUp) => ({ label: followUp.label.trim(), text: followUp.text.trim() }))
    .filter((followUp) => followUp.label && followUp.text)
    .slice(0, MAX_FOLLOW_UPS);
}
