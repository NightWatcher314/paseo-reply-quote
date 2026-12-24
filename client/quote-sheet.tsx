import {
  useActionHandler,
  useActionScope,
  useComposers,
  usePaseo,
  useSettings,
  useTranslation,
} from "@getpaseo/plugin/client";
import {
  copyText,
  Icon,
  Loading,
  ScrollView as HostScrollView,
  Shortcut,
  TextInput,
  useToast,
} from "@getpaseo/plugin/client/ui";
import { Fragment, memo, useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import {
  Platform,
  Pressable,
  ScrollView as RNScrollView,
  Text,
  useWindowDimensions,
  View,
  type ScrollView as NativeScrollView,
} from "react-native";
import { quoteSettings, usableFollowUps } from "../shared/settings";
import {
  blockBody,
  displayText,
  joinBlocks,
  parseInline,
  splitCodeLines,
  splitSentences,
  toBlockquote,
  type QuoteBlock,
} from "./blocks";
import { defaultFollowUps, messages } from "./i18n";
import { insertQuote } from "./insert";
import {
  buildOutlineEntry,
  collectReplies,
  mergeNewer,
  mergeOlder,
  repliesOverlap,
  type Reply,
  type ReplyMessage,
} from "./replies";
import {
  deriveFontScale,
  QUOTE_ACTIONS,
  QUOTE_SCOPES,
  quoteCacheKey,
  resolveQuoteSheetAgentId,
  resolveSheetLayout,
  type FontScale,
  type QuoteSheetBaseProps,
  type QuoteSheetSurface,
} from "./sheet-host";
import { activeAgentIdFromDom } from "./web";

// Initial open only fetches the latest full turn (wholeTurns: true extends limit: 1 to the full
// turn), keeping mobile payload tiny. Navigating to older turns fetches larger pages on demand.
const INITIAL_PAGE_LIMIT = 1;
const OLDER_PAGE_LIMIT = 60;
const MAX_EMPTY_OLDER_PAGES = 4;
const MAX_CACHED_AGENTS = 16;
const PREVIEW_LINES = 8;
const INDENT_STEP = 18;
const MAX_INDENT_DEPTH = 3;

const SheetScrollView = HostScrollView ?? RNScrollView;
const NativeShortcut = Shortcut;

type Theme = QuoteSheetBaseProps["theme"];
type TimelinePage = Awaited<ReturnType<ReturnType<ReturnType<typeof usePaseo>["agents"]["ref"]>["timeline"]["refetch"]>>;
type Cursor = NonNullable<TimelinePage["startCursor"]>;
type Granularity = "paragraph" | "sentence";

interface LoadState {
  replies: Reply[];
  olderCursor: Cursor | null;
  hasOlder: boolean;
}

/** One pickable piece: a paragraph-level block, or one sentence of it. */
interface Unit {
  readonly key: string;
  /** The key of the paragraph-level block the unit belongs to. */
  readonly paragraph: string;
  readonly block: QuoteBlock;
}

/** One structural Markdown block; sentences and code lines are parsed lazily on demand. */
interface BlockEntry {
  readonly key: string;
  readonly block: QuoteBlock;
  readonly canPickLines: boolean;
}

const MIN_CODE_LINES_FOR_PICKER = 4;
const EMPTY_SET: ReadonlySet<string> = new Set();
const EMPTY_BLOCKS: readonly QuoteBlock[] = [];

// Module-level SWR cache so re-opening the quote sheet on mobile renders immediately while
// refreshing the latest turn in the background. Keyed by host + agent so multi-host IDs stay isolated.
const quoteCache = new Map<string, LoadState>();

function getCachedState(cacheKey: string): LoadState | null {
  const cached = quoteCache.get(cacheKey);
  if (!cached) return null;
  quoteCache.delete(cacheKey);
  quoteCache.set(cacheKey, cached);
  return cached;
}

function setCachedState(cacheKey: string, next: LoadState): void {
  quoteCache.delete(cacheKey);
  quoteCache.set(cacheKey, next);
  if (quoteCache.size > MAX_CACHED_AGENTS) {
    const oldest = quoteCache.keys().next().value;
    if (oldest !== undefined) quoteCache.delete(oldest);
  }
}

const entriesCache = new WeakMap<ReplyMessage, readonly BlockEntry[]>();
const sentencesCache = new WeakMap<QuoteBlock, readonly Unit[]>();
const codeLinesCache = new WeakMap<QuoteBlock, readonly Unit[]>();

function hasAtLeastLines(body: string, min: number): boolean {
  let count = 1;
  for (let i = 0; i < body.length; i++) {
    if (body.charCodeAt(i) === 10 && ++count >= min) return true;
  }
  return false;
}

function getEntries(message: ReplyMessage): readonly BlockEntry[] {
  let cached = entriesCache.get(message);
  if (!cached) {
    cached = message.blocks.map((block, index) => ({
      key: `${message.key}:${index}`,
      block,
      canPickLines: block.kind === "code" && hasAtLeastLines(block.body ?? "", MIN_CODE_LINES_FOR_PICKER),
    }));
    entriesCache.set(message, cached);
  }
  return cached;
}

function getSentences(entry: BlockEntry): readonly Unit[] {
  let cached = sentencesCache.get(entry.block);
  if (!cached) {
    const parts = splitSentences(entry.block, entry.key);
    cached =
      parts.length === 1
        ? [{ key: entry.key, paragraph: entry.key, block: entry.block }]
        : parts.map((part, at) => ({ key: `${entry.key}.${at}`, paragraph: entry.key, block: part }));
    sentencesCache.set(entry.block, cached);
  }
  return cached;
}

function getCodeLines(entry: BlockEntry): readonly Unit[] {
  if (!entry.canPickLines) return [];
  let cached = codeLinesCache.get(entry.block);
  if (!cached) {
    const raw = splitCodeLines(entry.block, entry.key);
    cached = raw.map((lineBlock, lineNo) => ({
      key: `${entry.key}#L${lineNo}`,
      paragraph: entry.key,
      block: lineBlock,
    }));
    codeLinesCache.set(entry.block, cached);
  }
  return cached;
}

function allMessagesOf(reply: Reply): ReplyMessage[] {
  const list: ReplyMessage[] = [...reply.prompts, ...reply.steps];
  if (reply.final) list.push(reply.final);
  return list;
}

function messageHasSelection(messageKey: string, selected: ReadonlySet<string>): boolean {
  const prefix = `${messageKey}:`;
  for (const key of selected) {
    if (key.startsWith(prefix)) return true;
  }
  return false;
}

interface SheetPalette {
  readonly accentSoft: string;
  readonly accentHighlight: string;
  readonly accentBorder: string;
  readonly accentBadgeBg: string;
  readonly pressBg: string;
  readonly guideColor: string;
  readonly cardBg: string;
  readonly cardBorder: string;
}

export type QuoteSheetProps = QuoteSheetBaseProps & {
  readonly boundedCanvas?: boolean;
  readonly nativeShortcuts?: boolean;
  readonly surface?: QuoteSheetSurface;
};

function QuoteSheetActionBindings({
  browseActive,
  canToggleOutline,
  canGoOlder,
  canGoNewer,
  canSelectAll,
  canInsert,
  onToggleOutline,
  onPrevTurn,
  onNextTurn,
  onSelectAll,
  onInsert,
  onCopy,
}: {
  browseActive: boolean;
  canToggleOutline: boolean;
  canGoOlder: boolean;
  canGoNewer: boolean;
  canSelectAll: boolean;
  canInsert: boolean;
  onToggleOutline(): void;
  onPrevTurn(): void;
  onNextTurn(): void;
  onSelectAll(): void;
  onInsert(): void;
  onCopy(): void;
}) {
  const sheetScope = useActionScope(QUOTE_SCOPES.sheet, { active: true });
  const browseScope = useActionScope(QUOTE_SCOPES.browse, { active: browseActive });
  useActionHandler(QUOTE_ACTIONS.toggleOutline, onToggleOutline, {
    scope: sheetScope,
    enabled: canToggleOutline,
  });
  useActionHandler(QUOTE_ACTIONS.prevTurn, onPrevTurn, {
    scope: browseScope,
    enabled: canGoOlder,
  });
  useActionHandler(QUOTE_ACTIONS.nextTurn, onNextTurn, {
    scope: browseScope,
    enabled: canGoNewer,
  });
  useActionHandler(QUOTE_ACTIONS.selectAll, onSelectAll, {
    scope: browseScope,
    enabled: canSelectAll,
  });
  useActionHandler(QUOTE_ACTIONS.insert, onInsert, {
    scope: sheetScope,
    enabled: canInsert,
  });
  useActionHandler(QUOTE_ACTIONS.copy, onCopy, {
    scope: browseScope,
    enabled: canInsert,
  });
  return null;
}

export function QuoteSheet(props: QuoteSheetProps) {
  const { t } = useTranslation(messages);
  const agentId = resolveQuoteSheetAgentId(props, activeAgentIdFromDom);
  if (!agentId) {
    const fs = deriveFontScale(props.theme.fontSize);
    return (
      <View style={{ width: props.layout.compact ? "100%" : 320, paddingVertical: 18, paddingHorizontal: 14, alignItems: "center" }}>
        <Text style={{ color: props.theme.colors.foregroundMuted, fontSize: fs.ui(13) }}>{t("sheet.noActiveAgent")}</Text>
      </View>
    );
  }
  return <QuoteSheetBody key={quoteCacheKey(props.host.id, agentId)} {...props} agentId={agentId} />;
}

function QuoteSheetBody({
  theme,
  host,
  layout,
  agentId,
  close,
  boundedCanvas = false,
  nativeShortcuts = false,
  surface = "popover",
}: QuoteSheetProps & { agentId: string }) {
  const cacheKey = quoteCacheKey(host.id, agentId);
  const paseo = usePaseo();
  const [composer] = useComposers({ agentId });
  const toast = useToast();
  const { t } = useTranslation(messages);
  const settings = useSettings(quoteSettings);
  const followUps = usableFollowUps(
    (settings.status === "ready" ? settings.values.followUps : undefined) ?? defaultFollowUps(t),
  );
  const [state, setState] = useState<LoadState | null>(() => getCachedState(cacheKey));
  const [error, setError] = useState<string | null>(null);
  const [loadingOlder, setLoadingOlder] = useState(false);
  // 0 is the newest reply; larger numbers go back in time.
  const [page, setPage] = useState(0);
  const [granularity, setGranularity] = useState<Granularity>("paragraph");
  const [selected, setSelected] = useState<ReadonlySet<string>>(new Set());
  const [expanded, setExpanded] = useState<ReadonlySet<string>>(new Set());
  const [codeLineMode, setCodeLineMode] = useState<ReadonlySet<string>>(new Set());
  const [filterOpen, setFilterOpen] = useState(false);
  const [filterQuery, setFilterQuery] = useState("");
  const [outlineOpen, setOutlineOpen] = useState(false);
  const [outlineQuery, setOutlineQuery] = useState("");
  const [outlineFocusIdx, setOutlineFocusIdx] = useState(0);
  const [focusedKey, setFocusedKey] = useState<string | null>(null);
  const [draft, setDraft] = useState<string | null>(null);
  const [phraseMenuAnchor, setPhraseMenuAnchor] = useState<"top" | "bottom" | null>(null);
  const alive = useRef(true);
  useEffect(() => () => void (alive.current = false), []);
  const clampedPage = state?.replies.length ? Math.min(page, state.replies.length - 1) : 0;

  const fetchPage = useCallback(
    async (cursor: Cursor | null) => {
      const timeline = paseo.agents.ref(agentId).timeline;
      const first = await timeline.refetch({
        direction: cursor ? "before" : "tail",
        ...(cursor ? { cursor } : {}),
        limit: cursor ? OLDER_PAGE_LIMIT : INITIAL_PAGE_LIMIT,
        projection: "projected",
        wholeTurns: true,
      });
      if (first.error) throw new Error(first.error);
      const replies = collectReplies(first.entries);
      // If the newest turn has no assistant reply yet (e.g. still thinking), fetch one older page
      // so the user sees the previous reply right away instead of an empty sheet.
      if (!cursor && replies.length === 0 && first.hasOlder && first.startCursor) {
        const prev = await timeline.refetch({
          direction: "before",
          cursor: first.startCursor,
          limit: OLDER_PAGE_LIMIT,
          projection: "projected",
          wholeTurns: true,
        });
        if (prev.error) throw new Error(prev.error);
        return {
          replies: collectReplies(prev.entries),
          olderCursor: prev.startCursor,
          hasOlder: prev.hasOlder,
        };
      }
      return {
        replies,
        olderCursor: first.startCursor,
        hasOlder: first.hasOlder,
      };
    },
    [paseo, agentId],
  );

  useEffect(() => {
    const cached = getCachedState(cacheKey);
    setState(cached);
    setError(null);
    fetchPage(null)
      .then((fresh) => {
        if (!alive.current) return;
        setState((current) => {
          const overlaps =
            current !== null && current.replies.length > 0 && repliesOverlap(current.replies, fresh.replies);
          const merged: LoadState = overlaps
            ? {
                replies: mergeNewer(current.replies, fresh.replies),
                olderCursor: current.olderCursor ?? fresh.olderCursor,
                hasOlder: current.replies.length > fresh.replies.length ? current.hasOlder : fresh.hasOlder,
              }
            : fresh;
          setCachedState(cacheKey, merged);
          return merged;
        });
      })
      .catch((cause: unknown) => {
        if (!alive.current) return;
        // Keep cached replies visible if a background refresh fails.
        setState((current) => {
          if (!current) setError(errorText(cause));
          return current;
        });
      });
  }, [cacheKey, fetchPage]);

  const loadOlderBatch = useCallback(
    async (advancePage: boolean) => {
      if (!state || loadingOlder || !state.hasOlder || !state.olderCursor) return;
      setLoadingOlder(true);
      try {
        let replies = state.replies;
        let nextCursor: Cursor | null = state.olderCursor;
        let hasOlder: boolean = state.hasOlder;
        for (
          let attempt = 0;
          attempt < MAX_EMPTY_OLDER_PAGES && replies.length === state.replies.length && hasOlder && nextCursor;
          attempt++
        ) {
          const older = await fetchPage(nextCursor);
          if (!alive.current) return;
          replies = mergeOlder(older.replies, replies);
          nextCursor = older.olderCursor;
          hasOlder = older.hasOlder;
        }
        const next: LoadState = { replies, olderCursor: nextCursor, hasOlder };
        setCachedState(cacheKey, next);
        setState(next);
        if (advancePage && replies.length > state.replies.length) setPage(clampedPage + 1);
      } catch (cause) {
        toast.show(t("sheet.loadOlderFailed", { error: errorText(cause) }), { variant: "error" });
      } finally {
        if (alive.current) setLoadingOlder(false);
      }
    },
    [cacheKey, state, clampedPage, loadingOlder, fetchPage, toast, t],
  );

  const goOlder = useCallback(async () => {
    if (!state || loadingOlder) return;
    if (clampedPage + 1 < state.replies.length) {
      setPage(clampedPage + 1);
      return;
    }
    await loadOlderBatch(true);
  }, [state, loadingOlder, clampedPage, loadOlderBatch]);

  const toggleOutline = useCallback(() => {
    setOutlineOpen((open) => {
      if (open) {
        setOutlineQuery("");
      } else {
        outlineScrolled.current = false;
        const total = state?.replies.length ?? 1;
        setOutlineFocusIdx(layout.compact ? clampedPage : Math.max(0, total - 1 - clampedPage));
      }
      return !open;
    });
  }, [state, clampedPage, layout.compact]);

  const jumpToTurn = useCallback((targetPage: number) => {
    scrollToBottomOnOpen.current = false;
    setPage(targetPage);
    setOutlineOpen(false);
    setOutlineQuery("");
    setFocusedKey(null);
  }, []);

  useEffect(() => {
    if (!outlineOpen || !state) return;
    if (state.replies.length <= 1 && state.hasOlder && state.olderCursor && !loadingOlder) {
      void loadOlderBatch(false);
    }
  }, [outlineOpen, state, loadingOlder, loadOlderBatch]);

  const unitsOf = useCallback(
    (message: ReplyMessage, level: Granularity = granularity): Unit[] => {
      const entries = getEntries(message);
      const out: Unit[] = [];
      for (const entry of entries) {
        if (entry.canPickLines && codeLineMode.has(entry.key)) {
          out.push(...getCodeLines(entry));
        } else if (level === "sentence") {
          out.push(...getSentences(entry));
        } else {
          out.push({ key: entry.key, paragraph: entry.key, block: entry.block });
        }
      }
      return out;
    },
    [granularity, codeLineMode],
  );

  const toggleCodeLineMode = useCallback((entry: BlockEntry) => {
    const codeLines = getCodeLines(entry);
    setCodeLineMode((current) => {
      const next = new Set(current);
      const enteringLineMode = !next.has(entry.key);
      if (enteringLineMode) next.add(entry.key);
      else next.delete(entry.key);
      setSelected((picked) => {
        const nextPicked = new Set(picked);
        if (enteringLineMode) {
          // If the whole block was selected, convert it to all lines selected so nothing is lost.
          if (nextPicked.has(entry.key)) {
            nextPicked.delete(entry.key);
            for (const line of codeLines) nextPicked.add(line.key);
          }
        } else {
          const anyLine = codeLines.some((line) => nextPicked.has(line.key));
          for (const line of codeLines) nextPicked.delete(line.key);
          if (anyLine) nextPicked.add(entry.key);
        }
        return nextPicked;
      });
      return next;
    });
  }, []);

  const selectedBlocks = useMemo(() => {
    if (selected.size === 0 || !state?.replies.length) return EMPTY_BLOCKS;
    const picked: QuoteBlock[] = [];
    for (const reply of state.replies) {
      for (const message of allMessagesOf(reply)) {
        if (!messageHasSelection(message.key, selected)) continue;
        for (const unit of unitsOf(message)) if (selected.has(unit.key)) picked.push(unit.block);
      }
    }
    return picked;
  }, [state, selected, unitsOf]);

  const toggle = useCallback((key: string) => {
    setSelected((current) => {
      const next = new Set(current);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      return next;
    });
  }, []);

  /** Switching keeps what was picked: a paragraph becomes all its sentences, a sentence its paragraph, and code-line picks stay intact. */
  const switchGranularity = useCallback(
    (level: Granularity) => {
      if (level === granularity) return;
      setSelected((current) => {
        if (current.size === 0 || !state?.replies.length) return current;
        const next = new Set<string>();
        for (const reply of state.replies) {
          for (const message of allMessagesOf(reply)) {
            if (!messageHasSelection(message.key, current)) continue;
            for (const entry of getEntries(message)) {
              if (entry.canPickLines && codeLineMode.has(entry.key)) {
                for (const line of getCodeLines(entry)) if (current.has(line.key)) next.add(line.key);
                continue;
              }
              if (granularity === "paragraph") {
                if (current.has(entry.key)) {
                  for (const unit of getSentences(entry)) next.add(unit.key);
                }
              } else {
                const sentences = getSentences(entry);
                if (sentences.some((unit) => current.has(unit.key))) next.add(entry.key);
              }
            }
          }
        }
        return next;
      });
      setGranularity(level);
    },
    [granularity, state, codeLineMode],
  );

  const toggleExpanded = useCallback((key: string) => {
    setExpanded((current) => {
      const next = new Set(current);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      return next;
    });
  }, []);

  const insert = useCallback(
    async (followUp = "") => {
      const text = draft ?? joinBlocks(selectedBlocks);
      if (!text.trim()) return;
      if (!composer) {
        toast.show(t("sheet.noComposer"), { variant: "error" });
        return;
      }
      close();
      await insertQuote(composer, text, followUp);
    },
    [draft, selectedBlocks, composer, close, toast, t],
  );

  const copyQuote = useCallback(async () => {
    const text = draft ?? joinBlocks(selectedBlocks);
    if (!text.trim()) return;
    await copyText(toBlockquote(text));
    toast.show(t("sheet.copied"), { variant: "success" });
    close();
  }, [draft, selectedBlocks, toast, t, close]);

  const reply = state?.replies.length ? state.replies[state.replies.length - 1 - clampedPage] ?? null : null;
  const stepsOpen = reply ? expanded.has(reply.key) : false;
  const visibleMessages = useMemo(() => {
    if (!reply) return [];
    const list: ReplyMessage[] = [...reply.prompts];
    if (stepsOpen) list.push(...reply.steps);
    if (reply.final) list.push(reply.final);
    return list;
  }, [reply, stepsOpen]);
  const normalizedQuery = filterOpen ? filterQuery.trim().toLowerCase() : "";
  const matchesFilter = useCallback(
    (entry: BlockEntry) => !normalizedQuery || displayText(entry.block).toLowerCase().includes(normalizedQuery),
    [normalizedQuery],
  );
  const visibleEntries = useMemo(
    () => visibleMessages.flatMap((message) => getEntries(message).filter(matchesFilter)),
    [visibleMessages, matchesFilter],
  );
  const visibleUnits = useMemo(
    () =>
      visibleMessages.flatMap((message) => {
        const allowed = normalizedQuery
          ? new Set(getEntries(message).filter(matchesFilter).map((entry) => entry.key))
          : null;
        return unitsOf(message).filter((unit) => !allowed || allowed.has(unit.paragraph));
      }),
    [visibleMessages, unitsOf, normalizedQuery, matchesFilter],
  );
  const assistantVisibleUnits = useMemo(() => {
    if (!reply) return [];
    const assistantMessages: ReplyMessage[] = [];
    if (stepsOpen) assistantMessages.push(...reply.steps);
    if (reply.final) assistantMessages.push(reply.final);
    return assistantMessages.flatMap((message) => {
      const allowed = normalizedQuery
        ? new Set(getEntries(message).filter(matchesFilter).map((entry) => entry.key))
        : null;
      return unitsOf(message).filter((unit) => !allowed || allowed.has(unit.paragraph));
    });
  }, [reply, stepsOpen, unitsOf, normalizedQuery, matchesFilter]);
  const { height: windowHeight } = useWindowDimensions();
  const { useOwnScroll, reverseOutlineOrder, showTopQuickInsert, phraseListScrolls, sheetStyle } = useMemo(
    () =>
      resolveSheetLayout({
        compact: layout.compact,
        boundedCanvas,
        surface,
        windowHeight,
      }),
    [layout.compact, boundedCanvas, surface, windowHeight],
  );
  const selectAllTargetUnits = assistantVisibleUnits.length > 0 ? assistantVisibleUnits : visibleUnits;
  const allPicked =
    selectAllTargetUnits.length > 0 && selectAllTargetUnits.every((unit) => selected.has(unit.key));
  const toggleAllVisible = useCallback(() => {
    setSelected((current) => {
      const next = new Set(current);
      for (const unit of selectAllTargetUnits) {
        if (allPicked) next.delete(unit.key);
        else next.add(unit.key);
      }
      return next;
    });
  }, [selectAllTargetUnits, allPicked]);
  const currentTurnSelectedCount = useMemo(
    () => visibleUnits.filter((unit) => selected.has(unit.key)).length,
    [visibleUnits, selected],
  );
  const canGoOlder = !!state && (clampedPage + 1 < state.replies.length || state.hasOlder);
  const normalizedOutlineQuery = outlineQuery.trim().toLowerCase();
  const outlineRows = useMemo(() => {
    if (!outlineOpen || !state?.replies.length) return [];
    const total = state.replies.length;
    const rows = [];
    // When QuoteSheet owns its ScrollView (desktop and Paseo >= 0.20 raw bounded canvas),
    // keep chronological order (oldest top, latest bottom with auto scrollToEnd).
    // Legacy <= 0.19 compact sheets delegate scrolling to Paseo's outer sheet which starts
    // at scroll top, so newest-first keeps recent turns immediately under the user's thumb.
    for (let step = 0; step < total; step++) {
      const idx = reverseOutlineOrder ? total - 1 - step : step;
      const turn = state.replies[idx];
      const pageIndex = total - 1 - idx;
      const entry = buildOutlineEntry(turn);
      if (normalizedOutlineQuery && !entry.searchText.includes(normalizedOutlineQuery)) continue;
      const hasSelection =
        selected.size > 0 && allMessagesOf(turn).some((message) => messageHasSelection(message.key, selected));
      rows.push({ pageIndex, entry, hasSelection });
    }
    return rows;
  }, [outlineOpen, state, normalizedOutlineQuery, selected, reverseOutlineOrder]);

  // Desktop/web keyboard navigation: O toggles outline, ↑/↓ move focus, Space toggles block, Enter inserts/jumps, Esc closes.
  useEffect(() => {
    if (Platform.OS !== "web" || draft !== null) return;
    if (!outlineOpen && !visibleEntries.length) return;
    const doc = (
      globalThis as unknown as {
        document?: {
          activeElement?: { tagName?: string } | null;
          addEventListener(type: string, fn: (e: KeyEventLike) => void, capture?: boolean): void;
          removeEventListener(type: string, fn: (e: KeyEventLike) => void, capture?: boolean): void;
        };
      }
    ).document;
    if (!doc) return;
    type KeyEventLike = {
      key?: string;
      ctrlKey?: boolean;
      metaKey?: boolean;
      altKey?: boolean;
      isComposing?: boolean;
      preventDefault(): void;
      stopPropagation(): void;
    };
    const onKeyDown = (event: KeyEventLike) => {
      if (event.ctrlKey || event.metaKey || event.altKey || event.isComposing) return;
      const activeTag = doc.activeElement?.tagName?.toUpperCase() ?? "";
      if (activeTag === "INPUT" || activeTag === "TEXTAREA") {
        if (event.key === "Escape") {
          if (outlineOpen) {
            event.preventDefault();
            event.stopPropagation();
            setOutlineOpen(false);
            setOutlineQuery("");
          } else if (filterOpen) {
            event.preventDefault();
            setFilterOpen(false);
            setFilterQuery("");
          }
        }
        return;
      }
      if (!nativeShortcuts && (event.key === "o" || event.key === "O")) {
        event.preventDefault();
        event.stopPropagation();
        toggleOutline();
        return;
      }
      if (outlineOpen) {
        if ((event.key === "ArrowDown" || event.key === "ArrowUp") && outlineRows.length > 0) {
          event.preventDefault();
          event.stopPropagation();
          const delta = event.key === "ArrowDown" ? 1 : -1;
          setOutlineFocusIdx((prev) => (prev + delta + outlineRows.length) % outlineRows.length);
        } else if (event.key === "Enter" && outlineRows.length > 0) {
          event.preventDefault();
          event.stopPropagation();
          const target = outlineRows[Math.min(outlineFocusIdx, outlineRows.length - 1)];
          if (target) jumpToTurn(target.pageIndex);
        } else if (event.key === "Escape") {
          event.preventDefault();
          event.stopPropagation();
          setOutlineOpen(false);
          setOutlineQuery("");
        }
        return;
      }
      if (event.key === "ArrowDown" || event.key === "ArrowUp") {
        event.preventDefault();
        event.stopPropagation();
        const delta = event.key === "ArrowDown" ? 1 : -1;
        setFocusedKey((prev) => {
          const idx = prev ? visibleEntries.findIndex((entry) => entry.key === prev) : -1;
          const nextIdx =
            idx < 0
              ? delta > 0
                ? 0
                : visibleEntries.length - 1
              : (idx + delta + visibleEntries.length) % visibleEntries.length;
          return visibleEntries[nextIdx]?.key ?? null;
        });
      } else if (event.key === " " && focusedKey) {
        const entry = visibleEntries.find((candidate) => candidate.key === focusedKey);
        if (!entry) return;
        event.preventDefault();
        event.stopPropagation();
        if (entry.canPickLines && codeLineMode.has(entry.key)) {
          const lines = getCodeLines(entry);
          if (lines.length) toggle(lines[0].key);
        } else if (granularity === "sentence") {
          const sentences = getSentences(entry);
          if (sentences.length > 1) {
            const allPickedInEntry = sentences.every((s) => selected.has(s.key));
            setSelected((curr) => {
              const next = new Set(curr);
              for (const s of sentences) {
                if (allPickedInEntry) next.delete(s.key);
                else next.add(s.key);
              }
              return next;
            });
          } else {
            toggle(entry.key);
          }
        } else {
          toggle(entry.key);
        }
      } else if (!nativeShortcuts && event.key === "ArrowLeft") {
        if (canGoOlder && !loadingOlder) {
          event.preventDefault();
          event.stopPropagation();
          setPhraseMenuAnchor(null);
          void goOlder();
        }
      } else if (!nativeShortcuts && event.key === "ArrowRight") {
        if (clampedPage > 0) {
          event.preventDefault();
          event.stopPropagation();
          setPhraseMenuAnchor(null);
          setPage(clampedPage - 1);
        }
      } else if (event.key && /^[1-9]$/.test(event.key) && selectedBlocks.length > 0) {
        const phrase = followUps[Number(event.key) - 1];
        if (phrase) {
          event.preventDefault();
          event.stopPropagation();
          setPhraseMenuAnchor(null);
          void insert(phrase.text);
        }
      } else if (event.key === "Enter" && selectedBlocks.length > 0) {
        event.preventDefault();
        event.stopPropagation();
        void insert();
      } else if (event.key === "Escape") {
        event.preventDefault();
        if (phraseMenuAnchor !== null) {
          event.stopPropagation();
          setPhraseMenuAnchor(null);
        } else if (filterOpen) {
          setFilterOpen(false);
          setFilterQuery("");
        } else {
          close();
        }
      }
    };
    doc.addEventListener("keydown", onKeyDown, true);
    return () => doc.removeEventListener("keydown", onKeyDown, true);
  }, [
    draft,
    phraseMenuAnchor,
    outlineOpen,
    outlineRows,
    outlineFocusIdx,
    visibleEntries,
    focusedKey,
    filterOpen,
    codeLineMode,
    granularity,
    selected,
    selectedBlocks.length,
    canGoOlder,
    loadingOlder,
    clampedPage,
    followUps,
    goOlder,
    toggle,
    toggleOutline,
    jumpToTurn,
    insert,
    close,
    nativeShortcuts,
  ]);

  // Keep keyboard-focused block or outline row scrolled into view on web/desktop.
  useEffect(() => {
    if (Platform.OS !== "web") return;
    const targetId = outlineOpen
      ? `paseo-quote-outline-${outlineFocusIdx}`
      : focusedKey
        ? `paseo-quote-block-${focusedKey}`
        : null;
    if (!targetId) return;
    const doc = (
      globalThis as unknown as {
        document?: {
          getElementById(id: string): { scrollIntoView?(opts?: { block?: string }): void } | null;
        };
      }
    ).document;
    doc?.getElementById(targetId)?.scrollIntoView?.({ block: "nearest" });
  }, [outlineOpen, outlineFocusIdx, focusedKey]);

  const scrollRef = useRef<NativeScrollView>(null);
  const scrolledKey = useRef<string | null>(null);
  const scrollToBottomOnOpen = useRef(true);
  const outlineScrollRef = useRef<NativeScrollView>(null);
  const outlineScrolled = useRef(false);
  const colors = theme.colors;
  const fs = useMemo(() => deriveFontScale(theme.fontSize), [theme.fontSize]);
  const palette = useMemo(() => deriveSheetPalette(colors), [colors]);
  const count = selectedBlocks.length;
  const otherTurnsCount = Math.max(0, count - currentTurnSelectedCount);
  const canInsert = draft !== null ? !!draft.trim() : count > 0;

  const actionBindings =
    nativeShortcuts && typeof useActionScope === "function" && typeof useActionHandler === "function" ? (
    <QuoteSheetActionBindings
      browseActive={draft === null && !outlineOpen && !filterOpen && !!reply}
      canToggleOutline={draft === null && Boolean(state?.replies.length)}
      canGoOlder={canGoOlder && !loadingOlder}
      canGoNewer={clampedPage > 0}
      canSelectAll={selectAllTargetUnits.length > 0}
      canInsert={canInsert}
      onToggleOutline={() => {
        setPhraseMenuAnchor(null);
        toggleOutline();
      }}
      onPrevTurn={() => {
        setPhraseMenuAnchor(null);
        void goOlder();
      }}
      onNextTurn={() => {
        setPhraseMenuAnchor(null);
        setPage(clampedPage - 1);
      }}
      onSelectAll={toggleAllVisible}
      onInsert={() => {
        setPhraseMenuAnchor(null);
        void insert();
      }}
      onCopy={() => {
        setPhraseMenuAnchor(null);
        void copyQuote();
      }}
    />
  ) : null;

  const showPhraseMenu = phraseMenuAnchor !== null && canInsert;
  useEffect(() => {
    if (!canInsert && phraseMenuAnchor !== null) setPhraseMenuAnchor(null);
  }, [canInsert, phraseMenuAnchor]);
  const insertLabel = draft === null && count > 0 ? t("sheet.quickInsert", { count }) : t("sheet.insert");
  const statusText =
    draft !== null
      ? t("sheet.editing")
      : count > 0
        ? granularity === "sentence"
          ? otherTurnsCount > 0
            ? `${t("sheet.pickedSentences", { count })} · ${t("sheet.pickedOtherTurns", { count: otherTurnsCount })}`
            : t("sheet.pickedSentences", { count })
          : otherTurnsCount > 0
            ? `${t("sheet.pickedParagraphs", { count })} · ${t("sheet.pickedOtherTurns", { count: otherTurnsCount })}`
            : t("sheet.pickedParagraphs", { count })
        : null;

  const phraseMenuItems = (
    <>
      {followUps.length > 0 ? (
        <>
          <Text
            numberOfLines={1}
            style={{
              color: colors.foregroundMuted,
              fontSize: fs.ui(11),
              fontWeight: "500",
              paddingHorizontal: 8,
              paddingTop: 3,
              paddingBottom: 5,
            }}
          >
            {t("sheet.followUpMenuTitle")}
          </Text>
          {!phraseListScrolls ? (
            <View style={{ gap: 2 }}>
              {followUps.map((followUp) => (
                <Pressable
                  key={followUp.label}
                  accessibilityRole="button"
                  accessibilityLabel={followUp.label}
                  onPress={() => {
                    setPhraseMenuAnchor(null);
                    void insert(followUp.text);
                  }}
                  style={({ pressed }) => ({
                    paddingVertical: 7.5,
                    paddingHorizontal: 8,
                    borderRadius: 7,
                    backgroundColor: pressed ? palette.pressBg : "transparent",
                    gap: 1,
                  })}
                >
                  <Text
                    numberOfLines={1}
                    style={{ color: colors.foreground, fontSize: fs.ui(12.5), fontWeight: "500" }}
                  >
                    {followUp.label}
                  </Text>
                  <Text numberOfLines={1} style={{ color: colors.foregroundMuted, fontSize: fs.ui(11) }}>
                    {followUp.text}
                  </Text>
                </Pressable>
              ))}
            </View>
          ) : (
            <SheetScrollView nestedScrollEnabled style={{ maxHeight: 204 }} contentContainerStyle={{ gap: 2 }}>
              {followUps.map((followUp, index) => (
                <Pressable
                  key={followUp.label}
                  accessibilityRole="button"
                  accessibilityLabel={followUp.label}
                  onPress={() => {
                    setPhraseMenuAnchor(null);
                    void insert(followUp.text);
                  }}
                  style={({ pressed }) => ({
                    paddingVertical: 6.5,
                    paddingHorizontal: 8,
                    borderRadius: 7,
                    backgroundColor: pressed ? palette.pressBg : "transparent",
                    gap: 1,
                  })}
                >
                  <View style={{ flexDirection: "row", alignItems: "center", gap: 6 }}>
                    <Text
                      numberOfLines={1}
                      style={{ flex: 1, minWidth: 0, color: colors.foreground, fontSize: fs.ui(12.5), fontWeight: "500" }}
                    >
                      {followUp.label}
                    </Text>
                    {Platform.OS === "web" && index < 9 ? (
                      <Text style={{ color: colors.foregroundMuted, fontSize: fs.code(10.5), fontFamily: "monospace" }}>
                        {index + 1}
                      </Text>
                    ) : null}
                  </View>
                  <Text numberOfLines={1} style={{ color: colors.foregroundMuted, fontSize: fs.ui(11) }}>
                    {followUp.text}
                  </Text>
                </Pressable>
              ))}
            </SheetScrollView>
          )}
          <View style={{ height: 1, backgroundColor: palette.guideColor, marginVertical: 4, marginHorizontal: 4 }} />
        </>
      ) : null}
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={t("sheet.copyQuote")}
        onPress={() => {
          setPhraseMenuAnchor(null);
          void copyQuote();
        }}
        style={({ pressed }) => ({
          flexDirection: "row",
          alignItems: "center",
          gap: 7,
          paddingVertical: 7,
          paddingHorizontal: 8,
          borderRadius: 7,
          backgroundColor: pressed ? palette.pressBg : "transparent",
        })}
      >
        <Icon name="Copy" size={13} color={colors.foregroundMuted} />
        <Text numberOfLines={1} style={{ flex: 1, color: colors.foreground, fontSize: fs.ui(12.5), fontWeight: "500" }}>
          {t("sheet.copyQuote")}
        </Text>
        {nativeShortcuts && NativeShortcut ? <NativeShortcut action={QUOTE_ACTIONS.copy} /> : null}
      </Pressable>
    </>
  );

  const inlinePhraseMenuCard = (
    <View
      style={{
        borderRadius: 10,
        borderWidth: 1,
        borderColor: palette.cardBorder,
        backgroundColor: palette.cardBg,
        padding: 5,
      }}
    >
      {phraseMenuItems}
    </View>
  );

  const footer = (
    <View style={{ flexShrink: 0, borderTopWidth: 1, borderTopColor: colors.border, marginTop: 2, paddingTop: 8, gap: 8 }}>
      {layout.compact && showPhraseMenu && phraseMenuAnchor === "bottom" ? inlinePhraseMenuCard : null}
      <View style={{ flexDirection: "row", alignItems: "center", gap: 6 }}>
        {statusText ? (
          draft === null && otherTurnsCount > 0 ? (
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={t("sheet.outlineToggle")}
              onPress={() => {
                setPhraseMenuAnchor(null);
                toggleOutline();
              }}
              style={({ pressed }) => ({
                flex: 1,
                minWidth: 0,
                flexDirection: "row",
                alignItems: "center",
                gap: 2,
                paddingVertical: 2,
                borderRadius: 5,
                opacity: pressed ? 0.7 : 1,
              })}
            >
              <Text
                numberOfLines={1}
                style={{
                  flexShrink: 1,
                  color: colors.accent,
                  fontSize: fs.ui(12),
                  fontWeight: "500",
                }}
              >
                {statusText}
              </Text>
              <Icon name="ChevronRight" size={12} color={colors.accent} />
            </Pressable>
          ) : (
            <Text
              numberOfLines={1}
              style={{
                flex: 1,
                minWidth: 0,
                color: colors.foreground,
                fontSize: fs.ui(12),
                fontWeight: "500",
              }}
            >
              {statusText}
            </Text>
          )
        ) : (
          <View style={{ flex: 1 }} />
        )}
        {draft === null ? (
          count > 0 ? (
            <SmallButton
              theme={theme}
              label={t("sheet.edit")}
              icon="Pencil"
              onPress={() => {
                setPhraseMenuAnchor(null);
                setDraft(joinBlocks(selectedBlocks));
              }}
            />
          ) : null
        ) : (
          <SmallButton
            theme={theme}
            label={t("sheet.back")}
            icon="ArrowLeft"
            onPress={() => {
              setPhraseMenuAnchor(null);
              setDraft(null);
            }}
          />
        )}
        <SplitInsertButton
          theme={theme}
          label={insertLabel}
          menuLabel={followUps.length > 0 ? t("sheet.followUpMenuTitle") : t("sheet.copyQuote")}
          menuOpen={showPhraseMenu && phraseMenuAnchor === "bottom"}
          disabled={!canInsert}
          onInsert={() => {
            setPhraseMenuAnchor(null);
            void insert();
          }}
          onToggleMenu={() => setPhraseMenuAnchor((current) => (current === "bottom" ? null : "bottom"))}
        />
      </View>
    </View>
  );

  const phraseMenuOverlay =
    !layout.compact && showPhraseMenu ? (
      <>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={t("sheet.back")}
          onPress={() => setPhraseMenuAnchor(null)}
          style={{ position: "absolute", top: 0, left: 0, right: 0, bottom: 0, zIndex: 20 }}
        />
        <View
          style={{
            position: "absolute",
            right: boundedCanvas ? 12 : 0,
            bottom: boundedCanvas ? 52 : 42,
            width: 248,
            maxWidth: "88%",
            zIndex: 30,
            borderRadius: 10,
            borderWidth: 1,
            borderColor: palette.cardBorder,
            backgroundColor: palette.cardBg,
            padding: 5,
            shadowColor: "#000",
            shadowOffset: { width: 0, height: 6 },
            shadowOpacity: 0.28,
            shadowRadius: 14,
            elevation: 8,
          }}
        >
          {phraseMenuItems}
        </View>
      </>
    ) : null;

  if (error) {
    return (
      <View style={[sheetStyle, { paddingVertical: 16, paddingHorizontal: 4 }]}>
        <Text style={{ color: colors.statusDanger, fontSize: fs.ui(13) }}>{t("sheet.loadFailed", { error })}</Text>
      </View>
    );
  }
  if (!state) {
    return (
      <View style={[sheetStyle, { paddingVertical: 28, alignItems: "center", justifyContent: "center" }]}>
        <Loading />
      </View>
    );
  }

  if (draft !== null) {
    return (
      <View style={[sheetStyle, { gap: 10 }]}>
        {actionBindings}
        <TextInput
          value={draft}
          onChangeText={setDraft}
          multiline
          autoFocus
          textAlignVertical="top"
          style={{
            flex: useOwnScroll ? 1 : undefined,
            height: useOwnScroll ? undefined : 220,
            minHeight: 120,
            color: colors.foreground,
            backgroundColor: colors.surface1,
            borderColor: palette.accentBorder,
            borderWidth: 1,
            borderRadius: 10,
            padding: 12,
            fontSize: fs.content(13.5),
            lineHeight: fs.content(20),
          }}
        />
        {footer}
        {phraseMenuOverlay}
      </View>
    );
  }

  if (!state.replies.length) {
    return (
      <View style={[sheetStyle, { paddingVertical: 20, paddingHorizontal: 4, alignItems: "center" }]}>
        <Text style={{ color: colors.foregroundMuted, fontSize: fs.ui(13) }}>{t("sheet.empty")}</Text>
      </View>
    );
  }

  if (outlineOpen) {
    const safeFocusIdx = outlineRows.length > 0 ? Math.min(outlineFocusIdx, outlineRows.length - 1) : -1;
    return (
      <View style={[sheetStyle, { gap: 8 }]}>
        {actionBindings}
        <View style={{ flexShrink: 0, borderBottomWidth: 1, borderBottomColor: colors.border, paddingBottom: 7, gap: 6 }}>
          <View style={{ flexDirection: "row", alignItems: "center", gap: 6, minHeight: 24 }}>
            <Icon name="List" size={14} color={colors.accent} />
            <Text numberOfLines={1} style={{ flex: 1, color: colors.foreground, fontSize: fs.ui(13), fontWeight: "600" }}>
              {t("sheet.outlineTitle")} ({state.replies.length}
              {state.hasOlder ? "+" : ""})
            </Text>
            <GhostButton
              theme={theme}
              label={t("sheet.back")}
              onPress={() => {
                setOutlineOpen(false);
                setOutlineQuery("");
              }}
            />
          </View>
          <View
            style={{
              flexDirection: "row",
              alignItems: "center",
              gap: 6,
              paddingHorizontal: 9,
              borderRadius: 8,
              borderWidth: 1,
              borderColor: palette.accentBorder,
              backgroundColor: colors.surface1,
            }}
          >
            <Icon name="Search" size={13} color={colors.foregroundMuted} />
            <TextInput
              value={outlineQuery}
              onChangeText={(value) => {
                setOutlineQuery(value);
                setOutlineFocusIdx(0);
              }}
              placeholder={t("sheet.outlinePlaceholder")}
              placeholderTextColor={colors.foregroundMuted}
              style={{
                flex: 1,
                minWidth: 0,
                paddingVertical: 6,
                color: colors.foreground,
                fontSize: fs.ui(12.5),
              }}
            />
            {outlineQuery ? (
              <Pressable accessibilityRole="button" onPress={() => setOutlineQuery("")} style={{ padding: 2 }}>
                <Icon name="X" size={13} color={colors.foregroundMuted} />
              </Pressable>
            ) : null}
          </View>
        </View>
        {(() => {
          const loadMoreButton = state.hasOlder ? (
            <Pressable
              accessibilityRole="button"
              disabled={loadingOlder}
              onPress={() => void loadOlderBatch(false)}
              style={({ pressed }) => ({
                marginTop: reverseOutlineOrder ? 4 : 0,
                marginBottom: reverseOutlineOrder ? 0 : 4,
                paddingVertical: 8,
                paddingHorizontal: 10,
                borderRadius: 8,
                borderWidth: 1,
                borderColor: palette.cardBorder,
                backgroundColor: pressed ? palette.pressBg : palette.cardBg,
                alignItems: "center",
                opacity: loadingOlder ? 0.6 : 1,
              })}
            >
              <Text style={{ color: colors.foregroundMuted, fontSize: fs.ui(12), fontWeight: "500" }}>
                {loadingOlder ? t("sheet.loading") : t("sheet.outlineLoadMore")}
              </Text>
            </Pressable>
          ) : null;
          const outlineListContent = (
            <>
              {!reverseOutlineOrder ? loadMoreButton : null}
              {outlineRows.length === 0 ? (
                <View style={{ paddingVertical: 18, alignItems: "center" }}>
                  <Text style={{ color: colors.foregroundMuted, fontSize: fs.ui(12.5) }}>{t("sheet.outlineEmpty")}</Text>
                </View>
              ) : (
                outlineRows.map(({ pageIndex, entry, hasSelection }, rowIdx) => {
                  const isCurrent = pageIndex === clampedPage;
                  const isFocused = Platform.OS === "web" && rowIdx === safeFocusIdx;
                  const iconName =
                    entry.source === "agent"
                      ? "Bot"
                      : entry.source === "system"
                        ? "Clock"
                        : entry.source === "assistant"
                          ? "MessageSquare"
                          : "User";
                  const sourceLabel =
                    entry.source === "agent"
                      ? entry.sender
                        ? t("sheet.agentPromptFrom", { sender: entry.sender })
                        : t("sheet.agentPromptLabel")
                      : entry.source === "system"
                        ? entry.sender ?? t("sheet.systemPromptLabel")
                        : entry.source === "assistant"
                          ? t("sheet.outlineAssistantOnly")
                          : t("sheet.promptLabel");
                  return (
                    <Pressable
                      key={entry.key}
                      nativeID={Platform.OS === "web" ? `paseo-quote-outline-${rowIdx}` : undefined}
                      accessibilityRole="button"
                      onPress={() => jumpToTurn(pageIndex)}
                      style={({ pressed }) => ({
                        paddingVertical: 7,
                        paddingHorizontal: 9,
                        borderRadius: 8,
                        borderWidth: 1,
                        borderColor: isCurrent || isFocused ? palette.accentBorder : palette.cardBorder,
                        backgroundColor: pressed
                          ? palette.pressBg
                          : isCurrent
                            ? palette.accentSoft
                            : palette.cardBg,
                        gap: 3,
                      })}
                    >
                      <View style={{ flexDirection: "row", alignItems: "center", gap: 5 }}>
                        <Icon
                          name={iconName}
                          size={11}
                          color={isCurrent ? colors.accent : colors.foregroundMuted}
                        />
                        <Text
                          numberOfLines={1}
                          style={{
                            flex: 1,
                            minWidth: 0,
                            color: isCurrent ? colors.accent : colors.foregroundMuted,
                            fontSize: fs.ui(11),
                            fontWeight: "600",
                          }}
                        >
                          {sourceLabel}
                          {entry.extraPrompts > 0 ? ` +${entry.extraPrompts}` : ""}
                        </Text>
                        {hasSelection ? (
                          <View
                            style={{
                              paddingHorizontal: 5,
                              paddingVertical: 1,
                              borderRadius: 4,
                              backgroundColor: palette.accentBadgeBg,
                            }}
                          >
                            <Text style={{ color: colors.accent, fontSize: fs.ui(10), fontWeight: "600" }}>
                              {t("sheet.selectedBadge")}
                            </Text>
                          </View>
                        ) : null}
                        <Text style={{ color: colors.foregroundMuted, fontSize: fs.ui(10.5) }}>
                          {pageIndex === 0
                            ? t("sheet.outlineLatestBadge")
                            : t("sheet.outlineTurnBadge", { count: pageIndex })}{" "}
                          · {formatTime(entry.timestamp)}
                        </Text>
                      </View>
                      <Text
                        numberOfLines={2}
                        style={{
                          color: colors.foreground,
                          fontSize: fs.content(12.5),
                          lineHeight: fs.content(17),
                        }}
                      >
                        {entry.preview || t("sheet.outlineAssistantOnly")}
                      </Text>
                    </Pressable>
                  );
                })
              )}
              {reverseOutlineOrder ? loadMoreButton : null}
            </>
          );
          return !useOwnScroll ? (
            <View style={{ gap: 4, paddingVertical: 2 }}>{outlineListContent}</View>
          ) : (
            <SheetScrollView
              ref={outlineScrollRef}
              nestedScrollEnabled
              style={{ flex: 1, minHeight: 0 }}
              contentContainerStyle={{ gap: 4, paddingVertical: 2 }}
              onContentSizeChange={(_, contentHeight) => {
                if (contentHeight <= 0 || outlineScrolled.current || normalizedOutlineQuery) return;
                outlineScrolled.current = true;
                outlineScrollRef.current?.scrollToEnd({ animated: false });
              }}
            >
              {outlineListContent}
            </SheetScrollView>
          );
        })()}
      </View>
    );
  }

  if (!reply) return null;

  const renderMessage = (message: ReplyMessage) =>
    getEntries(message)
      .filter(matchesFilter)
      .map((entry) => {
        const isFocused = focusedKey === entry.key;
        const isCodeLineActive = entry.canPickLines && codeLineMode.has(entry.key);
        const needsSubSelected =
          isCodeLineActive ||
          (granularity === "sentence" &&
            (entry.block.kind === "text" || entry.block.kind === "list" || entry.block.kind === "quote"));
        const node = (
          <DocBlockView
            key={entry.key}
            theme={theme}
            fs={fs}
            palette={palette}
            entry={entry}
            granularity={granularity}
            picked={selected.has(entry.key)}
            subSelected={needsSubSelected ? selected : EMPTY_SET}
            codeLineActive={isCodeLineActive}
            focused={isFocused}
            selectedBadge={t("sheet.selectedBadge")}
            pickLinesLabel={t("sheet.pickLines")}
            wholeBlockLabel={t("sheet.wholeBlock")}
            onToggle={toggle}
            onToggleCodeLines={toggleCodeLineMode}
          />
        );
        return Platform.OS === "web" || (isFocused && entry.block.kind !== "code") ? (
          <View
            key={entry.key}
            nativeID={Platform.OS === "web" ? `paseo-quote-block-${entry.key}` : undefined}
            style={
              isFocused && entry.block.kind !== "code"
                ? { borderRadius: 9, borderWidth: 1, borderColor: palette.accentBorder }
                : undefined
            }
          >
            {node}
          </View>
        ) : (
          node
        );
      });

  const hasMultipleTurns = canGoOlder || clampedPage > 0;
  const header = (
    <View style={{ flexShrink: 0, borderBottomWidth: 1, borderBottomColor: colors.border, paddingBottom: 7, gap: 5 }}>
      <View style={{ flexDirection: "row", alignItems: "center", gap: 4, minHeight: 24 }}>
        {hasMultipleTurns ? (
          <NavButton
            theme={theme}
            palette={palette}
            icon="ChevronLeft"
            label={t("sheet.older")}
            disabled={!canGoOlder || loadingOlder}
            onPress={() => {
              setPhraseMenuAnchor(null);
              void goOlder();
            }}
          />
        ) : null}
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={t("sheet.outlineToggle")}
          onPress={() => {
            setPhraseMenuAnchor(null);
            toggleOutline();
          }}
          style={({ pressed }) => ({
            flex: 1,
            minWidth: 0,
            flexDirection: "row",
            alignItems: "center",
            justifyContent: hasMultipleTurns ? "center" : "flex-start",
            gap: 4,
            paddingVertical: 2,
            paddingHorizontal: 4,
            borderRadius: 6,
            backgroundColor: pressed ? palette.pressBg : "transparent",
          })}
        >
          <Text numberOfLines={1} style={{ color: colors.foreground, fontSize: fs.ui(12.5), fontWeight: "600", flexShrink: 1 }}>
            {clampedPage === 0 ? t("sheet.latest") : t("sheet.turnsBack", { count: clampedPage })} · {formatTime(reply.timestamp)}
          </Text>
          {nativeShortcuts && NativeShortcut ? <NativeShortcut action={QUOTE_ACTIONS.toggleOutline} /> : null}
          <Icon name="ChevronDown" size={12} color={colors.foregroundMuted} />
        </Pressable>
        {hasMultipleTurns ? (
          <NavButton
            theme={theme}
            palette={palette}
            icon="ChevronRight"
            label={t("sheet.newer")}
            disabled={clampedPage === 0}
            onPress={() => {
              setPhraseMenuAnchor(null);
              setPage(clampedPage - 1);
            }}
          />
        ) : null}
      </View>
      <View style={{ flexDirection: "row", alignItems: "center", gap: 6, minHeight: 28 }}>
        <Segmented
          theme={theme}
          value={granularity}
          options={[
            { value: "paragraph", label: t("sheet.paragraphs") },
            { value: "sentence", label: t("sheet.sentences") },
          ]}
          onChange={switchGranularity}
        />
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={t("sheet.filterToggle")}
          onPress={() => {
            setFilterOpen((open) => {
              if (open) setFilterQuery("");
              return !open;
            });
          }}
          style={({ pressed }) => ({
            width: 26,
            height: 26,
            borderRadius: 7,
            alignItems: "center",
            justifyContent: "center",
            backgroundColor: filterOpen ? palette.accentSoft : pressed ? palette.pressBg : "transparent",
          })}
        >
          <Icon name="Search" size={13.5} color={filterOpen ? colors.accent : colors.foregroundMuted} />
        </Pressable>
        <View style={{ flex: 1 }} />
        {showTopQuickInsert ? (
          count > 0 ? (
            <>
              <GhostButton
                theme={theme}
                label={t("sheet.clear")}
                onPress={() => {
                  setPhraseMenuAnchor(null);
                  setSelected(new Set());
                }}
              />
              <SplitInsertButton
                theme={theme}
                label={insertLabel}
                menuLabel={followUps.length > 0 ? t("sheet.followUpMenuTitle") : t("sheet.copyQuote")}
                menuOpen={showPhraseMenu && phraseMenuAnchor === "top"}
                compact
                onInsert={() => {
                  setPhraseMenuAnchor(null);
                  void insert();
                }}
                onToggleMenu={() => setPhraseMenuAnchor((current) => (current === "top" ? null : "top"))}
              />
            </>
          ) : (
            <GhostButton theme={theme} label={t("sheet.selectTurn")} onPress={toggleAllVisible} />
          )
        ) : (
          <>
            <GhostButton
              theme={theme}
              label={allPicked ? t("sheet.clearTurn") : t("sheet.selectTurn")}
              onPress={toggleAllVisible}
            />
            {count > 0 ? (
              <GhostButton
                theme={theme}
                label={t("sheet.clear")}
                onPress={() => {
                  setPhraseMenuAnchor(null);
                  setSelected(new Set());
                }}
              />
            ) : null}
          </>
        )}
      </View>
      {layout.compact && showPhraseMenu && phraseMenuAnchor === "top" ? inlinePhraseMenuCard : null}
      {filterOpen ? (
        <View
          style={{
            flexDirection: "row",
            alignItems: "center",
            gap: 6,
            paddingHorizontal: 9,
            borderRadius: 8,
            borderWidth: 1,
            borderColor: palette.accentBorder,
            backgroundColor: colors.surface1,
          }}
        >
          <Icon name="Search" size={13} color={colors.foregroundMuted} />
          <TextInput
            value={filterQuery}
            onChangeText={setFilterQuery}
            placeholder={t("sheet.filterPlaceholder")}
            placeholderTextColor={colors.foregroundMuted}
            autoFocus
            style={{
              flex: 1,
              minWidth: 0,
              paddingVertical: 6,
              color: colors.foreground,
              fontSize: fs.ui(12.5),
            }}
          />
          {filterQuery ? (
            <Pressable
              accessibilityRole="button"
              onPress={() => setFilterQuery("")}
              style={{ padding: 2 }}
            >
              <Icon name="X" size={13} color={colors.foregroundMuted} />
            </Pressable>
          ) : null}
        </View>
      ) : null}
    </View>
  );

  const promptCards = reply.prompts
    .map((prompt) => {
      const nodes = renderMessage(prompt);
      if (nodes.length === 0) return null;
      const iconName = prompt.source === "agent" ? "Bot" : prompt.source === "system" ? "Clock" : "User";
      const label =
        prompt.source === "agent"
          ? prompt.sender
            ? t("sheet.agentPromptFrom", { sender: prompt.sender })
            : t("sheet.agentPromptLabel")
          : prompt.source === "system"
            ? prompt.sender ?? t("sheet.systemPromptLabel")
            : t("sheet.promptLabel");
      return (
        <View
          key={prompt.key}
          style={{
            marginBottom: 10,
            paddingVertical: 6,
            paddingHorizontal: 6,
            borderRadius: 9,
            borderWidth: 1,
            borderColor: palette.cardBorder,
            backgroundColor: palette.cardBg,
            gap: 2,
          }}
        >
          <View style={{ flexDirection: "row", alignItems: "center", gap: 4, paddingHorizontal: 6, paddingBottom: 2 }}>
            <Icon name={iconName} size={11} color={colors.foregroundMuted} />
            <Text numberOfLines={1} style={{ color: colors.foregroundMuted, fontSize: fs.ui(11), fontWeight: "600", flex: 1 }}>
              {label}
            </Text>
          </View>
          {nodes}
        </View>
      );
    })
    .filter(Boolean);
  const bodyContent = (
    <>
      {promptCards}
      {reply.steps.length ? (
        <Pressable
          accessibilityRole="button"
          accessibilityState={{ expanded: stepsOpen }}
          onPress={() => toggleExpanded(reply.key)}
          style={({ pressed }) => ({
            paddingVertical: 7,
            paddingHorizontal: 10,
            marginBottom: 4,
            borderRadius: 8,
            borderWidth: 1,
            borderColor: palette.cardBorder,
            backgroundColor: pressed ? palette.pressBg : palette.cardBg,
          })}
        >
          <Text style={{ color: colors.foregroundMuted, fontSize: fs.ui(12), fontWeight: "500" }}>
            {stepsOpen ? t("sheet.hideSteps") : t("sheet.showSteps", { count: reply.steps.length })}
          </Text>
        </Pressable>
      ) : null}
      {stepsOpen ? (
        <View style={{ gap: 3, paddingLeft: 8, marginBottom: 6, borderLeftWidth: 2, borderLeftColor: colors.border }}>
          {reply.steps.map((message) => (
            <View key={message.key} style={{ gap: 3 }}>
              {renderMessage(message)}
            </View>
          ))}
        </View>
      ) : null}
      {reply.final ? renderMessage(reply.final) : null}
      {normalizedQuery && visibleEntries.length === 0 ? (
        <Text style={{ color: colors.foregroundMuted, fontSize: fs.ui(12.5), textAlign: "center", paddingVertical: 18 }}>
          {t("sheet.filterEmpty")}
        </Text>
      ) : null}
    </>
  );

  return (
    <View style={sheetStyle}>
      {actionBindings}
      {header}
      {!useOwnScroll ? (
        <View style={{ paddingVertical: 6, gap: 1 }}>{bodyContent}</View>
      ) : (
        <SheetScrollView
          key={reply.key}
          ref={scrollRef}
          nestedScrollEnabled
          style={{ flex: 1, minHeight: 0 }}
          contentContainerStyle={{ paddingVertical: 6, gap: 1 }}
          onContentSizeChange={(_, contentHeight) => {
            if (contentHeight <= 0 || scrolledKey.current === reply.key) return;
            scrolledKey.current = reply.key;
            if (clampedPage === 0 && scrollToBottomOnOpen.current) {
              scrollRef.current?.scrollToEnd({ animated: false });
            }
          }}
        >
          {bodyContent}
        </SheetScrollView>
      )}
      {footer}
      {phraseMenuOverlay}
    </View>
  );
}

/**
 * Renders one Markdown block in a document flow without checkboxes or idle card borders:
 * - Paragraph mode (and whole-block items like headings, code, tables): tap highlights the block
 *   with a 3px left accent quote-bar and a soft tinted surface.
 * - Sentence mode (for prose, list items, and blockquotes): preserves the exact paragraph and
 *   nested list structure and highlights tapped sentences inline like a highlighter pen.
 */
const DocBlockView = memo(function DocBlockView({
  theme,
  fs,
  palette,
  entry,
  granularity,
  picked,
  subSelected,
  codeLineActive,
  focused,
  selectedBadge,
  pickLinesLabel,
  wholeBlockLabel,
  onToggle,
  onToggleCodeLines,
}: {
  theme: Theme;
  fs: FontScale;
  palette: SheetPalette;
  entry: BlockEntry;
  granularity: Granularity;
  picked: boolean;
  subSelected: ReadonlySet<string>;
  codeLineActive: boolean;
  focused: boolean;
  selectedBadge: string;
  pickLinesLabel: string;
  wholeBlockLabel: string;
  onToggle(key: string): void;
  onToggleCodeLines(entry: BlockEntry): void;
}) {
  const colors = theme.colors;
  const { block, canPickLines } = entry;
  const isSentenceFlow =
    granularity === "sentence" && (block.kind === "text" || block.kind === "list" || block.kind === "quote");

  if (block.kind === "code") {
    if (canPickLines && codeLineActive) {
      const codeLines = getCodeLines(entry);
      const pickedLines = codeLines.filter((line) => subSelected.has(line.key)).length;
      return (
        <View
          style={{
            marginVertical: 4,
            borderRadius: 9,
            borderWidth: 1,
            borderColor: pickedLines > 0 || focused ? palette.accentBorder : colors.border,
            backgroundColor: colors.surface1,
            overflow: "hidden",
          }}
        >
          <View
            style={{
              flexDirection: "row",
              alignItems: "center",
              justifyContent: "space-between",
              paddingVertical: 6,
              paddingHorizontal: 10,
              borderBottomWidth: 1,
              borderBottomColor: colors.border,
              backgroundColor: colors.surface0,
            }}
          >
            <Text
              style={{
                color: colors.foregroundMuted,
                fontSize: fs.ui(10.5),
                fontWeight: "600",
                fontFamily: "monospace",
                textTransform: "uppercase",
              }}
            >
              {block.lang ?? "code"}
            </Text>
            <Pressable
              accessibilityRole="button"
              onPress={() => onToggleCodeLines(entry)}
              style={({ pressed }) => ({
                paddingHorizontal: 7,
                paddingVertical: 2,
                borderRadius: 999,
                backgroundColor: pressed ? palette.pressBg : palette.accentBadgeBg,
              })}
            >
              <Text style={{ color: colors.accent, fontSize: fs.ui(10.5), fontWeight: "600" }}>{wholeBlockLabel}</Text>
            </Pressable>
          </View>
          <View style={{ paddingVertical: 4 }}>
            {codeLines.map((line, index) => {
              const linePicked = subSelected.has(line.key);
              return (
                <Pressable
                  key={line.key}
                  accessibilityRole="checkbox"
                  accessibilityState={{ checked: linePicked }}
                  aria-checked={linePicked}
                  onPress={() => onToggle(line.key)}
                  style={({ pressed }) => ({
                    position: "relative",
                    flexDirection: "row",
                    alignItems: "flex-start",
                    gap: 8,
                    paddingVertical: 2,
                    paddingHorizontal: 10,
                    paddingLeft: 12,
                    backgroundColor: linePicked ? palette.accentSoft : pressed ? palette.pressBg : "transparent",
                  })}
                >
                  {linePicked ? <AccentBar color={colors.accent} /> : null}
                  <Text
                    style={{
                      width: 24,
                      textAlign: "right",
                      color: linePicked ? colors.accent : colors.foregroundMuted,
                      fontSize: fs.code(11),
                      lineHeight: fs.code(17),
                      fontFamily: "monospace",
                      opacity: linePicked ? 1 : 0.65,
                    }}
                  >
                    {index + 1}
                  </Text>
                  <Text
                    style={{
                      flex: 1,
                      minWidth: 0,
                      color: colors.foreground,
                      fontSize: fs.code(12),
                      lineHeight: fs.code(17),
                      fontFamily: "monospace",
                    }}
                  >
                    {line.block.body || " "}
                  </Text>
                </Pressable>
              );
            })}
          </View>
        </View>
      );
    }

    return (
      <Pressable
        accessibilityRole="checkbox"
        accessibilityState={{ checked: picked }}
        aria-checked={picked}
        onPress={() => onToggle(entry.key)}
        style={({ pressed }) => ({
          position: "relative",
          marginVertical: 4,
          paddingVertical: 8,
          paddingHorizontal: 10,
          paddingLeft: 12,
          borderRadius: 9,
          borderWidth: 1,
          borderColor: picked || focused ? palette.accentBorder : colors.border,
          backgroundColor: picked ? palette.accentSoft : pressed ? palette.pressBg : colors.surface1,
        })}
      >
        {picked ? <AccentBar color={colors.accent} /> : null}
        {block.lang || picked || canPickLines ? (
          <View style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: 6, marginBottom: 4 }}>
            <Text
              style={{
                color: colors.foregroundMuted,
                fontSize: fs.ui(10.5),
                fontWeight: "600",
                fontFamily: "monospace",
                textTransform: "uppercase",
              }}
            >
              {block.lang ?? ""}
            </Text>
            <View style={{ flexDirection: "row", alignItems: "center", gap: 6 }}>
              {canPickLines ? (
                <Pressable
                  accessibilityRole="button"
                  onPress={(event) => {
                    event.stopPropagation?.();
                    onToggleCodeLines(entry);
                  }}
                  style={({ pressed }) => ({
                    paddingHorizontal: 7,
                    paddingVertical: 1.5,
                    borderRadius: 999,
                    borderWidth: 1,
                    borderColor: colors.border,
                    backgroundColor: pressed ? palette.pressBg : colors.surface0,
                  })}
                >
                  <Text style={{ color: colors.foregroundMuted, fontSize: fs.ui(10.5), fontWeight: "600" }}>
                    {pickLinesLabel}
                  </Text>
                </Pressable>
              ) : null}
              {picked ? (
                <View
                  style={{
                    paddingHorizontal: 6,
                    paddingVertical: 1,
                    borderRadius: 999,
                    backgroundColor: palette.accentBadgeBg,
                  }}
                >
                  <Text style={{ color: colors.accent, fontSize: fs.ui(10.5), fontWeight: "600" }}>{selectedBadge}</Text>
                </View>
              ) : null}
            </View>
          </View>
        ) : null}
        <Text
          numberOfLines={picked ? undefined : PREVIEW_LINES}
          style={{
            color: colors.foreground,
            fontSize: fs.code(12),
            lineHeight: fs.code(17),
            fontFamily: "monospace",
          }}
        >
          {blockBody(block)}
        </Text>
      </Pressable>
    );
  }

  if (block.kind === "table") {
    return (
      <Pressable
        accessibilityRole="checkbox"
        accessibilityState={{ checked: picked }}
        aria-checked={picked}
        onPress={() => onToggle(entry.key)}
        style={({ pressed }) => ({
          position: "relative",
          marginVertical: 4,
          paddingVertical: 8,
          paddingHorizontal: 10,
          paddingLeft: 12,
          borderRadius: 8,
          borderWidth: 1,
          borderColor: picked ? palette.accentBorder : colors.border,
          backgroundColor: picked ? palette.accentSoft : pressed ? palette.pressBg : colors.surface1,
        })}
      >
        {picked ? <AccentBar color={colors.accent} /> : null}
        <Text
          numberOfLines={picked ? undefined : PREVIEW_LINES}
          style={{
            color: colors.foreground,
            fontSize: fs.code(12),
            lineHeight: fs.code(17),
            fontFamily: "monospace",
          }}
        >
          {blockBody(block)}
        </Text>
      </Pressable>
    );
  }

  if (block.kind === "heading") {
    const level = block.level ?? 3;
    const fontSize = fs.content(level === 1 ? 15.5 : level === 2 ? 14.5 : 13.5);
    return (
      <Pressable
        accessibilityRole="checkbox"
        accessibilityState={{ checked: picked }}
        aria-checked={picked}
        onPress={() => onToggle(entry.key)}
        style={({ pressed }) => ({
          position: "relative",
          marginTop: 7,
          marginBottom: 1,
          paddingVertical: 3.5,
          paddingHorizontal: 8,
          paddingLeft: 11,
          borderRadius: 7,
          backgroundColor: picked ? palette.accentSoft : pressed ? palette.pressBg : "transparent",
        })}
      >
        {picked ? <AccentBar color={colors.accent} /> : null}
        <Text style={{ color: colors.foreground, fontSize, lineHeight: fontSize + fs.content(5), fontWeight: "700" }}>
          <InlineRuns text={blockBody(block)} theme={theme} fs={fs} highlighted={picked} />
        </Text>
      </Pressable>
    );
  }

  if (isSentenceFlow) {
    return (
      <SentenceFlowBlock
        theme={theme}
        fs={fs}
        palette={palette}
        block={block}
        sentences={getSentences(entry)}
        selected={subSelected}
        onToggle={onToggle}
      />
    );
  }

  // Paragraph mode: text, list, or blockquote selected as one unit.

  if (block.kind === "quote") {
    return (
      <Pressable
        accessibilityRole="checkbox"
        accessibilityState={{ checked: picked }}
        aria-checked={picked}
        onPress={() => onToggle(entry.key)}
        style={({ pressed }) => ({
          position: "relative",
          marginVertical: 2,
          paddingVertical: 5.5,
          paddingHorizontal: 10,
          paddingLeft: 12,
          borderRadius: 7,
          backgroundColor: picked ? palette.accentSoft : pressed ? palette.pressBg : colors.surface1,
        })}
      >
        {picked ? <AccentBar color={colors.accent} /> : null}
        <View
          style={{
            paddingLeft: 9,
            borderLeftWidth: 2,
            borderLeftColor: picked ? colors.accent : colors.border,
          }}
        >
          <Text
            numberOfLines={picked ? undefined : PREVIEW_LINES}
            style={{
              color: picked ? colors.foreground : colors.foregroundMuted,
              fontSize: fs.content(13),
              lineHeight: fs.content(19),
            }}
          >
            <InlineRuns text={blockBody(block)} theme={theme} fs={fs} highlighted={picked} />
          </Text>
        </View>
      </Pressable>
    );
  }

  if (block.kind === "list") {
    return (
      <IndentWrapper depth={block.depth ?? 0} guideColor={palette.guideColor}>
        <Pressable
          accessibilityRole="checkbox"
          accessibilityState={{ checked: picked }}
          accessibilityLabel={displayText(block)}
          aria-checked={picked}
          onPress={() => onToggle(entry.key)}
          style={({ pressed }) => ({
            position: "relative",
            flexDirection: "row",
            alignItems: "flex-start",
            gap: 6,
            paddingVertical: 4.5,
            paddingHorizontal: 8,
            paddingLeft: 11,
            borderRadius: 7,
            backgroundColor: picked ? palette.accentSoft : pressed ? palette.pressBg : "transparent",
          })}
        >
          {picked ? <AccentBar color={colors.accent} /> : null}
          <Text
            style={{
              minWidth: 15,
              color: picked ? colors.accent : colors.foregroundMuted,
              fontSize: fs.content(13),
              lineHeight: fs.content(20),
              fontWeight: picked ? "600" : undefined,
            }}
          >
            {block.marker ?? "•"}
          </Text>
          <Text
            numberOfLines={picked ? undefined : PREVIEW_LINES}
            style={{ flex: 1, minWidth: 0, color: colors.foreground, fontSize: fs.content(13.5), lineHeight: fs.content(20) }}
          >
            <InlineRuns text={blockBody(block)} theme={theme} fs={fs} highlighted={picked} />
          </Text>
        </Pressable>
      </IndentWrapper>
    );
  }

  // Plain prose paragraph.
  return (
    <Pressable
      accessibilityRole="checkbox"
      accessibilityState={{ checked: picked }}
      aria-checked={picked}
      onPress={() => onToggle(entry.key)}
      style={({ pressed }) => ({
        position: "relative",
        paddingVertical: 4.5,
        paddingHorizontal: 8,
        paddingLeft: 11,
        borderRadius: 7,
        backgroundColor: picked ? palette.accentSoft : pressed ? palette.pressBg : "transparent",
      })}
    >
      {picked ? <AccentBar color={colors.accent} /> : null}
      <Text
        numberOfLines={picked ? undefined : PREVIEW_LINES}
        style={{ color: colors.foreground, fontSize: fs.content(13.5), lineHeight: fs.content(20) }}
      >
        <InlineRuns text={blockBody(block)} theme={theme} fs={fs} highlighted={picked} />
      </Text>
    </Pressable>
  );
});

