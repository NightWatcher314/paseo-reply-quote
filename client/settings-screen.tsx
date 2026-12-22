import { useSettings, useTranslation, type PluginSurfaceProps } from "@getpaseo/plugin/client";
import {
  Icon,
  Loading,
  SettingsAction,
  SettingsCard,
  SettingsSection,
  SettingsSwitch,
  TextInput,
  useToast,
} from "@getpaseo/plugin/client/ui";
import { useEffect, useMemo, useState } from "react";
import { Pressable, Text, View } from "react-native";
import {
  DEFAULT_SHORTCUTS,
  MAX_FOLLOW_UPS,
  normalizeShortcutKey,
  quoteSettings,
  resolveDesktopEntry,
  resolveShortcuts,
  resolveTurnQuoteButton,
  type DesktopEntry,
  type FollowUp,
  type ShortcutsConfig,
} from "../shared/settings";
import { defaultFollowUps, messages, phraseTemplates } from "./i18n";
import { deriveFontScale, type FontScale } from "./sheet-host";

export interface AppliedSettings {
  readonly followUps: readonly FollowUp[];
  readonly desktopEntry: DesktopEntry;
  readonly turnQuoteButton: boolean;
  readonly shortcuts: ShortcutsConfig;
}

export interface FollowUpSettingsProps extends PluginSurfaceProps {
  onSettingsApplied?(applied: AppliedSettings): void;
}

interface Draft {
  /** The revision the draft was opened from; a save against a newer one is rejected. */
  readonly revision: string;
  readonly followUps: readonly FollowUp[];
  readonly desktopEntry: DesktopEntry;
  readonly turnQuoteButton: boolean;
  readonly shortcuts: ShortcutsConfig;
}

type SettingsTab = "phrases" | "desktop";
type PreviewTarget = "quote" | number;
type Colors = PluginSurfaceProps["theme"]["colors"];

