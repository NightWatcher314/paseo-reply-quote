import type { PluginButtonRegistration, PluginClientContext } from "@getpaseo/plugin/client";
import { copyText } from "@getpaseo/plugin/client/ui";
import { Platform } from "react-native";
import { insertQuote } from "./client/insert";
import { QuoteSheet } from "./client/quote-sheet";
import { installSelectionQuote } from "./client/web";

interface AgentLike {
  id: string;
  workspaceId?: string | null;
  archivedAt?: string | null;
}

export default function contribute(client: PluginClientContext) {
  // Web and desktop quote from a bar that pops up over selected chat text. Phones and tablets
  // cannot extend the system selection menu, so they get the composer pill instead.
  if (Platform.OS === "web") {
    return installSelectionQuote({
      async quote(text, agentId) {
        const [composer] = agentId ? client.composers({ agentId }) : client.composers({ focused: true });
        if (!composer) return false;
        await insertQuote(composer, text);
        return true;
      },
      copy: copyText,
    });
  }
  return contributePills(client);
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
        title: "引用回复",
        icon: "TextQuote",
        label: "引用",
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