/**
 * Sentence-mode highlighter view: keeps paragraph, list indentation, hanging markers, and
 * blockquotes intact while letting the user tap individual sentences to highlight them in place.
 */
const SentenceFlowBlock = memo(function SentenceFlowBlock({
  theme,
  fs,
  palette,
  block,
  sentences,
  selected,
  onToggle,
}: {
  theme: Theme;
  fs: FontScale;
  palette: SheetPalette;
  block: QuoteBlock;
  sentences: readonly Unit[];
  selected: ReadonlySet<string>;
  onToggle(key: string): void;
}) {
  const colors = theme.colors;
  const anyPicked = sentences.some((unit) => selected.has(unit.key));
  const single = sentences.length === 1 ? sentences[0] : null;
  const baseTextStyle =
    block.kind === "quote"
      ? { color: anyPicked ? colors.foreground : colors.foregroundMuted, fontSize: fs.content(13), lineHeight: fs.content(19) }
      : { color: colors.foreground, fontSize: fs.content(13.5), lineHeight: fs.content(20) };

  const flowingText = (
    <Text style={[block.kind === "list" ? { flex: 1, minWidth: 0 } : null, baseTextStyle]}>
      {sentences.map((unit, index) => {
        const picked = selected.has(unit.key);
        return (
          <Fragment key={unit.key}>
            {index > 0 && unit.block.leadingSpace ? " " : null}
            <Text
              accessibilityRole="checkbox"
              accessibilityState={{ checked: picked }}
              onPress={single ? undefined : () => onToggle(unit.key)}
              style={picked ? { backgroundColor: palette.accentHighlight } : undefined}
            >
              <InlineRuns text={blockBody(unit.block)} theme={theme} fs={fs} highlighted={picked} />
            </Text>
          </Fragment>
        );
      })}
    </Text>
  );

  // Single-sentence rows accept taps anywhere on the row so short bullets remain easy to tap.
  const wrapSingle = (children: ReactNode, extraStyle: object) =>
    single ? (
      <Pressable
        accessibilityRole="checkbox"
        accessibilityState={{ checked: anyPicked }}
        aria-checked={anyPicked}
        onPress={() => onToggle(single.key)}
        style={({ pressed }) => [extraStyle, pressed ? { backgroundColor: palette.pressBg } : null]}
      >
        {children}
      </Pressable>
    ) : (
      <View style={extraStyle}>{children}</View>
    );

  if (block.kind === "quote") {
    return wrapSingle(
      <View
        style={{
          paddingLeft: 10,
          borderLeftWidth: 2.5,
          borderLeftColor: anyPicked ? colors.accent : colors.border,
        }}
      >
        {flowingText}
      </View>,
      {
        marginVertical: 3,
        paddingVertical: 7,
        paddingHorizontal: 10,
        borderRadius: 8,
        backgroundColor: colors.surface1,
      },
    );
  }

  if (block.kind === "list") {
    return (
      <IndentWrapper depth={block.depth ?? 0} guideColor={palette.guideColor}>
        {wrapSingle(
          <>
            <Text
              style={{
                minWidth: 15,
                color: anyPicked ? colors.accent : colors.foregroundMuted,
                fontSize: fs.content(13),
                lineHeight: fs.content(20),
                fontWeight: anyPicked ? "600" : undefined,
              }}
            >
              {block.marker ?? "•"}
            </Text>
            {flowingText}
          </>,
          {
            flexDirection: "row",
            alignItems: "flex-start",
            gap: 6,
            paddingVertical: 4,
            paddingHorizontal: 8,
            paddingLeft: 11,
            borderRadius: 7,
          },
        )}
      </IndentWrapper>
    );
  }

  return wrapSingle(flowingText, {
    paddingVertical: 4,
    paddingHorizontal: 8,
    paddingLeft: 11,
    borderRadius: 7,
  });
});