/** Settings → Plugins → Reply Quote: tabbed phrase studio + desktop entry & shortcut controls. */
export function FollowUpSettings({ theme, onSettingsApplied }: FollowUpSettingsProps) {
  const { t } = useTranslation(messages);
  const fs = useMemo(() => deriveFontScale(theme.fontSize), [theme.fontSize]);
  const toast = useToast();
  const settings = useSettings(quoteSettings);
  const [tab, setTab] = useState<SettingsTab>("phrases");
  const [draft, setDraft] = useState<Draft | null>(null);
  const [expandedIndex, setExpandedIndex] = useState<number | null>(null);
  const [previewTarget, setPreviewTarget] = useState<PreviewTarget>(0);
  const [saved, setSaved] = useState(false);

  useEffect(() => {
    if (settings.status !== "ready") return;
    if (draft === null) {
      const initialFollowUps = settings.values.followUps ?? defaultFollowUps(t);
      setDraft({
        revision: settings.revision,
        followUps: initialFollowUps,
        desktopEntry: resolveDesktopEntry(settings.values),
        turnQuoteButton: resolveTurnQuoteButton(settings.values),
        shortcuts: resolveShortcuts(settings.values.shortcuts),
      });
      setPreviewTarget(initialFollowUps.length > 0 ? 0 : "quote");
    }
  }, [settings, draft, t]);

  const colors = theme.colors;

  if (settings.status === "loading") return <Loading />;
  if (settings.status === "error") {
    return <Text style={{ color: colors.statusDanger }}>{t("settings.readFailed", { error: String(settings.error) })}</Text>;
  }
  if (settings.status === "invalid") {
    return (
      <SettingsSection title={t("settings.title")}>
        <SettingsCard>
          <SettingsAction
            label={t("settings.invalid")}
            hint={String(settings.error)}
            actionLabel={t("settings.restore")}
            onPress={() =>
              void settings.reset().then((ok) => {
                if (ok) {
                  onSettingsApplied?.({
                    followUps: defaultFollowUps(t),
                    desktopEntry: "none",
                    turnQuoteButton: true,
                    shortcuts: DEFAULT_SHORTCUTS,
                  });
                }
                setDraft(null);
              })
            }
          />
        </SettingsCard>
      </SettingsSection>
    );
  }
  if (!draft) return <Loading />;

  const updateFollowUp = (index: number, patch: Partial<FollowUp>) => {
    setSaved(false);
    setDraft({
      ...draft,
      followUps: draft.followUps.map((followUp, at) => (at === index ? { ...followUp, ...patch } : followUp)),
    });
  };

  const moveFollowUp = (index: number, delta: -1 | 1) => {
    const target = index + delta;
    if (target < 0 || target >= draft.followUps.length) return;
    setSaved(false);
    const next = [...draft.followUps];
    const [moved] = next.splice(index, 1);
    next.splice(target, 0, moved);
    setDraft({ ...draft, followUps: next });
    if (expandedIndex === index) setExpandedIndex(target);
    else if (expandedIndex === target) setExpandedIndex(index);
    if (previewTarget === index) setPreviewTarget(target);
    else if (previewTarget === target) setPreviewTarget(index);
  };

  const removeFollowUp = (index: number) => {
    setSaved(false);
    const next = draft.followUps.filter((_, at) => at !== index);
    setDraft({ ...draft, followUps: next });
    if (expandedIndex === index) setExpandedIndex(null);
    else if (expandedIndex !== null && expandedIndex > index) setExpandedIndex(expandedIndex - 1);
    if (previewTarget === index) setPreviewTarget(next.length > 0 ? Math.min(index, next.length - 1) : "quote");
    else if (typeof previewTarget === "number" && previewTarget > index) setPreviewTarget(previewTarget - 1);
  };

  const addFollowUp = (initial: FollowUp = { label: "", text: "" }, openEditor = true) => {
    if (draft.followUps.length >= MAX_FOLLOW_UPS) return;
    setSaved(false);
    const nextIndex = draft.followUps.length;
    setDraft({ ...draft, followUps: [...draft.followUps, initial] });
    if (openEditor) setExpandedIndex(nextIndex);
    setPreviewTarget(nextIndex);
  };

  const setDesktopEntry = (desktopEntry: DesktopEntry) => {
    setSaved(false);
    setDraft({ ...draft, desktopEntry });
  };

  const updateShortcuts = (patch: Partial<ShortcutsConfig>) => {
    setSaved(false);
    setDraft({ ...draft, shortcuts: { ...draft.shortcuts, ...patch } });
  };

  const restoreDefaults = () => {
    setSaved(false);
    if (tab === "desktop") {
      setDraft({
        ...draft,
        desktopEntry: "none",
        turnQuoteButton: true,
        shortcuts: { ...DEFAULT_SHORTCUTS },
      });
    } else {
      const defaults = defaultFollowUps(t);
      setDraft({ ...draft, followUps: defaults });
      setExpandedIndex(null);
      setPreviewTarget(defaults.length > 0 ? 0 : "quote");
    }
  };

  const currentFollowUps = settings.values.followUps ?? defaultFollowUps(t);
  const currentDesktopEntry = resolveDesktopEntry(settings.values);
  const currentTurnQuoteButton = resolveTurnQuoteButton(settings.values);
  const currentShortcuts = resolveShortcuts(settings.values.shortcuts);

  const normalizedFollowUps = draft.followUps.map((f) => ({ label: f.label.trim(), text: f.text.trim() }));
  const normalizedShortcuts = resolveShortcuts(draft.shortcuts);
  const incomplete = normalizedFollowUps.some((f) => !f.label || !f.text);
  const keyConflict =
    normalizedShortcuts.enabled &&
    !!normalizedShortcuts.quoteKey &&
    !!normalizedShortcuts.copyKey &&
    normalizedShortcuts.quoteKey === normalizedShortcuts.copyKey;
  const hasValidationError = incomplete || keyConflict;

  const dirty =
    JSON.stringify(normalizedFollowUps) !== JSON.stringify(currentFollowUps) ||
    draft.desktopEntry !== currentDesktopEntry ||
    draft.turnQuoteButton !== currentTurnQuoteButton ||
    JSON.stringify(normalizedShortcuts) !== JSON.stringify(currentShortcuts);

  const save = async () => {
    if (hasValidationError) return;
    const ok = await settings.save(
      {
        ...settings.values,
        followUps: normalizedFollowUps,
        showPillOnDesktop: draft.desktopEntry === "pill",
        desktopEntry: draft.desktopEntry,
        turnQuoteButton: draft.turnQuoteButton,
        shortcuts: normalizedShortcuts,
      },
      draft.revision,
    );
    if (ok) {
      onSettingsApplied?.({
        followUps: normalizedFollowUps,
        desktopEntry: draft.desktopEntry,
        turnQuoteButton: draft.turnQuoteButton,
        shortcuts: normalizedShortcuts,
      });
      setDraft(null);
      setExpandedIndex(null);
      setSaved(true);
      toast.show(t("settings.saved"));
    }
  };

  const discard = () => {
    setSaved(false);
    setExpandedIndex(null);
    setDraft(null);
  };

  const atLimit = draft.followUps.length >= MAX_FOLLOW_UPS;
  const accentTint = withAlpha(colors.accent, 0.12);
  const accentBorder = withAlpha(colors.accent, 0.36);
  const dangerTint = withAlpha(colors.statusDanger, 0.12);
  const templates = phraseTemplates(t);

  const activePreviewPhrase =
    typeof previewTarget === "number" ? draft.followUps[previewTarget] ?? null : null;

  const quoteKeyBadge =
    normalizedShortcuts.enabled && normalizedShortcuts.quoteKey
      ? normalizedShortcuts.quoteKey.toUpperCase()
      : undefined;
  const copyKeyBadge =
    normalizedShortcuts.enabled &&
    normalizedShortcuts.copyKey &&
    normalizedShortcuts.copyKey !== normalizedShortcuts.quoteKey
      ? normalizedShortcuts.copyKey.toUpperCase()
      : undefined;

  const floatingBarPreview = (
    <View
      style={{
        flexDirection: "row",
        flexWrap: "wrap",
        alignItems: "center",
        gap: 4,
        padding: 4,
        borderRadius: 9,
        borderWidth: 1,
        borderColor: colors.border,
        backgroundColor: colors.surface0,
        alignSelf: "flex-start",
      }}
    >
      <PreviewBarPill
        colors={colors}
        fs={fs}
        accentTint={accentTint}
        accentBorder={accentBorder}
        label={t("bar.quote")}
        shortcut={quoteKeyBadge}
        active={previewTarget === "quote"}
        onPress={() => setPreviewTarget("quote")}
      />
      <PreviewBarPill
        colors={colors}
        fs={fs}
        accentTint={accentTint}
        accentBorder={accentBorder}
        label={t("bar.copy")}
        shortcut={copyKeyBadge}
        active={false}
        disabled
      />
      {draft.followUps.length > 0 ? (
        <View style={{ width: 1, height: 16, backgroundColor: colors.border, marginHorizontal: 2 }} />
      ) : null}
      {draft.followUps.map((followUp, index) => (
        <PreviewBarPill
          key={`preview-${index}`}
          colors={colors}
          fs={fs}
          accentTint={accentTint}
          accentBorder={accentBorder}
          label={followUp.label.trim() || t("settings.untitled")}
          shortcut={normalizedShortcuts.enabled && normalizedShortcuts.phraseDigits ? String(index + 1) : undefined}
          active={previewTarget === index}
          onPress={() => setPreviewTarget(index)}
        />
      ))}
    </View>
  );

  const shortcutsModified =
    normalizedShortcuts.enabled !== DEFAULT_SHORTCUTS.enabled ||
    normalizedShortcuts.quoteKey !== DEFAULT_SHORTCUTS.quoteKey ||
    normalizedShortcuts.copyKey !== DEFAULT_SHORTCUTS.copyKey ||
    normalizedShortcuts.phraseDigits !== DEFAULT_SHORTCUTS.phraseDigits;

  return (
    <View style={{ gap: 14 }}>
      {/* Top tab switcher */}
      <View
        accessibilityRole="tablist"
        style={{
          flexDirection: "row",
          padding: 3,
          borderRadius: 10,
          backgroundColor: colors.surface2,
          gap: 3,
        }}
      >
        <TabButton
          colors={colors}
          fs={fs}
          icon="MessageSquareQuote"
          label={t("settings.tabPhrases")}
          badge={`${draft.followUps.length}/${MAX_FOLLOW_UPS}`}
          active={tab === "phrases"}
          onPress={() => setTab("phrases")}
        />
        <TabButton
          colors={colors}
          fs={fs}
          icon="Keyboard"
          label={t("settings.tabDesktop")}
          active={tab === "desktop"}
          onPress={() => setTab("desktop")}
        />
      </View>

      {tab === "phrases" ? (
        <>
          {/* Interactive live preview */}
          <SettingsSection title={t("settings.previewTitle")}>
            <View
              style={{
                borderRadius: 12,
                borderWidth: 1,
                borderColor: colors.border,
                backgroundColor: colors.surface1,
                padding: 12,
                gap: 10,
              }}
            >
              {floatingBarPreview}

              {/* Highlighted sample excerpt */}
              <View
                style={{
                  paddingVertical: 6,
                  paddingHorizontal: 9,
                  borderRadius: 7,
                  backgroundColor: accentTint,
                  borderLeftWidth: 2.5,
                  borderLeftColor: colors.accent,
                }}
              >
                <Text style={{ color: colors.foreground, fontSize: fs.content(12.5), lineHeight: fs.content(18) }}>
                  {t("settings.previewSample")}
                </Text>
              </View>

              {/* Simulated composer result */}
              <View
                style={{
                  borderRadius: 9,
                  borderWidth: 1,
                  borderColor: colors.border,
                  backgroundColor: colors.surface0,
                  padding: 10,
                  gap: 6,
                }}
              >
                <Text style={{ color: colors.foregroundMuted, fontSize: fs.code(12), lineHeight: fs.code(17), fontFamily: "monospace" }}>
                  {`> ${t("settings.previewSample")}`}
                </Text>
                <View style={{ flexDirection: "row", alignItems: "center", flexWrap: "wrap" }}>
                  <Text style={{ color: colors.foreground, fontSize: fs.content(12.5), lineHeight: fs.content(18) }}>
                    {activePreviewPhrase ? activePreviewPhrase.text.trim() || t("settings.textPlaceholder") : ""}
                  </Text>
                  <View
                    style={{
                      width: 2,
                      height: 15,
                      borderRadius: 1,
                      backgroundColor: colors.accent,
                      marginLeft: activePreviewPhrase ? 2 : 0,
                    }}
                  />
                </View>
              </View>

              <Text style={{ color: colors.foregroundMuted, fontSize: fs.ui(11.5) }}>{t("settings.previewHint")}</Text>
            </View>
          </SettingsSection>

          {/* Interactive phrase list studio */}
          <SettingsSection
            title={t("settings.phrasesHeader", { count: draft.followUps.length, max: MAX_FOLLOW_UPS })}
            trailing={
              <Pressable
                accessibilityRole="button"
                disabled={atLimit}
                onPress={() => addFollowUp()}
                style={({ pressed }) => ({
                  flexDirection: "row",
                  alignItems: "center",
                  gap: 4,
                  paddingVertical: 4,
                  paddingHorizontal: 10,
                  borderRadius: 999,
                  backgroundColor: atLimit ? colors.surface1 : pressed ? accentBorder : accentTint,
                  opacity: atLimit ? 0.45 : 1,
                })}
              >
                <Icon name="Plus" size={13} color={atLimit ? colors.foregroundMuted : colors.accent} />
                <Text style={{ color: atLimit ? colors.foregroundMuted : colors.accent, fontSize: fs.ui(12), fontWeight: "600" }}>
                  {t("settings.addPhrase")}
                </Text>
              </Pressable>
            }
          >
            <View style={{ gap: 8 }}>
              <Text style={{ color: colors.foregroundMuted, fontSize: fs.ui(12.5), lineHeight: 18 }}>{t("settings.intro")}</Text>

              {draft.followUps.length === 0 ? (
                <View
                  style={{
                    borderRadius: 12,
                    borderWidth: 1,
                    borderStyle: "dashed",
                    borderColor: colors.border,
                    paddingVertical: 20,
                    paddingHorizontal: 14,
                    alignItems: "center",
                  }}
                >
                  <Text style={{ color: colors.foregroundMuted, fontSize: fs.ui(12.5), textAlign: "center" }}>
                    {t("settings.emptyPhrases")}
                  </Text>
                </View>
              ) : (
                draft.followUps.map((followUp, index) => {
                  const isOpen = expandedIndex === index;
                  const isPreviewed = previewTarget === index;
                  const isIncomplete = !followUp.label.trim() || !followUp.text.trim();
                  const showDigit = normalizedShortcuts.enabled && normalizedShortcuts.phraseDigits;
                  return (
                    <View
                      key={`phrase-${index}`}
                      style={{
                        borderRadius: 12,
                        borderWidth: 1,
                        borderColor: isIncomplete
                          ? colors.statusDanger
                          : isOpen || isPreviewed
                            ? accentBorder
                            : colors.border,
                        backgroundColor: colors.surface1,
                        overflow: "hidden",
                      }}
                    >
                      <Pressable
                        accessibilityRole="button"
                        accessibilityState={{ expanded: isOpen }}
                        onPress={() => {
                          setExpandedIndex(isOpen ? null : index);
                          setPreviewTarget(index);
                        }}
                        style={({ pressed }) => ({
                          flexDirection: "row",
                          alignItems: "center",
                          gap: 10,
                          paddingVertical: 10,
                          paddingHorizontal: 12,
                          backgroundColor: pressed ? colors.surface2 : "transparent",
                        })}
                      >
                        <View
                          style={{
                            width: 24,
                            height: 24,
                            borderRadius: 6,
                            borderWidth: 1,
                            borderColor: isPreviewed ? accentBorder : colors.border,
                            backgroundColor: isPreviewed ? accentTint : colors.surface0,
                            alignItems: "center",
                            justifyContent: "center",
                            opacity: showDigit ? 1 : 0.45,
                          }}
                        >
                          <Text
                            style={{
                              color: isPreviewed ? colors.accent : colors.foregroundMuted,
                              fontSize: fs.ui(12),
                              fontWeight: "700",
                              fontFamily: "monospace",
                            }}
                          >
                            {index + 1}
                          </Text>
                        </View>

                        <View style={{ flex: 1, minWidth: 0, gap: 2 }}>
                          <View style={{ flexDirection: "row", alignItems: "center", gap: 6 }}>
                            <Text
                              numberOfLines={1}
                              style={{
                                color: followUp.label.trim() ? colors.foreground : colors.foregroundMuted,
                                fontSize: fs.ui(13.5),
                                fontWeight: "600",
                                flexShrink: 1,
                              }}
                            >
                              {followUp.label.trim() || t("settings.untitled")}
                            </Text>
                            {isIncomplete ? (
                              <View
                                style={{
                                  paddingHorizontal: 6,
                                  paddingVertical: 1,
                                  borderRadius: 999,
                                  backgroundColor: dangerTint,
                                }}
                              >
                                <Text style={{ color: colors.statusDanger, fontSize: fs.ui(10.5), fontWeight: "600" }}>
                                  {t("settings.incompleteBadge")}
                                </Text>
                              </View>
                            ) : null}
                          </View>
                          <Text numberOfLines={1} style={{ color: colors.foregroundMuted, fontSize: fs.ui(12) }}>
                            {followUp.text.trim() || t("settings.textPlaceholder")}
                          </Text>
                        </View>

                        <View style={{ flexDirection: "row", alignItems: "center", gap: 2 }}>
                          <IconBtn
                            colors={colors}
                            icon="ChevronUp"
                            label={t("settings.moveUp")}
                            disabled={index === 0}
                            onPress={() => moveFollowUp(index, -1)}
                          />
                          <IconBtn
                            colors={colors}
                            icon="ChevronDown"
                            label={t("settings.moveDown")}
                            disabled={index === draft.followUps.length - 1}
                            onPress={() => moveFollowUp(index, 1)}
                          />
                          <IconBtn
                            colors={colors}
                            icon={isOpen ? "Check" : "Pencil"}
                            label={isOpen ? t("settings.done") : t("settings.edit")}
                            tint={isOpen ? colors.accent : undefined}
                            onPress={() => {
                              setExpandedIndex(isOpen ? null : index);
                              setPreviewTarget(index);
                            }}
                          />
                          <IconBtn
                            colors={colors}
                            icon="Trash2"
                            label={t("settings.removePhrase")}
                            tint={colors.statusDanger}
                            onPress={() => removeFollowUp(index)}
                          />
                        </View>
                      </Pressable>

                      {isOpen ? (
                        <View
                          style={{
                            borderTopWidth: 1,
                            borderTopColor: colors.border,
                            backgroundColor: colors.surface0,
                            padding: 12,
                            gap: 10,
                          }}
                        >
                          <View style={{ gap: 4 }}>
                            <Text style={{ color: colors.foregroundMuted, fontSize: fs.ui(11.5), fontWeight: "600" }}>
                              {t("settings.label")}
                            </Text>
                            <TextInput
                              value={followUp.label}
                              onChangeText={(label) => updateFollowUp(index, { label })}
                              placeholder={t("settings.labelPlaceholder")}
                              placeholderTextColor={colors.foregroundMuted}
                              style={{
                                color: colors.foreground,
                                backgroundColor: colors.surface1,
                                borderColor: colors.border,
                                borderWidth: 1,
                                borderRadius: 8,
                                paddingVertical: 8,
                                paddingHorizontal: 10,
                                fontSize: fs.ui(13.5),
                              }}
                            />
                          </View>
                          <View style={{ gap: 4 }}>
                            <Text style={{ color: colors.foregroundMuted, fontSize: fs.ui(11.5), fontWeight: "600" }}>
                              {t("settings.text")}
                            </Text>
                            <TextInput
                              value={followUp.text}
                              onChangeText={(text) => updateFollowUp(index, { text })}
                              placeholder={t("settings.textPlaceholder")}
                              placeholderTextColor={colors.foregroundMuted}
                              multiline
                              textAlignVertical="top"
                              style={{
                                minHeight: 62,
                                color: colors.foreground,
                                backgroundColor: colors.surface1,
                                borderColor: colors.border,
                                borderWidth: 1,
                                borderRadius: 8,
                                paddingVertical: 8,
                                paddingHorizontal: 10,
                                fontSize: fs.ui(13.5),
                                lineHeight: 19,
                              }}
                            />
                            <Text style={{ color: colors.foregroundMuted, fontSize: fs.ui(11) }}>{t("settings.textHint")}</Text>
                          </View>
                        </View>
                      ) : null}
                    </View>
                  );
                })
              )}
            </View>
          </SettingsSection>

          {/* One-tap quick templates */}
          <SettingsSection title={t("settings.templatesTitle")}>
            <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 8 }}>
              {templates.map((template) => {
                const exists = draft.followUps.some(
                  (item) =>
                    item.label.trim().toLowerCase() === template.label.toLowerCase() ||
                    item.text.trim().toLowerCase() === template.text.toLowerCase(),
                );
                const disabled = exists || atLimit;
                return (
                  <Pressable
                    key={template.label}
                    accessibilityRole="button"
                    disabled={disabled}
                    onPress={() => addFollowUp(template, false)}
                    style={({ pressed }) => ({
                      flexDirection: "row",
                      alignItems: "center",
                      gap: 5,
                      paddingVertical: 6,
                      paddingHorizontal: 11,
                      borderRadius: 999,
                      borderWidth: 1,
                      borderColor: exists ? colors.border : pressed ? accentBorder : colors.border,
                      backgroundColor: exists ? colors.surface0 : pressed ? accentTint : colors.surface1,
                      opacity: disabled ? 0.5 : 1,
                    })}
                  >
                    <Icon
                      name={exists ? "Check" : "Plus"}
                      size={12}
                      color={exists ? colors.foregroundMuted : colors.accent}
                    />
                    <Text
                      style={{
                        color: exists ? colors.foregroundMuted : colors.foreground,
                        fontSize: fs.ui(12.5),
                        fontWeight: "500",
                      }}
                    >
                      {template.label}
                    </Text>
                  </Pressable>
                );
              })}
            </View>
          </SettingsSection>
        </>
      ) : (
        <>
          {/* Desktop entry 3-way selector */}
          <SettingsSection title={t("settings.desktopEntryTitle")}>
            <View style={{ gap: 8 }}>
              <Text style={{ color: colors.foregroundMuted, fontSize: fs.ui(12.5), lineHeight: 18 }}>
                {t("settings.desktopEntryHint")}
              </Text>
              <View style={{ gap: 7 }}>
                {(
                  [
                    {
                      value: "none",
                      icon: "MousePointerClick",
                      title: t("settings.entryNone"),
                      hint: t("settings.entryNoneHint"),
                    },
                    {
                      value: "header",
                      icon: "PanelTop",
                      title: t("settings.entryHeader"),
                      hint: t("settings.entryHeaderHint"),
                    },
                    {
                      value: "pill",
                      icon: "TextQuote",
                      title: t("settings.entryPill"),
                      hint: t("settings.entryPillHint"),
                    },
                  ] as const
                ).map((option) => {
                  const selected = draft.desktopEntry === option.value;
                  return (
                    <Pressable
                      key={option.value}
                      accessibilityRole="radio"
                      accessibilityState={{ checked: selected }}
                      onPress={() => setDesktopEntry(option.value)}
                      style={({ pressed }) => ({
                        flexDirection: "row",
                        alignItems: "center",
                        gap: 11,
                        paddingVertical: 10,
                        paddingHorizontal: 12,
                        borderRadius: 11,
                        borderWidth: 1,
                        borderColor: selected ? accentBorder : colors.border,
                        backgroundColor: selected ? accentTint : pressed ? colors.surface2 : colors.surface1,
                      })}
                    >
                      <View
                        style={{
                          width: 30,
                          height: 30,
                          borderRadius: 8,
                          alignItems: "center",
                          justifyContent: "center",
                          backgroundColor: selected ? colors.surface0 : colors.surface2,
                        }}
                      >
                        <Icon
                          name={option.icon}
                          size={15}
                          color={selected ? colors.accent : colors.foregroundMuted}
                        />
                      </View>
                      <View style={{ flex: 1, minWidth: 0, gap: 2 }}>
                        <Text style={{ color: colors.foreground, fontSize: fs.ui(13.5), fontWeight: "600" }}>
                          {option.title}
                        </Text>
                        <Text style={{ color: colors.foregroundMuted, fontSize: fs.ui(12), lineHeight: 16 }}>
                          {option.hint}
                        </Text>
                      </View>
                      <View
                        style={{
                          width: 18,
                          height: 18,
                          borderRadius: 999,
                          borderWidth: selected ? 5 : 1.5,
                          borderColor: selected ? colors.accent : colors.border,
                          backgroundColor: colors.surface0,
                        }}
                      />
                    </Pressable>
                  );
                })}
              </View>
            </View>
          </SettingsSection>

          {/* Per-turn reply footer button */}
          <SettingsCard>
            <SettingsSwitch
              label={t("settings.turnQuoteButton")}
              hint={t("settings.turnQuoteButtonHint")}
              value={draft.turnQuoteButton}
              onValueChange={(turnQuoteButton) => {
                setSaved(false);
                setDraft({ ...draft, turnQuoteButton });
              }}
            />
          </SettingsCard>

          {/* Keyboard shortcuts configuration */}
          <SettingsSection
            title={t("settings.shortcutsTitle")}
            trailing={
              shortcutsModified ? (
                <Pressable
                  accessibilityRole="button"
                  onPress={() => updateShortcuts(DEFAULT_SHORTCUTS)}
                  style={({ pressed }) => ({
                    paddingVertical: 4,
                    paddingHorizontal: 9,
                    borderRadius: 999,
                    backgroundColor: pressed ? colors.surface2 : colors.surface1,
                  })}
                >
                  <Text style={{ color: colors.foregroundMuted, fontSize: fs.ui(11.5), fontWeight: "500" }}>
                    {t("settings.resetShortcuts")}
                  </Text>
                </Pressable>
              ) : undefined
            }
          >
            <View style={{ gap: 10 }}>
              {/* Live floating bar preview showing active keycap badges */}
              <View
                style={{
                  borderRadius: 11,
                  borderWidth: 1,
                  borderColor: colors.border,
                  backgroundColor: colors.surface1,
                  padding: 10,
                }}
              >
                {floatingBarPreview}
              </View>

              <SettingsCard>
                <SettingsSwitch
                  label={t("settings.shortcutsEnabled")}
                  hint={t("settings.shortcutsEnabledHint")}
                  value={draft.shortcuts.enabled}
                  onValueChange={(enabled) => updateShortcuts({ enabled })}
                />
              </SettingsCard>

              {draft.shortcuts.enabled ? (
                <View
                  style={{
                    borderRadius: 12,
                    borderWidth: 1,
                    borderColor: keyConflict ? colors.statusDanger : colors.border,
                    backgroundColor: colors.surface1,
                    padding: 12,
                    gap: 12,
                  }}
                >
                  <KeyBindRow
                    colors={colors}
                    fs={fs}
                    accentTint={accentTint}
                    accentBorder={accentBorder}
                    label={t("settings.quoteKey")}
                    hint={t("settings.quoteKeyHint")}
                    value={draft.shortcuts.quoteKey}
                    presets={["q", "r", "e"]}
                    placeholder={t("settings.keyPlaceholder")}
                    offLabel={t("settings.keyOff")}
                    onChange={(quoteKey) => updateShortcuts({ quoteKey })}
                  />
                  <View style={{ height: 1, backgroundColor: colors.border }} />
                  <KeyBindRow
                    colors={colors}
                    fs={fs}
                    accentTint={accentTint}
                    accentBorder={accentBorder}
                    label={t("settings.copyKey")}
                    hint={t("settings.copyKeyHint")}
                    value={draft.shortcuts.copyKey}
                    presets={["c", "y"]}
                    placeholder={t("settings.keyPlaceholder")}
                    offLabel={t("settings.keyOff")}
                    onChange={(copyKey) => updateShortcuts({ copyKey })}
                  />
                  {keyConflict ? (
                    <Text style={{ color: colors.statusDanger, fontSize: fs.ui(12), fontWeight: "500" }}>
                      {t("settings.keyConflict")}
                    </Text>
                  ) : null}
                  <View style={{ height: 1, backgroundColor: colors.border }} />
                  <SettingsSwitch
                    label={t("settings.phraseDigits")}
                    hint={t("settings.phraseDigitsHint")}
                    value={draft.shortcuts.phraseDigits}
                    onValueChange={(phraseDigits) => updateShortcuts({ phraseDigits })}
                  />
                </View>
              ) : null}
            </View>
          </SettingsSection>
        </>
      )}

      {/* Unified action footer bar */}
      <View
        style={{
          borderRadius: 12,
          borderWidth: 1,
          borderColor: hasValidationError || settings.saveError ? colors.statusDanger : dirty ? accentBorder : colors.border,
          backgroundColor: colors.surface1,
          padding: 12,
          gap: 10,
        }}
      >
        <View style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between", flexWrap: "wrap", gap: 10 }}>
          <View style={{ flex: 1, minWidth: 140, gap: 2 }}>
            <Text
              style={{
                color: hasValidationError || settings.saveError ? colors.statusDanger : colors.foreground,
                fontSize: fs.ui(13),
                fontWeight: "600",
              }}
            >
              {keyConflict
                ? t("settings.keyConflict")
                : incomplete
                  ? t("settings.incomplete")
                  : settings.saveError
                    ? t("settings.saveFailed", { error: String(settings.saveError) })
                    : saved && !dirty
                      ? t("settings.saved")
                      : dirty
                        ? t("settings.unsaved")
                        : t("settings.unchanged")}
            </Text>
          </View>
          <View style={{ flexDirection: "row", alignItems: "center", gap: 8 }}>
            <ActionPill colors={colors} fs={fs} label={t("settings.restore")} onPress={restoreDefaults} />
            {settings.saveError ? (
              <ActionPill colors={colors} fs={fs} label={t("settings.reload")} onPress={discard} />
            ) : null}
            <ActionPill
              colors={colors}
              fs={fs}
              label={settings.saving ? t("settings.saving") : t("settings.save")}
              primary
              disabled={!dirty || hasValidationError || settings.saving}
              onPress={() => void save()}
            />
          </View>
        </View>
      </View>
    </View>
  );
}

