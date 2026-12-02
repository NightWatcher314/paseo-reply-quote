import type { PluginServerContext } from "@getpaseo/plugin/server";
import { quoteSettings } from "./shared/settings";

export default function contribute(server: PluginServerContext) {
  // Stores the follow-up phrases; the app reads and edits them.
  server.registerSettings(quoteSettings);
  return () => {};
}
