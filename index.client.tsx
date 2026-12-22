import { settingsRpc } from "@getpaseo/plugin";
import {
  useTranslation,
  type PluginButtonContentProps,
  type PluginButtonRegistration,
  type PluginClientContext,
  type PluginComposerPillItemProps,
  type PluginComposerPillPopoverProps,
  type PluginSurfaceProps,
} from "@getpaseo/plugin/client";
import { ComposerPill, copyText, Icon, Modal } from "@getpaseo/plugin/client/ui";
import { useEffect, useRef, useSyncExternalStore } from "react";
import { Platform } from "react-native";
import { defaultFollowUps, messages } from "./client/i18n";
import { insertQuote } from "./client/insert";
import { QuoteSheet } from "./client/quote-sheet";
import { matchAssistantMarkdown } from "./client/replies";
import { FollowUpSettings, type AppliedSettings } from "./client/settings-screen";
import {
  createSheetModalStore,
  detectHostCapabilities,
  QUOTE_ACTIONS,
  QUOTE_DEFAULT_KEYBINDINGS,
  type HostCapabilities,
  type SheetModalStore,
} from "./client/sheet-host";
import { installSelectionQuote, installTurnQuoteButtons } from "./client/web";
import {
  DEFAULT_SHORTCUTS,
  quoteSettings,
  resolveDesktopEntry,
  resolveShortcuts,
  resolveTurnQuoteButton,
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

interface DesktopEntryStore {
  subscribe(listener: () => void): () => void;
  get(): DesktopEntry;
  set(next: DesktopEntry): void;
}

function createDesktopEntryStore(initial: DesktopEntry): DesktopEntryStore {
  let value = initial;
  const listeners = new Set<() => void>();
  return {
    subscribe(listener) {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
    get() {
      return value;
    },
    set(next) {
      if (next === value) return;
      value = next;
      for (const listener of [...listeners]) listener();
    },
  };
}

let nextPillHostInstanceId = 1;

export default function contribute(client: PluginClientContext) {
  const caps = detectHostCapabilities(client);
  const useDeclarativePill = caps.declarativePill && Boolean(ComposerPill);
  const modalStore = createSheetModalStore();
  const desktopEntryStore = createDesktopEntryStore("none");

  let stopped = false;
  let currentDesktopEntry: DesktopEntry = "none";
  let currentTurnQuoteButton: boolean | null = null;
  let removeHeaderButtons: (() => void) | null = null;
  let removeLegacyDesktopPills: (() => void) | null = null;
  let removeTurnQuoteButtons: (() => void) | null = null;
  let applyWebSettings: ((applied: AppliedSettings) => void) | null = null;

  const quoteComposer = async (text: string, agentId: string | null, followUp: string) => {
    const [composer] = agentId ? client.composers({ agentId }) : client.composers({ focused: true });
    if (!composer) return false;
    await insertQuote(composer, text, followUp);
    return true;
  };

  const resolveReplyMarkdown = async (agentId: string | null, domText: string): Promise<string | null> => {
    if (!agentId) return null;
    try {
      const page = await client.paseo.agents.ref(agentId).timeline.refetch({
        direction: "tail",
        limit: 40,
        projection: "projected",
        wholeTurns: true,
      });
      if (page.error || !page.entries.length) return null;
      return matchAssistantMarkdown(page.entries, domText);
    } catch {
      return null;
    }
  };

  const setTurnQuoteButton = (enabled: boolean) => {
    if (stopped || Platform.OS !== "web" || enabled === currentTurnQuoteButton) return;
    currentTurnQuoteButton = enabled;
    removeTurnQuoteButtons?.();
    removeTurnQuoteButtons = null;
    if (enabled) {
      removeTurnQuoteButtons = installTurnQuoteButtons({
        resolveMarkdown: resolveReplyMarkdown,
        quote: quoteComposer,
        copy: copyText,
        text: (key) => client.i18n.t(messages, `bar.${key}`),
      });
    }
  };

  const setDesktopEntry = (entry: DesktopEntry) => {
    if (stopped || entry === currentDesktopEntry) return;
    currentDesktopEntry = entry;
    desktopEntryStore.set(entry);

    removeHeaderButtons?.();
    removeHeaderButtons = null;
    removeLegacyDesktopPills?.();
    removeLegacyDesktopPills = null;

    if (entry === "header") {
      removeHeaderButtons = contributeHeaderButtons(client, caps);
    } else if (entry === "pill" && !useDeclarativePill) {
      removeLegacyDesktopPills = contributeLegacyPills(client, caps);
    }
  };

  const SettingsScreen = (props: PluginSurfaceProps) => (
    <FollowUpSettings
      {...props}
      onSettingsApplied={
        Platform.OS === "web"
          ? (applied) => {
              setDesktopEntry(applied.desktopEntry);
              setTurnQuoteButton(applied.turnQuoteButton);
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

  const removeNativeActions = caps.nativeActions ? contributeNativeActions(client, modalStore) : () => {};

  const removeDeclarativePill = useDeclarativePill
    ? contributeDeclarativePill(client, caps, desktopEntryStore, modalStore)
    : () => {};

  // Web and desktop quote from a bar that pops up over selected chat text, plus a Quote button
  // under each completed reply (toggleable in settings), and optional header/pill sheet entries.
  if (Platform.OS === "web") setTurnQuoteButton(true);
  const removeQuoting =
    Platform.OS === "web"
      ? contributeSelectionBar(client, quoteComposer, setDesktopEntry, setTurnQuoteButton, (fn) => {
          applyWebSettings = fn;
        })
      : useDeclarativePill
        ? () => {}
        : contributeLegacyPills(client, caps);

  return () => {
    stopped = true;
    applyWebSettings = null;
    removeTurnQuoteButtons?.();
    removeTurnQuoteButtons = null;
    removeHeaderButtons?.();
    removeHeaderButtons = null;
    removeLegacyDesktopPills?.();
    removeLegacyDesktopPills = null;
    removeQuoting();
    removeDeclarativePill();
    removeNativeActions();
    removeSettings();
  };
}

function contributeNativeActions(client: PluginClientContext, modalStore: SheetModalStore): () => void {
  const cleanups: Array<() => void> = [];

  cleanups.push(
    client.addAction({
      id: QUOTE_ACTIONS.openSheet,
      title: messages.message("actions.openSheet"),
      icon: "TextQuote",
      context: "agent",
      run({ agent }) {
        modalStore.toggle(agent.id);
      },
    }),
    client.addAction({
      id: QUOTE_ACTIONS.toggleOutline,
      title: messages.message("actions.toggleOutline"),
      context: "global",
    }),
    client.addAction({
      id: QUOTE_ACTIONS.prevTurn,
      title: messages.message("actions.prevTurn"),
      context: "global",
    }),
    client.addAction({
      id: QUOTE_ACTIONS.nextTurn,
      title: messages.message("actions.nextTurn"),
      context: "global",
    }),
    client.addAction({
      id: QUOTE_ACTIONS.selectAll,
      title: messages.message("actions.selectAll"),
      context: "global",
    }),
    client.addAction({
      id: QUOTE_ACTIONS.insert,
      title: messages.message("actions.insert"),
      context: "global",
    }),
    client.addAction({
      id: QUOTE_ACTIONS.copy,
      title: messages.message("actions.copy"),
      context: "global",
    }),
  );

  for (const binding of QUOTE_DEFAULT_KEYBINDINGS) {
    cleanups.push(
      client.addKeybinding({
        action: binding.action,
        combo: binding.combo,
        ...("when" in binding ? { when: binding.when } : {}),
      }),
    );
  }

  cleanups.push(
    client.addCommandCenterItem({
      id: "open-quote-sheet",
      action: QUOTE_ACTIONS.openSheet,
      keywords: ["quote", "reply", "cite", "引用", "回复"],
    }),
  );

  return () => {
    for (const cleanup of cleanups.reverse()) cleanup();
  };
}

function contributeDeclarativePill(
  client: PluginClientContext,
  caps: HostCapabilities,
  desktopEntryStore: DesktopEntryStore,
  modalStore: SheetModalStore,
): () => void {
  const PopoverContent = (props: PluginComposerPillPopoverProps) => (
    <QuoteSheet
      {...props}
      boundedCanvas={caps.rawPopoverCanvas}
      nativeShortcuts={caps.nativeActions}
      surface="popover"
    />
  );

  function ReplyQuotePillItem(props: PluginComposerPillItemProps) {
    const { workspaceId, agentId, theme, host, layout, openPopover, openScreen } = props;
    const { t } = useTranslation(messages);
    const desktopEntry = useSyncExternalStore(
      desktopEntryStore.subscribe,
      desktopEntryStore.get,
      desktopEntryStore.get,
    );
    const instanceIdRef = useRef<number>(0);
    if (instanceIdRef.current === 0) {
      instanceIdRef.current = nextPillHostInstanceId++;
    }
    const instanceId = instanceIdRef.current;

    useEffect(() => {
      if (!agentId) return;
      modalStore.claimHost(agentId, instanceId);
      return () => {
        modalStore.releaseHost(agentId, instanceId);
      };
    }, [agentId, instanceId]);

    const modalOpen = useSyncExternalStore(
      modalStore.subscribe,
      () => Boolean(agentId && modalStore.isModalHost(agentId, instanceId)),
      () => false,
    );

    if (!workspaceId || !agentId) return null;

    const showPill = Platform.OS !== "web" || desktopEntry === "pill";
    if (!showPill && !modalOpen) return null;

    const pill = showPill ? (
      <ComposerPill
        icon="TextQuote"
        label={t("pill.label")}
        title={t("pill.title")}
        onPress={() => openPopover(PopoverContent)}
      />
    ) : null;

    const modal =
      modalOpen && Modal ? (
        <Modal
          title={t("pill.title")}
          icon={<Icon name="TextQuote" size={16} color={theme.colors.accent} />}
          open
          onOpenChange={(nextOpen) => {
            if (!nextOpen) modalStore.close(agentId);
          }}
        >
          <Modal.Content scrollable={false} contentContainerStyle={{ padding: 0, gap: 0 }}>
            <QuoteSheet
              theme={theme}
              host={host}
              layout={layout}
              workspaceId={workspaceId}
              agentId={agentId}
              openScreen={openScreen}
              close={() => modalStore.close(agentId)}
              boundedCanvas
              nativeShortcuts={caps.nativeActions}
              surface="modal"
            />
          </Modal.Content>
        </Modal>
      ) : null;

    return (
      <>
        {pill}
        {modal}
      </>
    );
  }

  return client.addComposerPillItem({
    id: "reply-quote",
    title: messages.message("pill.title"),
    Component: ReplyQuotePillItem,
  });
}

function contributeSelectionBar(
  client: PluginClientContext,
  quote: (text: string, agentId: string | null, followUp: string) => Promise<boolean>,
  setDesktopEntry: (entry: DesktopEntry) => void,
  setTurnQuoteButton: (enabled: boolean) => void,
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
        setTurnQuoteButton(resolveTurnQuoteButton(parsed.data));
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
    quote,
    copy: copyText,
    followUps: () => usableFollowUps(savedFollowUps ?? defaultFollowUps(t)),
    shortcuts: () => savedShortcuts,
    text: (key) => client.i18n.t(messages, `bar.${key}`),
    refresh,
  });
}

function contributeHeaderButtons(client: PluginClientContext, caps: HostCapabilities) {
  const buttons = new Map<string, PluginButtonRegistration>();
  const agentWorkspaces = new Map<string, string>();
  const lifetime = new AbortController();
  let stopped = false;

  const HeaderPopover = (props: PluginButtonContentProps) => (
    <QuoteSheet
      {...props}
      boundedCanvas={caps.rawPopoverCanvas}
      nativeShortcuts={caps.nativeActions}
      surface="popover"
    />
  );

  const ensureWorkspace = (workspaceId: string) => {
    if (stopped || buttons.has(workspaceId)) return;
    buttons.set(
      workspaceId,
      client.addHeaderButton({
        id: "reply-quote",
        workspaceId,
        button: {
          title: messages.message("pill.title"),
          icon: "TextQuote",
          behavior: { kind: "popover", Content: HeaderPopover },
        },
      }),
    );
  };

  const pruneWorkspaces = () => {
    const active = new Set(agentWorkspaces.values());
    for (const [workspaceId, reg] of [...buttons.entries()]) {
      if (!active.has(workspaceId)) {
        reg.remove();
        buttons.delete(workspaceId);
      }
    }
  };

  const track = (agent: AgentLike) => {
    if (stopped) return;
    if (!agent.workspaceId || agent.archivedAt) {
      if (agentWorkspaces.delete(agent.id)) pruneWorkspaces();
      return;
    }
    const prev = agentWorkspaces.get(agent.id);
    if (prev === agent.workspaceId) return;
    agentWorkspaces.set(agent.id, agent.workspaceId);
    ensureWorkspace(agent.workspaceId);
    if (prev) pruneWorkspaces();
  };

  void client.paseo.agents
    .list({ includeBackground: true, subscribe: {}, signal: lifetime.signal })
    .then(({ subscription }) => {
      subscription.subscribe({
        snapshot: ({ entries }) => {
          agentWorkspaces.clear();
          for (const { agent } of entries) {
            if (agent.workspaceId && !agent.archivedAt) {
              agentWorkspaces.set(agent.id, agent.workspaceId);
              ensureWorkspace(agent.workspaceId);
            }
          }
          pruneWorkspaces();
        },
        update: (message) => {
          if (message.type !== "agent_update") return;
          const update = message.payload;
          if (update.kind === "remove") {
            if (agentWorkspaces.delete(update.agentId)) pruneWorkspaces();
          } else {
            track(update.agent);
          }
        },
      });
      return undefined;
    })
    .catch((error: unknown) => {
      if (!stopped) console.error("[reply-quote] header button observation failed", error);
    });

  return () => {
    stopped = true;
    lifetime.abort();
    for (const reg of buttons.values()) reg.remove();
    buttons.clear();
    agentWorkspaces.clear();
  };
}

function contributeLegacyPills(client: PluginClientContext, caps: HostCapabilities) {
  // Fallback for Paseo <= 0.19 hosts without declarative `addComposerPillItem`.
  const pills = new Map<string, { workspaceId: string; pill: PluginButtonRegistration }>();
  const lifetime = new AbortController();
  let stopped = false;

  const LegacyPopover = (props: PluginButtonContentProps) => (
    <QuoteSheet
      {...props}
      boundedCanvas={caps.rawPopoverCanvas}
      nativeShortcuts={caps.nativeActions}
      surface="popover"
    />
  );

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
        behavior: { kind: "popover", Content: LegacyPopover },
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
