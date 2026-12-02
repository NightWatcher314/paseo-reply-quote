import {
  useComposers,
  usePaseo,
  useSettings,
  useTranslation,
  type PluginButtonContentProps,
} from "@getpaseo/plugin/client";
import { Loading, TextInput, useToast } from "@getpaseo/plugin/client/ui";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Pressable, Text, View } from "react-native";
import { quoteSettings, usableFollowUps } from "../shared/settings";
import { displayText, joinBlocks, splitSentences, type QuoteBlock } from "./blocks";
import { defaultFollowUps, messages } from "./i18n";
import { insertQuote } from "./insert";
import { collectReplies, mergeOlder, type Reply, type ReplyMessage } from "./replies";

const PAGE_LIMIT = 200;
const PREVIEW_LINES = 8;

type Theme = PluginButtonContentProps["theme"];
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

export function QuoteSheet(props: PluginButtonContentProps) {
  if (props.context !== "agent") return null;
  return <QuoteSheetBody {...props} agentId={props.agentId} />;
}

function QuoteSheetBody({ theme, layout, agentId, close }: PluginButtonContentProps & { agentId: string }) {
  const paseo = usePaseo();
  const [composer] = useComposers({ agentId });
  const toast = useToast();
  const { t } = useTranslation(messages);
  const settings = useSettings(quoteSettings);
  const followUps = usableFollowUps(
    (settings.status === "ready" ? settings.values.followUps : undefined) ?? defaultFollowUps(t),
  );
  const [state, setState] = useState<LoadState | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loadingOlder, setLoadingOlder] = useState(false);
  // 0 is the newest reply; larger numbers go back in time.
  const [page, setPage] = useState(0);
  const [granularity, setGranularity] = useState<Granularity>("paragraph");
  const [selected, setSelected] = useState<ReadonlySet<string>>(new Set());
  const [expanded, setExpanded] = useState<ReadonlySet<string>>(new Set());
  const [draft, setDraft] = useState<string | null>(null);
  const alive = useRef(true);
  useEffect(() => () => void (alive.current = false), []);

  const fetchPage = useCallback(
    async (cursor: Cursor | null) => {
      const page = await paseo.agents.ref(agentId).timeline.refetch({
        direction: cursor ? "before" : "tail",
        ...(cursor ? { cursor } : {}),
        limit: PAGE_LIMIT,
        projection: "projected",
        wholeTurns: true,
      });
      if (page.error) throw new Error(page.error);
      return {
        replies: collectReplies(page.entries),
        olderCursor: page.startCursor,
        hasOlder: page.hasOlder,
      };
    },
    [paseo, agentId],
  );

  useEffect(() => {
    fetchPage(null)
      .then((page) => alive.current && setState(page))
      .catch((cause: unknown) => alive.current && setError(errorText(cause)));
  }, [fetchPage]);

  const goOlder = useCallback(async () => {
    if (!state || loadingOlder) return;
    if (page + 1 < state.replies.length) {
      setPage(page + 1);
      return;
    }
    if (!state.hasOlder || !state.olderCursor) return;
    setLoadingOlder(true);
    try {
      const older = await fetchPage(state.olderCursor);
      if (!alive.current) return;
      const replies = mergeOlder(older.replies, state.replies);
      setState({ replies, olderCursor: older.olderCursor, hasOlder: older.hasOlder });
      if (replies.length > state.replies.length) setPage(page + 1);
    } catch (cause) {
      toast.show(t("sheet.loadOlderFailed", { error: errorText(cause) }), { variant: "error" });
    } finally {
      if (alive.current) setLoadingOlder(false);
    }
  }, [state, page, loadingOlder, fetchPage, toast, t]);

  // Every message's pickable units in both granularities, keyed by message.
  const units = useMemo(() => {
    const byMessage = new Map<string, { paragraph: Unit[]; sentence: Unit[] }>();
    for (const reply of state?.replies ?? []) {
      for (const message of [...reply.steps, reply.final]) {
        const paragraph: Unit[] = [];
        const sentence: Unit[] = [];
        message.blocks.forEach((block, index) => {
          const key = `${message.key}:${index}`;
          paragraph.push({ key, paragraph: key, block });
          const parts = splitSentences(block, key);
          if (parts.length === 1) sentence.push({ key, paragraph: key, block });
          else parts.forEach((part, at) => sentence.push({ key: `${key}.${at}`, paragraph: key, block: part }));
        });
        byMessage.set(message.key, { paragraph, sentence });
      }
    }
    return byMessage;
  }, [state]);
  const unitsOf = useCallback(
    (message: ReplyMessage, level: Granularity = granularity) => units.get(message.key)?.[level] ?? [],
    [units, granularity],
  );

  const selectedBlocks = useMemo(() => {
    const picked: QuoteBlock[] = [];
    for (const reply of state?.replies ?? []) {
      for (const message of [...reply.steps, reply.final]) {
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

  /** Switching keeps what was picked: a paragraph becomes all its sentences, a sentence its paragraph. */
  const switchGranularity = useCallback(
    (level: Granularity) => {
      if (level === granularity) return;
      setSelected((current) => {
        const next = new Set<string>();
        for (const byLevel of units.values()) {
          const from = byLevel[granularity];
          const to = byLevel[level];
          const paragraphs = new Set(from.filter((unit) => current.has(unit.key)).map((unit) => unit.paragraph));
          for (const unit of to) if (paragraphs.has(unit.paragraph)) next.add(unit.key);
        }
        return next;
      });
      setGranularity(level);
    },
    [granularity, units],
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

  const colors = theme.colors;
  const count = selectedBlocks.length;
  const canInsert = draft !== null ? !!draft.trim() : count > 0;
  const width = layout.compact ? undefined : 460;

  const actions = (
    <View style={{ flexDirection: "row", alignItems: "center", gap: 8, paddingVertical: 6 }}>
      <Text style={{ flex: 1, color: colors.foregroundMuted, fontSize: 13 }}>
        {draft !== null
          ? t("sheet.editing")
          : granularity === "sentence"
            ? count
              ? t("sheet.pickedSentences", { count })
              : t("sheet.pickSentences")
            : count
              ? t("sheet.pickedParagraphs", { count })
              : t("sheet.pickParagraphs")}
      </Text>
      {draft === null ? (
        <SmallButton theme={theme} label={t("sheet.edit")} disabled={!count} onPress={() => setDraft(joinBlocks(selectedBlocks))} />
      ) : (
        <SmallButton theme={theme} label={t("sheet.back")} onPress={() => setDraft(null)} />
      )}
      <SmallButton theme={theme} label={t("sheet.insert")} primary disabled={!canInsert} onPress={() => void insert()} />
    </View>
  );

  const followUpRow = followUps.length ? (
    <View style={{ flexDirection: "row", flexWrap: "wrap", alignItems: "center", gap: 6, paddingVertical: 6 }}>
      <Text style={{ color: colors.foregroundMuted, fontSize: 12 }}>{t("sheet.followUpPrefix")}</Text>
      {followUps.map((followUp) => (
        <SmallButton
          key={followUp.label}
          theme={theme}
          label={followUp.label}
          disabled={!canInsert}
          onPress={() => void insert(followUp.text)}
        />
      ))}
    </View>
  ) : null;

  if (error) {
    return <Text style={{ color: colors.statusDanger, padding: 4 }}>{t("sheet.loadFailed", { error })}</Text>;
  }
  if (!state) return <Loading />;

  if (draft !== null) {
    return (
      <View style={{ minWidth: width }}>
        {actions}
        <TextInput
          value={draft}
          onChangeText={setDraft}
          multiline
          autoFocus
          textAlignVertical="top"
          style={{
            minHeight: 200,
            color: colors.foreground,
            backgroundColor: colors.surface1,
            borderColor: colors.border,
            borderWidth: 1,
            borderRadius: 8,
            padding: 10,
            fontSize: 14,
          }}
        />
        {followUpRow}
      </View>
    );
  }

  if (!state.replies.length) {
    return <Text style={{ color: colors.foregroundMuted, padding: 4 }}>{t("sheet.empty")}</Text>;
  }

  const reply = state.replies[state.replies.length - 1 - page];
  if (!reply) return null;
  const stepsOpen = expanded.has(reply.key);
  const visibleMessages = stepsOpen ? [reply.final, ...reply.steps] : [reply.final];
  const visibleUnits = visibleMessages.flatMap((message) => unitsOf(message));
  const allPicked = visibleUnits.length > 0 && visibleUnits.every((unit) => selected.has(unit.key));

  const renderUnits = (message: ReplyMessage) =>
    unitsOf(message).map((unit) => (
      <BlockRow
        key={unit.key}
        theme={theme}
        block={unit.block}
        selected={selected.has(unit.key)}
        onPress={() => toggle(unit.key)}
      />
    ));

  const canGoOlder = page + 1 < state.replies.length || state.hasOlder;
  const nav = (
    <View style={{ flexDirection: "row", alignItems: "center", gap: 8, paddingVertical: 6 }}>
      <SmallButton
        theme={theme}
        label={loadingOlder ? t("sheet.loading") : t("sheet.older")}
        disabled={!canGoOlder || loadingOlder}
        onPress={() => void goOlder()}
      />
      <View style={{ flex: 1, alignItems: "center" }}>
        <Text style={{ color: colors.foregroundMuted, fontSize: 12 }}>
          {page === 0 ? t("sheet.latest") : t("sheet.turnsBack", { count: page })} · {formatTime(reply.timestamp)}
        </Text>
        {reply.question ? (
          <Text numberOfLines={1} style={{ color: colors.foregroundMuted, fontSize: 12, maxWidth: "100%" }}>
            {t("sheet.youAsked", { question: oneLine(reply.question) })}
          </Text>
        ) : null}
      </View>
      <SmallButton theme={theme} label={t("sheet.newer")} disabled={page === 0} onPress={() => setPage(page - 1)} />
    </View>
  );

  const tools = (
    <View style={{ flexDirection: "row", alignItems: "center", gap: 8, paddingVertical: 4 }}>
      <Segmented
        theme={theme}
        value={granularity}
        options={[
          { value: "paragraph", label: t("sheet.paragraphs") },
          { value: "sentence", label: t("sheet.sentences") },
        ]}
        onChange={switchGranularity}
      />
      <View style={{ flex: 1 }} />
      <SmallButton
        theme={theme}
        label={allPicked ? t("sheet.clearTurn") : t("sheet.selectTurn")}
        onPress={() =>
          setSelected((current) => {
            const next = new Set(current);
            for (const unit of visibleUnits) {
              if (allPicked) next.delete(unit.key);
              else next.add(unit.key);
            }
            return next;
          })
        }
      />
      <SmallButton theme={theme} label={t("sheet.clear")} disabled={!count} onPress={() => setSelected(new Set())} />
    </View>
  );

  return (
    <View style={{ minWidth: width, maxWidth: layout.compact ? undefined : 600 }}>
      {actions}
      {tools}
      {nav}
      <View style={{ marginTop: 4 }}>
        {renderUnits(reply.final)}
        {reply.steps.length ? (
          <Pressable
            accessibilityRole="button"
            accessibilityState={{ expanded: stepsOpen }}
            onPress={() => toggleExpanded(reply.key)}
            style={{ paddingVertical: 8 }}
          >
            <Text style={{ color: colors.foregroundMuted, fontSize: 12 }}>
              {stepsOpen ? t("sheet.hideSteps") : t("sheet.showSteps", { count: reply.steps.length })}
            </Text>
          </Pressable>
        ) : null}
        {stepsOpen ? (
          <View style={{ marginTop: 4, paddingLeft: 8, borderLeftWidth: 2, borderLeftColor: colors.border }}>
            {reply.steps.map((message) => (
              <View key={message.key}>{renderUnits(message)}</View>
            ))}
          </View>
        ) : null}
      </View>
      {nav}
      {actions}
      {followUpRow}
    </View>
  );
}

function BlockRow({
  theme,
  block,
  selected,
  onPress,
}: {
  theme: Theme;
  block: QuoteBlock;
  selected: boolean;
  onPress(): void;
}) {
  const colors = theme.colors;
  const mono = block.kind === "code" || block.kind === "table";
  return (
    <Pressable
      accessibilityRole="checkbox"
      accessibilityState={{ checked: selected }}
      aria-checked={selected}
      onPress={onPress}
      style={{
        flexDirection: "row",
        gap: 8,
        paddingVertical: 8,
        paddingHorizontal: 10,
        marginBottom: 6,
        borderRadius: 8,
        borderWidth: 1,
        borderColor: selected ? colors.accent : colors.border,
        backgroundColor: selected ? colors.surface2 : colors.surface1,
      }}
    >
      <View
        style={{
          width: 18,
          height: 18,
          marginTop: 1,
          borderRadius: 9,
          borderWidth: 1.5,
          borderColor: selected ? colors.accent : colors.foregroundMuted,
          backgroundColor: selected ? colors.accent : "transparent",
          alignItems: "center",
          justifyContent: "center",
        }}
      >
        {selected ? <Text style={{ color: colors.accentForeground, fontSize: 11, lineHeight: 13 }}>✓</Text> : null}
      </View>
      <Text
        // A picked block shows in full, so what goes into the quote can be read before inserting.
        numberOfLines={selected ? undefined : PREVIEW_LINES}
        style={{
          flex: 1,
          color: colors.foreground,
          fontSize: mono ? 12 : 14,
          lineHeight: mono ? 17 : 20,
          fontFamily: mono ? "monospace" : undefined,
          fontWeight: block.kind === "heading" ? "600" : undefined,
        }}
      >
        {displayText(block)}
      </Text>
    </Pressable>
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
  return (
    <View
      accessibilityRole="radiogroup"
      style={{ flexDirection: "row", borderRadius: 8, borderWidth: 1, borderColor: colors.border, overflow: "hidden" }}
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
            style={{ paddingVertical: 7, paddingHorizontal: 12, backgroundColor: active ? colors.accent : colors.surface1 }}
          >
            <Text style={{ color: active ? colors.accentForeground : colors.foreground, fontSize: 13, fontWeight: "500" }}>
              {option.label}
            </Text>
          </Pressable>
        );
      })}
    </View>
  );
}

function SmallButton({
  theme,
  label,
  primary,
  disabled,
  onPress,
}: {
  theme: Theme;
  label: string;
  primary?: boolean;
  disabled?: boolean;
  onPress(): void;
}) {
  const colors = theme.colors;
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      disabled={disabled}
      onPress={onPress}
      style={{
        paddingVertical: 7,
        paddingHorizontal: 12,
        borderRadius: 8,
        alignSelf: "flex-start",
        opacity: disabled ? 0.45 : 1,
        backgroundColor: primary ? colors.accent : colors.surface2,
        borderWidth: primary ? 0 : 1,
        borderColor: colors.border,
      }}
    >
      <Text style={{ color: primary ? colors.accentForeground : colors.foreground, fontSize: 13, fontWeight: "500" }}>
        {label}
      </Text>
    </Pressable>
  );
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