function TabButton({
  colors,
  fs,
  icon,
  label,
  badge,
  active,
  onPress,
}: {
  colors: Colors;
  fs: FontScale;
  icon: string;
  label: string;
  badge?: string;
  active: boolean;
  onPress(): void;
}) {
  return (
    <Pressable
      accessibilityRole="tab"
      accessibilityState={{ selected: active }}
      onPress={onPress}
      style={({ pressed }) => ({
        flex: 1,
        flexDirection: "row",
        alignItems: "center",
        justifyContent: "center",
        gap: 6,
        paddingVertical: 7,
        paddingHorizontal: 10,
        borderRadius: 7.5,
        backgroundColor: active ? colors.surface0 : pressed ? colors.surface1 : "transparent",
      })}
    >
      <Icon name={icon} size={14} color={active ? colors.accent : colors.foregroundMuted} />
      <Text
        numberOfLines={1}
        style={{
          color: active ? colors.foreground : colors.foregroundMuted,
          fontSize: fs.ui(13),
          fontWeight: active ? "600" : "500",
        }}
      >
        {label}
      </Text>
      {badge ? (
        <Text
          style={{
            color: colors.foregroundMuted,
            fontSize: fs.ui(11),
            fontFamily: "monospace",
          }}
        >
          {badge}
        </Text>
      ) : null}
    </Pressable>
  );
}

