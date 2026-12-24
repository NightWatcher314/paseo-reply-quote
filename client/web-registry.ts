import type { FollowUp, ShortcutsConfig } from "../shared/settings";

export type BarText = "quote" | "quoteTurn" | "copy" | "quoted" | "copied" | "noComposer";

/**
 * One installation of the plugin in this window. Paseo evaluates the client bundle once per
 * connected host that has the plugin enabled, and each installation's `client` reaches only the
 * agents of its own host.
 */
export interface WebQuoteMember {
  /**
   * Whether this installation's host runs `agentId`, or with `null`, the focused agent. Backed by
   * `client.composers`, which only names agents of the installation's own host.
   */
  owns(agentId: string | null): boolean;
  /** Puts the quote in the agent's composer through the plugin API; false when there is none. */
  quote(text: string, agentId: string | null, followUp: string): Promise<boolean>;
  /** The exact raw Markdown of a reply, read from the agent's timeline, or null. */
  resolveMarkdown(agentId: string | null, domText: string): Promise<string | null>;
  copy(text: string): Promise<void>;
  /** The follow-up buttons to show, as last loaded from this host's settings. */
  followUps(): readonly FollowUp[];
  shortcuts(): ShortcutsConfig;
  /** Whether this host's settings show the Quote button under completed replies. */
  turnQuoteButton(): boolean;
  /** Rereads this host's settings. */
  refresh(): void;
  /** Bar text in the app's current language. */
  text(key: BarText): string;
}

/** The installations in this window, shared by the one selection bar and turn button set. */
export interface WebQuoteRegistry {
  /** The installation whose host runs `agentId` (or the focused agent for `null`), if any. */
  owner(agentId: string | null): WebQuoteMember | null;
  /** Runs `listener` when an installation joins, leaves or changes its settings. */
  onChange(listener: () => void): () => void;
}

export interface WebQuoteMembership {
  leave(): void;
  /** Tells the shared UI that this installation's settings changed. */
  changed(): void;
}

interface SharedState {
  readonly members: WebQuoteMember[];
  readonly listeners: Set<() => void>;
  readonly registry: WebQuoteRegistry;
  teardown: (() => void) | null;
}

/** Bump when `SharedState` or `WebQuoteMember` change shape, so bundles of different versions do not share. */
export const WEB_QUOTE_REGISTRY_KEY = Symbol.for("paseo-reply-quote.web-quote.v1");

/**
 * Joins the window-wide registry. The first installation to join runs `install`, which mounts the
 * selection bar and turn buttons once for every installation; they route each quote to the
 * installation that owns the chat. The last one to leave tears them down.
 */
export function joinWebQuote(
  member: WebQuoteMember,
  install: (registry: WebQuoteRegistry) => () => void,
  scope: object = globalThis,
): WebQuoteMembership {
  const slot = scope as Record<symbol, SharedState | undefined>;
  let state = slot[WEB_QUOTE_REGISTRY_KEY];
  if (!state) {
    const members: WebQuoteMember[] = [];
    const listeners = new Set<() => void>();
    state = {
      members,
      listeners,
      teardown: null,
      registry: {
        owner: (agentId) => members.find((candidate) => candidate.owns(agentId)) ?? null,
        onChange(listener) {
          listeners.add(listener);
          return () => {
            listeners.delete(listener);
          };
        },
      },
    };
    slot[WEB_QUOTE_REGISTRY_KEY] = state;
  }
  const shared = state;
  const emit = () => {
    for (const listener of [...shared.listeners]) listener();
  };

  shared.members.push(member);
  if (!shared.teardown) shared.teardown = install(shared.registry);
  else emit();

  let joined = true;
  return {
    leave() {
      if (!joined) return;
      joined = false;
      const index = shared.members.indexOf(member);
      if (index >= 0) shared.members.splice(index, 1);
      if (shared.members.length > 0) {
        emit();
        return;
      }
      const teardown = shared.teardown;
      shared.teardown = null;
      if (slot[WEB_QUOTE_REGISTRY_KEY] === shared) delete slot[WEB_QUOTE_REGISTRY_KEY];
      teardown?.();
    },
    changed() {
      if (joined) emit();
    },
  };
}