function IndentWrapper({
  depth,
  guideColor,
  children,
}: {
  depth: number;
  guideColor: string;
  children: ReactNode;
}) {
  const clamped = Math.min(Math.max(0, depth), MAX_INDENT_DEPTH);
  if (clamped === 0) return <>{children}</>;
  const guides: number[] = [];
  for (let level = 0; level < clamped; level++) guides.push(level);
  return (
    <View style={{ position: "relative", paddingLeft: clamped * INDENT_STEP }}>
      {guides.map((level) => (
        <View
          key={level}
          pointerEvents="none"
          style={{
            position: "absolute",
            left: level * INDENT_STEP + 14,
            top: -2,
            bottom: -2,
            width: 1,
            backgroundColor: guideColor,
          }}
        />
      ))}
      {children}
    </View>
  );
}

function AccentBar({ color }: { color: string }) {
  return (
    <View
      pointerEvents="none"
      style={{
        position: "absolute",
        left: 2,
        top: 5,
        bottom: 5,
        width: 3,
        borderRadius: 2,
        backgroundColor: color,
      }}
    />
  );
}

function InlineRuns({
  text,
  theme,
  fs,
  highlighted,
}: {
  text: string;
  theme: Theme;
  fs: FontScale;
  highlighted: boolean;
}) {
  const colors = theme.colors;
  const runs = useMemo(() => parseInline(text), [text]);
  return (
    <>
      {runs.map((run, index) => {
        if (run.kind === "bold") {
          return (
            <Text key={index} style={{ fontWeight: "600" }}>
              {run.text}
            </Text>
          );
        }
        if (run.kind === "italic") {
          return (
            <Text key={index} style={{ fontStyle: "italic" }}>
              {run.text}
            </Text>
          );
        }
        if (run.kind === "strike") {
          return (
            <Text key={index} style={{ textDecorationLine: "line-through", color: colors.foregroundMuted }}>
              {run.text}
            </Text>
          );
        }
        if (run.kind === "code") {
          return (
            <Text
              key={index}
              style={{
                fontFamily: "monospace",
                fontSize: fs.code(12),
                backgroundColor: highlighted ? undefined : colors.surface2,
              }}
            >
              {` ${run.text} `}
            </Text>
          );
        }
        return <Fragment key={index}>{run.text}</Fragment>;
      })}
    </>
  );
}

