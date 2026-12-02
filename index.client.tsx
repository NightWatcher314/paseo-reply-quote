import { settingsRpc } from "@getpaseo/plugin";
import type { PluginButtonRegistration, PluginClientContext } from "@getpaseo/plugin/client";
import { copyText } from "@getpaseo/plugin/client/ui";
import { Platform } from "react-native";
import { defaultFollowUps, messages } from "./client/i18n";
import { insertQuote } from "./client/insert";
import { QuoteSheet } from "./client/quote-sheet";
import { FollowUpSettings } from "./client/settings-screen";
import { installSelectionQuote } from "./client/web";
import { quoteSettings, usableFollowUps, type FollowUp } from "./shared/settings";

interface AgentLike {
  id: string;
  workspaceId?: string | null;
  archivedAt?: string | null;
}

export default function contribute(client: PluginClientContext) {
  const removeSettings = client.addSettingsScreen({
    id: "follow-ups",
    title: messages.message("settings.title"),
    icon: "TextQuote",
    Component: FollowUpSettings,
  });
  // Web and desktop quote from a bar that pops up over selected chat text. Phones and tablets
  // cannot extend the system selection menu, so they get the composer pill instead.
  const removeQuoting = Platform.OS === "web" ? contributeSelectionBar(client) : contributePills(client);
  return () => {
    removeQuoting();
    removeSettings();
  };
}

function contributeSelectionBar(client: PluginClientContext) {
  // The bar is plain DOM outside React, so it keeps the last phrases read and rereads them each
  // time it opens; an edit shows up from the next selection on. Null means the user never saved
  // any, so the defaults follow the app's language.
  const t: Parameters<typeof defaultFollowUps>[0] = (key) => client.i18n.t(messages, key);
  let saved: readonly FollowUp[] | null = null;
  let reading = false;
  const refresh = () => {
    if (reading) return;
    reading = true;
    client
      .rpc(settingsRpc(quoteSettings.id).read, {})
      .then((result) => {
        if (result.status !== "ready") return;
        const parsed = quoteSettings.schema.safeParse(result.values);
        if (parsed.success) saved = parsed.data.followUps ?? null;
      })
      .catch(() => {
        // Keep the phrases already loaded.
      })
      .finally(() => {
        reading = false;
      });
  };
  refresh();
  return installSelectionQuote({
    async quote(text, agentId, followUp) {
      const [composer] = agentId ? client.composers({ agentId }) : client.composers({ focused: true });
      if (!composer) return false;
      await insertQuote(composer, text, followUp);
      return true;
    },
    copy: copyText,
    followUps: () => usableFollowUps(saved ?? defaultFollowUps(t)),
    text: (key) => client.i18n.t(messages, `bar.${key}`),
    refresh,
  });
}

function contributePills(client: PluginClientContext) {
  // One pill per agent, keyed by agent id, remembering the workspace it was registered in.
  const pills = new Map<string, { workspaceId: string; pill: PluginButtonRegistration }>();
  const lifetime = new AbortController();
  let stopped = false;

  const remove = (agentId: string) => {
    pills.get(agentId)?.pill.remove();
    pills.delete(agentId);
  };

  const register = (agent: AgentLike) => {
    if (stopped) return;
    if (!agent.workspaceId || agent.archivedAt) {
      remove(agent.id);
      return;
    }
    // Agent updates arrive on every status change. Re-registering would close an open sheet.
    if (pills.get(agent.id)?.workspaceId === agent.workspaceId) return;
    remove(agent.id);
    const pill = client.addComposerPill({
      id: "reply-quote",
      workspaceId: agent.workspaceId,
      agentId: agent.id,
      button: {
        title: messages.message("pill.title"),
        icon: "TextQuote",
        label: messages.message("pill.label"),
        behavior: { kind: "popover", Content: QuoteSheet },
      },
    });
    pills.set(agent.id, { workspaceId: agent.workspaceId, pill });
  };

  void client.paseo.agents
    .list({ subscribe: {}, signal: lifetime.signal })
    .then(({ subscription }) => {
      subscription.subscribe({
        snapshot: ({ entries }) => {
          const live = new Set(entries.map(({ agent }) => agent.id));
          for (const agentId of [...pills.keys()]) if (!live.has(agentId)) remove(agentId);
          for (const { agent } of entries) register(agent);
        },
        update: (message) => {
          if (message.type !== "agent_update") return;
          const update = message.payload;
          if (update.kind === "remove") remove(update.agentId);
          else register(update.agent);
        },
      });
      return undefined;
    })
    .catch((error: unknown) => {
      if (!stopped) console.error("[reply-quote] agent observation failed", error);
    });

  return () => {
    stopped = true;
    lifetime.abort();
    for (const agentId of [...pills.keys()]) remove(agentId);
  };
}
