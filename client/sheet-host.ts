import type { PluginFontSizes } from "@getpaseo/plugin";
import type {
  PluginButtonContentProps,
  PluginClientContext,
  PluginComposerPillPopoverProps,
} from "@getpaseo/plugin/client";
import type { ViewStyle } from "react-native";

// Paseo default font sizes (packages/app/src/styles/theme.ts FONT_SIZE).
const DEFAULT_UI_BASE_FONT = 14;
const DEFAULT_CONTENT_FONT = 15;
const DEFAULT_CODE_FONT = 12;

export interface FontScale {
  ui(size: number): number;
  content(size: number): number;
  code(size: number): number;
}

/** Scales plugin font sizes proportionally with Paseo's `theme.fontSize` (falls back to 1× on older apps). */
export function deriveFontScale(fontSize?: Partial<PluginFontSizes>): FontScale {
  const uiRatio = fontSize?.base ? fontSize.base / DEFAULT_UI_BASE_FONT : 1;
  const contentRatio = fontSize?.content ? fontSize.content / DEFAULT_CONTENT_FONT : 1;
  const codeRatio = fontSize?.code ? fontSize.code / DEFAULT_CODE_FONT : 1;
  const round = (value: number) => Math.round(value * 2) / 2;
  return {
    ui: (size) => (uiRatio === 1 ? size : round(size * uiRatio)),
    content: (size) => (contentRatio === 1 ? size : round(size * contentRatio)),
    code: (size) => (codeRatio === 1 ? size : round(size * codeRatio)),
  };
}

/** Host-scoped cache key so agents on different Paseo hosts never collide. */
export function quoteCacheKey(hostId: string, agentId: string): string {
  return `${hostId}:${agentId}`;
}

// Paseo <= 0.19 PluginPopoverSurface caps wide popovers at 440px and adds 32px vertical padding.
export const LEGACY_DESKTOP_SHEET_HEIGHT = 404;
// Paseo >= 0.20 hands popovers a raw bounded canvas (maxWidth: 420, maxHeight: 440, no host padding).
export const RAW_DESKTOP_POPOVER_WIDTH = 400;
export const RAW_DESKTOP_POPOVER_HEIGHT = 432;

export const QUOTE_ACTIONS = {
  openSheet: "open-sheet",
  toggleOutline: "sheet.toggle-outline",
  prevTurn: "sheet.prev-turn",
  nextTurn: "sheet.next-turn",
  selectAll: "sheet.select-all",
  insert: "sheet.insert",
  copy: "sheet.copy",
} as const;

export const QUOTE_SCOPES = {
  sheet: "quote-sheet",
  browse: "quote-sheet-browse",
} as const;

export const QUOTE_DEFAULT_KEYBINDINGS = [
  { action: QUOTE_ACTIONS.openSheet, combo: "Alt+Shift+Q" },
  { action: QUOTE_ACTIONS.toggleOutline, combo: "O", when: { scope: QUOTE_SCOPES.sheet } },
  { action: QUOTE_ACTIONS.prevTurn, combo: "ArrowLeft", when: { scope: QUOTE_SCOPES.browse } },
  { action: QUOTE_ACTIONS.nextTurn, combo: "ArrowRight", when: { scope: QUOTE_SCOPES.browse } },
  { action: QUOTE_ACTIONS.selectAll, combo: "A", when: { scope: QUOTE_SCOPES.browse } },
  { action: QUOTE_ACTIONS.insert, combo: "Mod+Enter", when: { scope: QUOTE_SCOPES.sheet } },
  { action: QUOTE_ACTIONS.copy, combo: "C", when: { scope: QUOTE_SCOPES.browse } },
] as const;

export interface HostCapabilities {
  /** Paseo >= 0.20 declarative `addComposerPillItem` API. */
  readonly declarativePill: boolean;
  /** Paseo >= 0.20 raw bounded canvas popovers (no outer host ScrollView or padding). */
  readonly rawPopoverCanvas: boolean;
  /** Paseo >= 0.20 native actions and keyboard shortcuts (`addAction` + `addKeybinding`). */
  readonly nativeActions: boolean;
}

export function detectHostCapabilities(client: Partial<PluginClientContext>): HostCapabilities {
  const declarativePill = typeof client.addComposerPillItem === "function";
  const nativeActions =
    typeof client.addAction === "function" && typeof client.addKeybinding === "function";
  return {
    declarativePill,
    rawPopoverCanvas: declarativePill,
    nativeActions,
  };
}

export type QuoteSheetSurface = "popover" | "modal";

export type QuoteSheetBaseProps = PluginButtonContentProps | PluginComposerPillPopoverProps;

export function resolveQuoteSheetAgentId(
  props: QuoteSheetBaseProps,
  fallbackDomAgentId: () => string | null,
): string | null {
  if ("context" in props) {
    return props.context === "agent" ? props.agentId : fallbackDomAgentId();
  }
  return props.agentId || fallbackDomAgentId();
}