function Segmented<Value extends string>({
  theme,
  value,
  options,
  onChange,
}: {
  theme: Theme;
  value: Value;
  options: readonly { value: Value; label: string }[];
  onChange(value: Value): void;
}) {
  const colors = theme.colors;
  const fs = deriveFontScale(theme.fontSize);
  return (
    <View
      accessibilityRole="radiogroup"
      style={{
        flexDirection: "row",
        padding: 2,
        borderRadius: 8,
        backgroundColor: colors.surface2,
      }}
    >
      {options.map((option) => {
        const active = option.value === value;
        return (
          <Pressable
            key={option.value}
            accessibilityRole="radio"
            accessibilityState={{ checked: active }}
            aria-checked={active}
            onPress={() => onChange(option.value)}
            style={({ pressed }) => ({
              paddingVertical: 3.5,
              paddingHorizontal: 10,
              borderRadius: 6,
              opacity: !active && pressed ? 0.7 : 1,
              backgroundColor: active ? colors.surface0 : "transparent",
            })}
          >
            <Text
              style={{
                color: active ? colors.foreground : colors.foregroundMuted,
                fontSize: fs.ui(12),
                fontWeight: active ? "600" : "500",
              }}
            >
              {option.label}
            </Text>
          </Pressable>
        );
      })}
    </View>
  );
}