function KeyBindRow({
  colors,
  fs,
  accentTint,
  accentBorder,
  label,
  hint,
  value,
  presets,
  placeholder,
  offLabel,
  onChange,
}: {
  colors: Colors;
  fs: FontScale;
  accentTint: string;
  accentBorder: string;
  label: string;
  hint: string;
  value: string;
  presets: readonly string[];
  placeholder: string;
  offLabel: string;
  onChange(next: string): void;
}) {
  const normalized = normalizeShortcutKey(value);
  return (
    <View style={{ flexDirection: "row", alignItems: "center", gap: 10, flexWrap: "wrap" }}>
      <View style={{ flex: 1, minWidth: 160, gap: 2 }}>
        <Text style={{ color: colors.foreground, fontSize: fs.ui(13), fontWeight: "600" }}>{label}</Text>
        <Text style={{ color: colors.foregroundMuted, fontSize: fs.ui(11.5) }}>{hint}</Text>
      </View>
      <View style={{ flexDirection: "row", alignItems: "center", gap: 6 }}>
        {presets.map((preset) => {
          const active = normalized === preset;
          return (
            <Pressable
              key={preset}
              accessibilityRole="button"
              onPress={() => onChange(active ? "" : preset)}
              style={({ pressed }) => ({
                width: 26,
                height: 26,
                borderRadius: 6,
                alignItems: "center",
                justifyContent: "center",
                borderWidth: 1,
                borderColor: active ? accentBorder : colors.border,
                backgroundColor: active ? accentTint : pressed ? colors.surface2 : colors.surface0,
              })}
            >
              <Text
                style={{
                  color: active ? colors.accent : colors.foregroundMuted,
                  fontSize: fs.ui(11.5),
                  fontWeight: "700",
                  fontFamily: "monospace",
                }}
              >
                {preset.toUpperCase()}
              </Text>
            </Pressable>
          );
        })}
        <TextInput
          value={normalized ? normalized.toUpperCase() : ""}
          onChangeText={(raw) => onChange(normalizeShortcutKey(raw))}
          placeholder={placeholder}
          placeholderTextColor={colors.foregroundMuted}
          autoCapitalize="characters"
          autoCorrect={false}
          maxLength={2}
          style={{
            width: 38,
            height: 30,
            textAlign: "center",
            color: normalized ? colors.accent : colors.foregroundMuted,
            backgroundColor: colors.surface0,
            borderColor: normalized ? accentBorder : colors.border,
            borderWidth: 1,
            borderRadius: 7,
            fontSize: fs.ui(13),
            fontWeight: "700",
            fontFamily: "monospace",
            paddingVertical: 0,
            paddingHorizontal: 4,
          }}
        />
        {normalized ? (
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={offLabel}
            onPress={() => onChange("")}
            style={({ pressed }) => ({
              width: 24,
              height: 24,
              borderRadius: 6,
              alignItems: "center",
              justifyContent: "center",
              backgroundColor: pressed ? colors.surface2 : "transparent",
            })}
          >
            <Icon name="X" size={13} color={colors.foregroundMuted} />
          </Pressable>
        ) : (
          <Text style={{ color: colors.foregroundMuted, fontSize: fs.ui(11), minWidth: 24, textAlign: "center" }}>
            {offLabel}
          </Text>
        )}
      </View>
    </View>
  );
}