export interface SheetLayoutResolution {
  /** True when QuoteSheet owns its vertical ScrollView (desktop or Paseo >= 0.20 bounded canvas). */
  readonly useOwnScroll: boolean;
  /** True only on legacy <= 0.19 compact sheets where Paseo's outer sheet scrolls from top. */
  readonly reverseOutlineOrder: boolean;
  /** True only on legacy <= 0.19 compact sheets where the bottom footer can scroll off-screen. */
  readonly showTopQuickInsert: boolean;
  /**
   * True when the follow-up phrase list in the insert menu gets its own ScrollView. Off on compact
   * layouts: there the sheet sizes itself from the one ScrollView it holds, and a second one in the
   * footer would be measured in its place, so the list grows the footer instead.
   */
  readonly phraseListScrolls: boolean;
  /** Root container style for QuoteSheet. */
  readonly sheetStyle: ViewStyle;
}

export function resolveSheetLayout(input: {
  readonly compact: boolean;
  readonly boundedCanvas: boolean;
  readonly surface: QuoteSheetSurface;
  readonly windowHeight: number;
}): SheetLayoutResolution {
  const { compact, boundedCanvas, surface, windowHeight } = input;
  const compactMinHeight = Math.round(Math.min(360, Math.max(260, windowHeight * 0.36)));
  const useOwnScroll = !compact || boundedCanvas;

  let sheetStyle: ViewStyle;
  if (compact && boundedCanvas) {
    sheetStyle = {
      position: "relative",
      flex: 1,
      minHeight: compactMinHeight,
      width: "100%",
      maxWidth: "100%",
      paddingHorizontal: 14,
      paddingTop: 10,
      paddingBottom: 10,
    };
  } else if (!compact && boundedCanvas) {
    sheetStyle =
      surface === "modal"
        ? {
            position: "relative",
            flex: 1,
            minHeight: 0,
            width: "100%",
            paddingHorizontal: 16,
            paddingTop: 12,
            paddingBottom: 12,
          }
        : {
            position: "relative",
            width: RAW_DESKTOP_POPOVER_WIDTH,
            maxWidth: "100%",
            height: RAW_DESKTOP_POPOVER_HEIGHT,
            paddingHorizontal: 12,
            paddingTop: 10,
            paddingBottom: 10,
          };
  } else if (compact) {
    sheetStyle = {
      position: "relative",
      width: "100%",
      maxWidth: "100%",
      minHeight: compactMinHeight,
    };
  } else {
    sheetStyle = {
      position: "relative",
      width: 388,
      maxWidth: "100%",
      height: LEGACY_DESKTOP_SHEET_HEIGHT,
    };
  }

  return {
    useOwnScroll,
    reverseOutlineOrder: compact && !boundedCanvas,
    showTopQuickInsert: compact && !boundedCanvas,
    phraseListScrolls: useOwnScroll && !compact,
    sheetStyle,
  };
}

export interface SheetModalStore {
  subscribe(listener: () => void): () => void;
  getOpenAgentId(): string | null;
  open(agentId: string): void;
  toggle(agentId: string): void;
  close(agentId?: string): void;
  claimHost(agentId: string, instanceId: number): void;
  releaseHost(agentId: string, instanceId: number): void;
  isModalHost(agentId: string, instanceId: number): boolean;
}

export function createSheetModalStore(): SheetModalStore {
  let openAgentId: string | null = null;
  const hostsByAgent = new Map<string, number[]>();
  const listeners = new Set<() => void>();

  const emit = () => {
    for (const listener of [...listeners]) listener();
  };

  return {
    subscribe(listener) {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
    getOpenAgentId() {
      return openAgentId;
    },
    open(agentId) {
      if (!agentId || openAgentId === agentId) return;
      openAgentId = agentId;
      emit();
    },
    toggle(agentId) {
      if (!agentId) return;
      openAgentId = openAgentId === agentId ? null : agentId;
      emit();
    },
    close(agentId) {
      if (openAgentId === null) return;
      if (agentId && openAgentId !== agentId) return;
      openAgentId = null;
      emit();
    },
    claimHost(agentId, instanceId) {
      const list = hostsByAgent.get(agentId) ?? [];
      if (!list.includes(instanceId)) {
        list.push(instanceId);
        hostsByAgent.set(agentId, list);
        emit();
      }
    },
    releaseHost(agentId, instanceId) {
      const list = hostsByAgent.get(agentId);
      if (!list) return;
      const next = list.filter((id) => id !== instanceId);
      if (next.length === 0) {
        hostsByAgent.delete(agentId);
        if (openAgentId === agentId) openAgentId = null;
      } else {
        hostsByAgent.set(agentId, next);
      }
      emit();
    },
    isModalHost(agentId, instanceId) {
      const list = hostsByAgent.get(agentId);
      return openAgentId === agentId && list !== undefined && list[0] === instanceId;
    },
  };
}