function SplitInsertButton({
  theme,
  label,
  menuLabel,
  menuOpen,
  compact,
  disabled,
  onInsert,
  onToggleMenu,
}: {
  theme: Theme;
  label: string;
  menuLabel: string;
  menuOpen: boolean;
  compact?: boolean;
  disabled?: boolean;
  onInsert(): void;
  onToggleMenu(): void;
}) {
  const colors = theme.colors;
  const fs = deriveFontScale(theme.fontSize);
  const dividerColor = withAlpha(colors.accentForeground, 0.28) ?? colors.border;
  return (
    <View
      style={{
        flexDirection: "row",
        alignItems: "stretch",
        borderRadius: compact ? 7 : 8,
        overflow: "hidden",
        flexShrink: 0,
        backgroundColor: colors.accent,
        opacity: disabled ? 0.42 : 1,
      }}
    >
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={label}
        disabled={disabled}
        onPress={onInsert}
        style={({ pressed }) => ({
          flexDirection: "row",
          alignItems: "center",
          paddingVertical: compact ? 5 : 6.5,
          paddingLeft: compact ? 9 : 12,
          paddingRight: compact ? 7 : 10,
          opacity: pressed && !disabled ? 0.8 : 1,
        })}
      >
        <Text style={{ color: colors.accentForeground, fontSize: fs.ui(compact ? 12 : 12.5), fontWeight: "600" }}>{label}</Text>
      </Pressable>
      <View style={{ width: 1, marginVertical: compact ? 4 : 5, backgroundColor: dividerColor }} />
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={menuLabel}
        accessibilityState={{ expanded: menuOpen }}
        disabled={disabled}
        onPress={onToggleMenu}
        style={({ pressed }) => ({
          alignItems: "center",
          justifyContent: "center",
          paddingHorizontal: compact ? 6 : 7,
          opacity: pressed && !disabled ? 0.8 : 1,
        })}
      >
        <Icon name={menuOpen ? "ChevronUp" : "ChevronDown"} size={compact ? 12 : 13} color={colors.accentForeground} />
      </Pressable>
    </View>
  );
}