function PreviewBarPill({
  colors,
  fs,
  accentTint,
  accentBorder,
  label,
  shortcut,
  active,
  disabled,
  onPress,
}: {
  colors: Colors;
  fs: FontScale;
  accentTint: string;
  accentBorder: string;
  label: string;
  shortcut?: string;
  active: boolean;
  disabled?: boolean;
  onPress?(): void;
}) {
  return (
    <Pressable
      accessibilityRole="button"
      disabled={disabled}
      onPress={onPress}
      style={({ pressed }) => ({
        flexDirection: "row",
        alignItems: "center",
        gap: 4,
        paddingVertical: 4,
        paddingHorizontal: 8,
        borderRadius: 6,
        borderWidth: 1,
        borderColor: active ? accentBorder : "transparent",
        backgroundColor: active ? accentTint : pressed ? colors.surface2 : "transparent",
        opacity: disabled ? 0.65 : 1,
      })}
    >
      <Text
        numberOfLines={1}
        style={{
          color: active ? colors.accent : colors.foreground,
          fontSize: fs.ui(12),
          fontWeight: active ? "600" : "500",
        }}
      >
        {label}
      </Text>
      {shortcut ? (
        <Text style={{ color: active ? colors.accent : colors.foregroundMuted, fontSize: fs.code(10.5), fontFamily: "monospace" }}>
          {shortcut}
        </Text>
      ) : null}
    </Pressable>
  );
}

