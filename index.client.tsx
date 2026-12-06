import { settingsRpc } from "@getpaseo/plugin";
import type { PluginButtonRegistration, PluginClientContext, PluginSurfaceProps } from "@getpaseo/plugin/client";
import { copyText } from "@getpaseo/plugin/client/ui";
import { Platform } from "react-native";
import { defaultFollowUps, messages } from "./client/i18n";
import { insertQuote } from "./client/insert";
import { QuoteSheet } from "./client/quote-sheet";
import { FollowUpSettings, type AppliedSettings } from "./client/settings-screen";
import { installSelectionQuote } from "./client/web";
import {
  DEFAULT_SHORTCUTS,
  quoteSettings,
  resolveDesktopEntry,
  resolveShortcuts,
  usableFollowUps,
  type DesktopEntry,
  type FollowUp,
  type ShortcutsConfig,
} from "./shared/settings";

interface AgentLike {
  id: string;
  workspaceId?: string | null;
  archivedAt?: string | null;
}

export default function contribute(client: PluginClientContext) {
  let stopped = false;
  let currentDesktopEntry: DesktopEntry = "none";
  let removeDesktopEntry: (() => void) | null = null;
  let applyWebSettings: ((applied: AppliedSettings) => void) | null = null;

  const setDesktopEntry = (entry: DesktopEntry) => {
    if (stopped || entry === currentDesktopEntry) return;
    removeDesktopEntry?.();
    removeDesktopEntry = null;
    currentDesktopEntry = entry;
    if (entry === "pill") {
      removeDesktopEntry = contributePills(client);
    } else if (entry === "header") {
      removeDesktopEntry = contributeHeaderButtons(client);
    }
  };

  const SettingsScreen = (props: PluginSurfaceProps) => (
    <FollowUpSettings
      {...props}
      onSettingsApplied={
        Platform.OS === "web"
          ? (applied) => {
              setDesktopEntry(applied.desktopEntry);
              applyWebSettings?.(applied);
            }
          : undefined
      }
    />
  );
  const removeSettings = client.addSettingsScreen({
    id: "follow-ups",
    title: messages.message("settings.title"),
    icon: "TextQuote",
    Component: SettingsScreen,
  });
  // Web and desktop quote from a bar that pops up over selected chat text, and can optionally
  // enable a header button or composer pill from settings. Phones and tablets always use the pill.
  const removeQuoting =
    Platform.OS === "web"
      ? contributeSelectionBar(client, setDesktopEntry, (fn) => {
          applyWebSettings = fn;
        })
      : contributePills(client);
  return () => {
    stopped = true;
    applyWebSettings = null;
    removeDesktopEntry?.();
    removeDesktopEntry = null;
    removeQuoting();
    removeSettings();
  };
}

function contributeSelectionBar(
  client: PluginClientContext,
  setDesktopEntry: (entry: DesktopEntry) => void,
  registerApply: (fn: (applied: AppliedSettings) => void) => void,
) {
  // The bar is plain DOM outside React, so it keeps the last settings read and rereads them each
  // time it opens; an edit shows up immediately after saving or from the next selection on.
  const t: Parameters<typeof defaultFollowUps>[0] = (key) => client.i18n.t(messages, key);
  let savedFollowUps: readonly FollowUp[] | null = null;
  let savedShortcuts: ShortcutsConfig = DEFAULT_SHORTCUTS;
  let reading = false;

  registerApply((applied) => {
    savedFollowUps = applied.followUps;
    savedShortcuts = applied.shortcuts;
  });

  const refresh = () => {
    if (reading) return;
    reading = true;
    client
      .rpc(settingsRpc(quoteSettings.id).read, {})
      .then((result) => {
        if (result.status !== "ready") return;
        const parsed = quoteSettings.schema.safeParse(result.values);
        if (!parsed.success) return;
        savedFollowUps = parsed.data.followUps ?? null;
        savedShortcuts = resolveShortcuts(parsed.data.shortcuts);
        setDesktopEntry(resolveDesktopEntry(parsed.data));
      })
      .catch(() => {
        // Keep the settings already loaded.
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
    followUps: () => usableFollowUps(savedFollowUps ?? defaultFollowUps(t)),
    shortcuts: () => savedShortcuts,
    text: (key) => client.i18n.t(messages, `bar.${key}`),
    refresh,
  });
}

function contributeHeaderButtons(client: PluginClientContext) {
  // One icon-only header button per workspace that has at least one live agent.
  const buttons = new Map<string, PluginButtonRegistration>();
  const agentWorkspaces = new Map<string, string>();
  const lifetime = new AbortController();
  let stopped = false;

  const syncWorkspaces = () => {
    if (stopped) return;
    const needed = new Set(agentWorkspaces.values());
    for (const [workspaceId, reg] of [...buttons.entries()]) {
      if (!needed.has(workspaceId)) {
        reg.remove();
        buttons.delete(workspaceId);
      }
    }
    for (const workspaceId of needed) {
      if (buttons.has(workspaceId)) continue;
      const reg = client.addHeaderButton({
        id: "reply-quote",
        workspaceId,
        button: {
          title: messages.message("pill.title"),
          icon: "TextQuote",
          behavior: { kind: "popover", Content: QuoteSheet },
        },
      });
      buttons.set(workspaceId, reg);
    }
  };

  const upsertAgent = (agent: AgentLike) => {
    if (!agent.workspaceId || agent.archivedAt) {
      agentWorkspaces.delete(agent.id);
    } else {
      agentWorkspaces.set(agent.id, agent.workspaceId);
    }
    syncWorkspaces();
  };

  void client.paseo.agents
    .list({ includeBackground: true, subscribe: {}, signal: lifetime.signal })
    .then(({ subscription }) => {
      subscription.subscribe({
        snapshot: ({ entries }) => {
          agentWorkspaces.clear();
          for (const { agent } of entries) {
            if (agent.workspaceId && !agent.archivedAt) agentWorkspaces.set(agent.id, agent.workspaceId);
          }
          syncWorkspaces();
        },
        update: (message) => {
          if (message.type !== "agent_update") return;
          const update = message.payload;
          if (update.kind === "remove") {
            agentWorkspaces.delete(update.agentId);
            syncWorkspaces();
          } else {
            upsertAgent(update.agent);
          }
        },
      });
      return undefined;
    })
    .catch((error: unknown) => {
      if (!stopped) console.error("[reply-quote] header button agent observation failed", error);
    });

  return () => {
    stopped = true;
    lifetime.abort();
    for (const reg of buttons.values()) reg.remove();
    buttons.clear();
    agentWorkspaces.clear();
  };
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
    .list({ includeBackground: true, subscribe: {}, signal: lifetime.signal })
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