function SmallButton({
  theme,
  label,
  icon,
  primary,
  disabled,
  onPress,
}: {
  theme: Theme;
  label: string;
  icon?: string;
  primary?: boolean;
  disabled?: boolean;
  onPress(): void;
}) {
  const colors = theme.colors;
  const fs = deriveFontScale(theme.fontSize);
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      disabled={disabled}
      onPress={onPress}
      style={({ pressed }) => ({
        flexDirection: "row",
        alignItems: "center",
        gap: 5,
        paddingVertical: 6.5,
        paddingHorizontal: primary ? 13 : 10,
        borderRadius: 8,
        flexShrink: 0,
        alignSelf: "flex-start",
        opacity: disabled ? 0.42 : pressed ? 0.8 : 1,
        backgroundColor: primary ? colors.accent : colors.surface2,
        borderWidth: primary ? 0 : 1,
        borderColor: withAlpha(colors.foreground, 0.14) ?? colors.border,
      })}
    >
      {icon ? <Icon name={icon} size={12.5} color={primary ? colors.accentForeground : colors.foregroundMuted} /> : null}
      <Text
        style={{
          color: primary ? colors.accentForeground : colors.foreground,
          fontSize: fs.ui(12.5),
          fontWeight: primary ? "600" : "500",
        }}
      >
        {label}
      </Text>
    </Pressable>
  );
}