function IconBtn({
  colors,
  icon,
  label,
  tint,
  disabled,
  onPress,
}: {
  colors: Colors;
  icon: string;
  label: string;
  tint?: string;
  disabled?: boolean;
  onPress(): void;
}) {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      disabled={disabled}
      onPress={(event) => {
        event.stopPropagation?.();
        onPress();
      }}
      style={({ pressed }) => ({
        width: 28,
        height: 28,
        borderRadius: 7,
        alignItems: "center",
        justifyContent: "center",
        backgroundColor: pressed ? colors.surface2 : "transparent",
        opacity: disabled ? 0.3 : 1,
      })}
    >
      <Icon name={icon} size={14} color={tint ?? colors.foregroundMuted} />
    </Pressable>
  );
}

function ActionPill({
  colors,
  fs,
  label,
  primary,
  disabled,
  onPress,
}: {
  colors: Colors;
  fs: FontScale;
  label: string;
  primary?: boolean;
  disabled?: boolean;
  onPress(): void;
}) {
  return (
    <Pressable
      accessibilityRole="button"
      disabled={disabled}
      onPress={onPress}
      style={({ pressed }) => ({
        paddingVertical: 7,
        paddingHorizontal: 14,
        borderRadius: 8,
        borderWidth: 1,
        borderColor: primary ? colors.accent : colors.border,
        backgroundColor: primary
          ? colors.accent
          : pressed
            ? colors.surface2
            : colors.surface0,
        opacity: disabled ? 0.45 : pressed ? 0.85 : 1,
      })}
    >
      <Text
        style={{
          color: primary ? colors.accentForeground : colors.foreground,
          fontSize: fs.ui(12.5),
          fontWeight: "600",
        }}
      >
        {label}
      </Text>
    </Pressable>
  );
}

function withAlpha(color: string, alpha: number): string {
  const hex = /^#([0-9a-f]{3}|[0-9a-f]{6})$/i.exec(color.trim());
  if (!hex) return color;
  const raw = hex[1];
  const full = raw.length === 3 ? raw.split("").map((ch) => ch + ch).join("") : raw;
  const r = parseInt(full.slice(0, 2), 16);
  const g = parseInt(full.slice(2, 4), 16);
  const b = parseInt(full.slice(4, 6), 16);
  return `rgba(${r}, ${g}, ${b}, ${alpha})`;
}
