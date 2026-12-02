import { useComposers, usePaseo, type PluginButtonContentProps } from "@getpaseo/plugin/client";
import { Loading, TextInput, useToast } from "@getpaseo/plugin/client/ui";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Pressable, Text, View } from "react-native";
import { joinBlocks, type QuoteBlock } from "./blocks";
import { insertQuote } from "./insert";
import { collectReplies, mergeOlder, type Reply, type ReplyMessage } from "./replies";

const PAGE_LIMIT = 200;
const PREVIEW_LINES = 8;

type TimelinePage = Awaited<ReturnType<ReturnType<ReturnType<typeof usePaseo>["agents"]["ref"]>["timeline"]["refetch"]>>;
type Cursor = NonNullable<TimelinePage["startCursor"]>;

interface LoadState {
  replies: Reply[];
  olderCursor: Cursor | null;
  hasOlder: boolean;
}

export function QuoteSheet(props: PluginButtonContentProps) {
  if (props.context !== "agent") return null;
  return <QuoteSheetBody {...props} agentId={props.agentId} />;
}

function QuoteSheetBody({ theme, layout, agentId, close }: PluginButtonContentProps & { agentId: string }) {
  const paseo = usePaseo();
  const [composer] = useComposers({ agentId });
  const toast = useToast();
  const [state, setState] = useState<LoadState | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loadingOlder, setLoadingOlder] = useState(false);
  // 0 is the newest reply; larger numbers go back in time.
  const [page, setPage] = useState(0);
  const [selected, setSelected] = useState<ReadonlySet<string>>(new Set());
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
      .catch((cause: unknown) => alive.current && setError(String((cause as Error)?.message ?? cause)));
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
      toast.show(`加载失败：${String((cause as Error)?.message ?? cause)}`, { variant: "error" });
    } finally {
      if (alive.current) setLoadingOlder(false);
    }
  }, [state, page, loadingOlder, fetchPage, toast]);

  const reply = state?.replies[state.replies.length - 1 - page] ?? null;

  const selectedBlocks = useMemo(() => {
    if (!state) return [] as QuoteBlock[];
    const picked: QuoteBlock[] = [];
    for (const reply of state.replies) {
      for (const message of [...reply.steps, reply.final]) {
        message.blocks.forEach((block, index) => {
          if (selected.has(blockKey(message, index))) picked.push(block);
        });
      }
    }
    return picked;
  }, [state, selected]);

  const [expanded, setExpanded] = useState<ReadonlySet<string>>(new Set());
  const toggleExpanded = useCallback((key: string) => {
    setExpanded((current) => {
      const next = new Set(current);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      return next;
    });
  }, []);

  const toggle = useCallback((key: string) => {
    setSelected((current) => {
      const next = new Set(current);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      return next;
    });
  }, []);

  const insert = useCallback(async () => {
    const text = draft ?? joinBlocks(selectedBlocks);
    if (!text.trim()) return;
    if (!composer) {
      toast.show("找不到这个 Agent 的输入框", { variant: "error" });
      return;
    }
    close();
    await insertQuote(composer, text);
  }, [draft, selectedBlocks, composer, close, toast]);

  const colors = theme.colors;
  const count = selectedBlocks.length;
  const canInsert = draft !== null ? !!draft.trim() : count > 0;

  const actions = (
    <View style={{ flexDirection: "row", alignItems: "center", gap: 8, paddingVertical: 6 }}>
      <Text style={{ flex: 1, color: colors.foregroundMuted, fontSize: 13 }}>
        {draft !== null ? "编辑引用内容" : count ? `已选 ${count} 段` : "点选要引用的段落"}
      </Text>
      {draft === null ? (
        <SmallButton theme={theme} label="编辑" disabled={!count} onPress={() => setDraft(joinBlocks(selectedBlocks))} />
      ) : (
        <SmallButton theme={theme} label="返回" onPress={() => setDraft(null)} />
      )}
      <SmallButton theme={theme} label="插入引用" primary disabled={!canInsert} onPress={insert} />
    </View>
  );

  if (error) {
    return <Text style={{ color: colors.statusDanger, padding: 4 }}>读取回复失败：{error}</Text>;
  }
  if (!state) return <Loading />;

  if (draft !== null) {
    return (
      <View style={{ minWidth: layout.compact ? undefined : 420 }}>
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
      </View>
    );
  }

  if (!state.replies.length) {
    return <Text style={{ color: colors.foregroundMuted, padding: 4 }}>这个 Agent 还没有可引用的回复。</Text>;
  }

  const renderBlocks = (message: ReplyMessage) =>
    message.blocks.map((block, index) => {
      const key = blockKey(message, index);
      return <BlockRow key={key} theme={theme} block={block} selected={selected.has(key)} onPress={() => toggle(key)} />;
    });

  if (!reply) return null;
  const canGoOlder = page + 1 < state.replies.length || state.hasOlder;
  const nav = (
    <View style={{ flexDirection: "row", alignItems: "center", gap: 8, paddingVertical: 6 }}>
      <SmallButton theme={theme} label={loadingOlder ? "加载中…" : "‹ 更早"} disabled={!canGoOlder || loadingOlder} onPress={goOlder} />
      <Text style={{ flex: 1, textAlign: "center", color: colors.foregroundMuted, fontSize: 12 }}>
        {page === 0 ? "最新回复" : `往前第 ${page} 轮`} · {formatTime(reply.timestamp)}
      </Text>
      <SmallButton theme={theme} label="更新 ›" disabled={page === 0} onPress={() => setPage(page - 1)} />
    </View>
  );

  return (
    <View style={{ minWidth: layout.compact ? undefined : 420, maxWidth: layout.compact ? undefined : 560 }}>
      {actions}
      {nav}
      <View style={{ marginTop: 4 }}>
        {renderBlocks(reply.final)}
        {reply.steps.length ? (
          <Pressable
            accessibilityRole="button"
            accessibilityState={{ expanded: expanded.has(reply.key) }}
            onPress={() => toggleExpanded(reply.key)}
            style={{ paddingVertical: 4 }}
          >
            <Text style={{ color: colors.foregroundMuted, fontSize: 12 }}>
              {expanded.has(reply.key) ? "▾ 收起" : "▸ 展开"}本轮过程消息（{reply.steps.length} 条）
            </Text>
          </Pressable>
        ) : null}
        {expanded.has(reply.key) ? (
          <View style={{ marginTop: 4, paddingLeft: 8, borderLeftWidth: 2, borderLeftColor: colors.border }}>
            {reply.steps.map((message) => (
              <View key={message.key}>{renderBlocks(message)}</View>
            ))}
          </View>
        ) : null}
      </View>
      {nav}
      {actions}
    </View>
  );
}

function BlockRow({
  theme,
  block,
  selected,
  onPress,
}: {
  theme: PluginButtonContentProps["theme"];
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
        numberOfLines={PREVIEW_LINES}
        style={{
          flex: 1,
          color: colors.foreground,
          fontSize: mono ? 12 : 14,
          lineHeight: mono ? 17 : 20,
          fontFamily: mono ? "monospace" : undefined,
          fontWeight: block.kind === "heading" ? "600" : undefined,
        }}
      >
        {block.text}
      </Text>
    </Pressable>
  );
}

function SmallButton({
  theme,
  label,
  primary,
  disabled,
  onPress,
}: {
  theme: PluginButtonContentProps["theme"];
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

function blockKey(message: ReplyMessage, index: number): string {
  return `${message.key}:${index}`;
}

function formatTime(timestamp: string): string {
  const date = new Date(timestamp);
  if (Number.isNaN(date.getTime())) return "";
  const pad = (value: number) => String(value).padStart(2, "0");
  const today = new Date();
  const time = `${pad(date.getHours())}:${pad(date.getMinutes())}`;
  return date.toDateString() === today.toDateString() ? time : `${date.getMonth() + 1}/${date.getDate()} ${time}`;
}