function NavButton({
  theme,
  palette,
  icon,
  label,
  disabled,
  onPress,
}: {
  theme: Theme;
  palette: SheetPalette;
  icon: "ChevronLeft" | "ChevronRight";
  label: string;
  disabled?: boolean;
  onPress(): void;
}) {
  const colors = theme.colors;
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      hitSlop={6}
      disabled={disabled}
      onPress={onPress}
      style={({ pressed }) => ({
        width: 28,
        height: 26,
        borderRadius: 7,
        alignItems: "center",
        justifyContent: "center",
        flexShrink: 0,
        opacity: disabled ? 0.3 : 1,
        backgroundColor: pressed && !disabled ? palette.pressBg : "transparent",
      })}
    >
      <Icon name={icon} size={15} color={colors.foregroundMuted} />
    </Pressable>
  );
}

function GhostButton({
  theme,
  label,
  disabled,
  onPress,
}: {
  theme: Theme;
  label: string;
  disabled?: boolean;
  onPress(): void;
}) {
  const colors = theme.colors;
  const fs = deriveFontScale(theme.fontSize);
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      hitSlop={6}
      disabled={disabled}
      onPress={onPress}
      style={({ pressed }) => ({
        paddingVertical: 4,
        paddingHorizontal: 5,
        opacity: disabled ? 0.35 : pressed ? 0.65 : 1,
      })}
    >
      <Text style={{ color: colors.foregroundMuted, fontSize: fs.ui(12), fontWeight: "500" }}>{label}</Text>
    </Pressable>
  );
}

