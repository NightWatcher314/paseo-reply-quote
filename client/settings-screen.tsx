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
import { useEffect, useRef, useState } from "react";
import { Pressable, Text, View } from "react-native";
import { MAX_FOLLOW_UPS, quoteSettings, type FollowUp } from "../shared/settings";
import { defaultFollowUps, messages, phraseTemplates } from "./i18n";

interface Draft {
  /** The revision the draft was opened from; a save against a newer one is rejected. */
  readonly revision: string;
  readonly followUps: readonly FollowUp[];
}

export interface FollowUpSettingsProps extends PluginSurfaceProps {
  onDesktopPillChange?(enabled: boolean): void;
}

type PreviewTarget = "quote" | number;

/** Settings → Plugins → Reply Quote: interactive phrase studio + live preview. */
export function FollowUpSettings({ theme, onDesktopPillChange }: FollowUpSettingsProps) {
  const { t } = useTranslation(messages);
  const toast = useToast();
  const settings = useSettings(quoteSettings);
  const [draft, setDraft] = useState<Draft | null>(null);
  const [expandedIndex, setExpandedIndex] = useState<number | null>(null);
  const [previewTarget, setPreviewTarget] = useState<PreviewTarget>(0);
  const [saved, setSaved] = useState(false);
  const syncRevision = useRef(false);

  useEffect(() => {
    if (settings.status !== "ready") return;
    if (draft === null) {
      const initial = settings.values.followUps ?? defaultFollowUps(t);
      setDraft({ revision: settings.revision, followUps: initial });
      setPreviewTarget(initial.length > 0 ? 0 : "quote");
    } else if (syncRevision.current && settings.revision !== draft.revision) {
      syncRevision.current = false;
      setDraft({ ...draft, revision: settings.revision });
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
                if (ok) onDesktopPillChange?.(false);
                setDraft(null);
              })
            }
          />
        </SettingsCard>
      </SettingsSection>
    );
  }
  if (!draft) return <Loading />;

  const toggleDesktopPill = async (showPillOnDesktop: boolean) => {
    syncRevision.current = true;
    if (await settings.save({ ...settings.values, showPillOnDesktop }, settings.revision)) {
      onDesktopPillChange?.(showPillOnDesktop);
    } else {
      syncRevision.current = false;
    }
  };

  const update = (index: number, patch: Partial<FollowUp>) => {
    setSaved(false);
    setDraft({
      ...draft,
      followUps: draft.followUps.map((followUp, at) => (at === index ? { ...followUp, ...patch } : followUp)),
    });
  };

  const move = (index: number, delta: -1 | 1) => {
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

  const remove = (index: number) => {
    setSaved(false);
    const next = draft.followUps.filter((_, at) => at !== index);
    setDraft({ ...draft, followUps: next });
    if (expandedIndex === index) setExpandedIndex(null);
    else if (expandedIndex !== null && expandedIndex > index) setExpandedIndex(expandedIndex - 1);
    if (previewTarget === index) setPreviewTarget(next.length > 0 ? Math.min(index, next.length - 1) : "quote");
    else if (typeof previewTarget === "number" && previewTarget > index) setPreviewTarget(previewTarget - 1);
  };

  const add = (initial: FollowUp = { label: "", text: "" }, openEditor = true) => {
    if (draft.followUps.length >= MAX_FOLLOW_UPS) return;
    setSaved(false);
    const nextIndex = draft.followUps.length;
    setDraft({ ...draft, followUps: [...draft.followUps, initial] });
    setExpandedIndex(openEditor ? nextIndex : null);
    setPreviewTarget(nextIndex);
  };

  const restoreDefaults = () => {
    setSaved(false);
    const defaults = defaultFollowUps(t);
    setDraft({ ...draft, followUps: defaults });
    setExpandedIndex(null);
    setPreviewTarget(defaults.length > 0 ? 0 : "quote");
  };

  const save = async () => {
    const followUps = draft.followUps
      .map((followUp) => ({ label: followUp.label.trim(), text: followUp.text.trim() }))
      .filter((followUp) => followUp.label || followUp.text);
    const hasIncomplete = followUps.some((followUp) => !followUp.label || !followUp.text);
    if (hasIncomplete) return;
    if (await settings.save({ ...settings.values, followUps }, draft.revision)) {
      setDraft(null);
      setExpandedIndex(null);
      setSaved(true);
      toast.show(t("settings.saved"), { variant: "success" });
    }
  };

  const discard = () => {
    setDraft(null);
    setExpandedIndex(null);
    setSaved(false);
    void settings.reload();
  };

  const incomplete = draft.followUps.some((followUp) => !!followUp.label.trim() !== !!followUp.text.trim());
  const baseline = settings.values.followUps ?? defaultFollowUps(t);
  const dirty = JSON.stringify(draft.followUps) !== JSON.stringify(baseline);
  const templates = phraseTemplates(t);
  const atLimit = draft.followUps.length >= MAX_FOLLOW_UPS;

  const activePreviewPhrase =
    typeof previewTarget === "number" && previewTarget < draft.followUps.length
      ? draft.followUps[previewTarget]
      : null;

  const accentTint = withAlpha(colors.accent, 0.14);
  const accentBorder = withAlpha(colors.accent, 0.42);
  const dangerTint = withAlpha(colors.statusDanger, 0.14);

  return (
    <View style={{ gap: 18 }}>
      <SettingsSection title={t("settings.desktop")}>
        <SettingsCard>
          <SettingsSwitch
            label={t("settings.desktopPill")}
            hint={t("settings.desktopPillHint")}
            value={settings.values.showPillOnDesktop}
            disabled={settings.saving}
            onValueChange={(value) => void toggleDesktopPill(value)}
          />
        </SettingsCard>
      </SettingsSection>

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
          {/* Floating bar mockup */}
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
              accentTint={accentTint}
              accentBorder={accentBorder}
              label={t("bar.quote")}
              shortcut="Q"
              active={previewTarget === "quote"}
              onPress={() => setPreviewTarget("quote")}
            />
            <PreviewBarPill
              colors={colors}
              accentTint={accentTint}
              accentBorder={accentBorder}
              label={t("bar.copy")}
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
                accentTint={accentTint}
                accentBorder={accentBorder}
                label={followUp.label.trim() || t("settings.untitled")}
                shortcut={String(index + 1)}
                active={previewTarget === index}
                onPress={() => setPreviewTarget(index)}
              />
            ))}
          </View>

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
            <Text style={{ color: colors.foreground, fontSize: 12.5, lineHeight: 18 }}>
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
            <Text style={{ color: colors.foregroundMuted, fontSize: 12, lineHeight: 17, fontFamily: "monospace" }}>
              {`> ${t("settings.previewSample")}`}
            </Text>
            <View style={{ flexDirection: "row", alignItems: "center", flexWrap: "wrap" }}>
              <Text style={{ color: colors.foreground, fontSize: 12.5, lineHeight: 18 }}>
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

          <Text style={{ color: colors.foregroundMuted, fontSize: 11.5 }}>{t("settings.previewHint")}</Text>
        </View>
      </SettingsSection>

      {/* Interactive phrase list studio */}
      <SettingsSection
        title={t("settings.phrasesHeader", { count: draft.followUps.length, max: MAX_FOLLOW_UPS })}
        trailing={
          <Pressable
            accessibilityRole="button"
            disabled={atLimit}
            onPress={() => add()}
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
            <Text style={{ color: atLimit ? colors.foregroundMuted : colors.accent, fontSize: 12, fontWeight: "600" }}>
              {t("settings.addPhrase")}
            </Text>
          </Pressable>
        }
      >
        <View style={{ gap: 8 }}>
          <Text style={{ color: colors.foregroundMuted, fontSize: 12.5, lineHeight: 18 }}>{t("settings.intro")}</Text>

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
              <Text style={{ color: colors.foregroundMuted, fontSize: 12.5, textAlign: "center" }}>
                {t("settings.emptyPhrases")}
              </Text>
            </View>
          ) : (
            draft.followUps.map((followUp, index) => {
              const isOpen = expandedIndex === index;
              const isPreviewed = previewTarget === index;
              const isIncomplete = !followUp.label.trim() || !followUp.text.trim();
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
                  {/* Summary header row */}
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
                    {/* Shortcut keycap */}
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
                      }}
                    >
                      <Text
                        style={{
                          color: isPreviewed ? colors.accent : colors.foregroundMuted,
                          fontSize: 12,
                          fontWeight: "700",
                          fontFamily: "monospace",
                        }}
                      >
                        {index + 1}
                      </Text>
                    </View>

                    {/* Label + snippet */}
                    <View style={{ flex: 1, minWidth: 0, gap: 2 }}>
                      <View style={{ flexDirection: "row", alignItems: "center", gap: 6 }}>
                        <Text
                          numberOfLines={1}
                          style={{
                            color: followUp.label.trim() ? colors.foreground : colors.foregroundMuted,
                            fontSize: 13.5,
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
                            <Text style={{ color: colors.statusDanger, fontSize: 10.5, fontWeight: "600" }}>
                              {t("settings.incompleteBadge")}
                            </Text>
                          </View>
                        ) : null}
                      </View>
                      <Text numberOfLines={1} style={{ color: colors.foregroundMuted, fontSize: 12 }}>
                        {followUp.text.trim() || t("settings.textPlaceholder")}
                      </Text>
                    </View>

                    {/* Reorder + expand + delete actions */}
                    <View style={{ flexDirection: "row", alignItems: "center", gap: 2 }}>
                      <IconBtn
                        colors={colors}
                        icon="ChevronUp"
                        label={t("settings.moveUp")}
                        disabled={index === 0}
                        onPress={() => move(index, -1)}
                      />
                      <IconBtn
                        colors={colors}
                        icon="ChevronDown"
                        label={t("settings.moveDown")}
                        disabled={index === draft.followUps.length - 1}
                        onPress={() => move(index, 1)}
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
                        onPress={() => remove(index)}
                      />
                    </View>
                  </Pressable>

                  {/* Inline editor drawer */}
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
                        <Text style={{ color: colors.foregroundMuted, fontSize: 11.5, fontWeight: "600" }}>
                          {t("settings.label")}
                        </Text>
                        <TextInput
                          value={followUp.label}
                          onChangeText={(label) => update(index, { label })}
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
                            fontSize: 13.5,
                          }}
                        />
                      </View>
                      <View style={{ gap: 4 }}>
                        <Text style={{ color: colors.foregroundMuted, fontSize: 11.5, fontWeight: "600" }}>
                          {t("settings.text")}
                        </Text>
                        <TextInput
                          value={followUp.text}
                          onChangeText={(text) => update(index, { text })}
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
                            fontSize: 13.5,
                            lineHeight: 19,
                          }}
                        />
                        <Text style={{ color: colors.foregroundMuted, fontSize: 11 }}>{t("settings.textHint")}</Text>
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
                onPress={() => add(template, false)}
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
                    fontSize: 12.5,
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

      {/* Action footer bar */}
      <View
        style={{
          borderRadius: 12,
          borderWidth: 1,
          borderColor: incomplete || settings.saveError ? colors.statusDanger : dirty ? accentBorder : colors.border,
          backgroundColor: colors.surface1,
          padding: 12,
          gap: 10,
        }}
      >
        <View style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between", flexWrap: "wrap", gap: 10 }}>
          <View style={{ flex: 1, minWidth: 140, gap: 2 }}>
            <Text
              style={{
                color: incomplete || settings.saveError ? colors.statusDanger : colors.foreground,
                fontSize: 13,
                fontWeight: "600",
              }}
            >
              {incomplete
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
            <ActionPill colors={colors} label={t("settings.restore")} onPress={restoreDefaults} />
            {settings.saveError ? (
              <ActionPill colors={colors} label={t("settings.reload")} onPress={discard} />
            ) : null}
            <ActionPill
              colors={colors}
              label={settings.saving ? t("settings.saving") : t("settings.save")}
              primary
              disabled={!dirty || incomplete || settings.saving}
              onPress={() => void save()}
            />
          </View>
        </View>
      </View>
    </View>
  );
}

type Colors = PluginSurfaceProps["theme"]["colors"];

function PreviewBarPill({
  colors,
  accentTint,
  accentBorder,
  label,
  shortcut,
  active,
  disabled,
  onPress,
}: {
  colors: Colors;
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
          fontSize: 12,
          fontWeight: active ? "600" : "500",
        }}
      >
        {label}
      </Text>
      {shortcut ? (
        <Text style={{ color: active ? colors.accent : colors.foregroundMuted, fontSize: 10.5, fontFamily: "monospace" }}>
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
  label,
  primary,
  disabled,
  onPress,
}: {
  colors: Colors;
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
          fontSize: 12.5,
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