function deriveSheetPalette(colors: Theme["colors"]): SheetPalette {
  const surfaceRgb = parseRgb(colors.surface0);
  const dark = surfaceRgb ? 0.299 * surfaceRgb[0] + 0.587 * surfaceRgb[1] + 0.114 * surfaceRgb[2] < 128 : false;
  return {
    accentSoft: withAlpha(colors.accent, dark ? 0.22 : 0.11) ?? colors.surface2,
    accentHighlight: withAlpha(colors.accent, dark ? 0.30 : 0.18) ?? colors.surface2,
    accentBorder: withAlpha(colors.accent, dark ? 0.50 : 0.40) ?? colors.accent,
    accentBadgeBg: withAlpha(colors.accent, dark ? 0.24 : 0.12) ?? colors.surface2,
    pressBg: dark ? "rgba(255, 255, 255, 0.06)" : "rgba(24, 24, 27, 0.05)",
    guideColor: dark ? "rgba(255, 255, 255, 0.15)" : "rgba(24, 24, 27, 0.12)",
    cardBg: colors.surface2,
    cardBorder: dark ? "rgba(255, 255, 255, 0.16)" : "rgba(24, 24, 27, 0.14)",
  };
}

function parseRgb(color: string): [number, number, number] | null {
  const hex = color.trim();
  const short = /^#([0-9a-f]{3})$/i.exec(hex);
  if (short) {
    const [r, g, b] = short[1].split("").map((ch) => parseInt(ch + ch, 16));
    return [r, g, b];
  }
  const full = /^#([0-9a-f]{6})(?:[0-9a-f]{2})?$/i.exec(hex);
  if (full) {
    return [
      parseInt(full[1].slice(0, 2), 16),
      parseInt(full[1].slice(2, 4), 16),
      parseInt(full[1].slice(4, 6), 16),
    ];
  }
  const rgb = /^rgba?\(\s*(\d+(?:\.\d+)?)\s*,\s*(\d+(?:\.\d+)?)\s*,\s*(\d+(?:\.\d+)?)/i.exec(hex);
  if (rgb) return [Number(rgb[1]), Number(rgb[2]), Number(rgb[3])];
  return null;
}

function withAlpha(color: string, alpha: number): string | null {
  const rgb = parseRgb(color);
  return rgb ? `rgba(${rgb[0]}, ${rgb[1]}, ${rgb[2]}, ${alpha})` : null;
}

function errorText(cause: unknown): string {
  return String((cause as Error)?.message ?? cause);
}

function oneLine(text: string): string {
  return text.replace(/\s+/g, " ").trim();
}

function formatTime(timestamp: string): string {
  const date = new Date(timestamp);
  if (Number.isNaN(date.getTime())) return "";
  const pad = (value: number) => String(value).padStart(2, "0");
  const today = new Date();
  const time = `${pad(date.getHours())}:${pad(date.getMinutes())}`;
  return date.toDateString() === today.toDateString() ? time : `${date.getMonth() + 1}/${date.getDate()} ${time}`;
}
