import { useSettings, useTranslation, type PluginSurfaceProps } from "@getpaseo/plugin/client";
import {
  Loading,
  SettingsAction,
  SettingsCard,
  SettingsInput,
  SettingsSection,
  SettingsSwitch,
} from "@getpaseo/plugin/client/ui";
import { useEffect, useRef, useState } from "react";
import { Text, View } from "react-native";
import { MAX_FOLLOW_UPS, quoteSettings, type FollowUp } from "../shared/settings";
import { defaultFollowUps, messages } from "./i18n";

interface Draft {
  /** The revision the draft was opened from; a save against a newer one is rejected. */
  readonly revision: string;
  readonly followUps: readonly FollowUp[];
}

export interface FollowUpSettingsProps extends PluginSurfaceProps {
  onDesktopPillChange?(enabled: boolean): void;
}

/** Settings → Plugins → Follow-up phrases: the buttons that insert a quote followed by a line. */
export function FollowUpSettings({ theme, onDesktopPillChange }: FollowUpSettingsProps) {
  const { t } = useTranslation(messages);
  const settings = useSettings(quoteSettings);
  const [draft, setDraft] = useState<Draft | null>(null);
  // Inputs keep their own text; a new generation remounts them after a reset or reload.
  const [generation, setGeneration] = useState(0);
  const [saved, setSaved] = useState(false);
  const syncRevision = useRef(false);

  useEffect(() => {
    if (settings.status !== "ready") return;
    if (draft === null) {
      setDraft({ revision: settings.revision, followUps: settings.values.followUps ?? defaultFollowUps(t) });
    } else if (syncRevision.current && settings.revision !== draft.revision) {
      syncRevision.current = false;
      setDraft({ ...draft, revision: settings.revision });
    }
  }, [settings, draft, t]);

  if (settings.status === "loading") return <Loading />;
  if (settings.status === "error") {
    return <Text style={{ color: theme.colors.statusDanger }}>{t("settings.readFailed", { error: String(settings.error) })}</Text>;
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
  const remove = (index: number) => {
    setSaved(false);
    setDraft({ ...draft, followUps: draft.followUps.filter((_, at) => at !== index) });
    setGeneration((value) => value + 1);
  };
  const add = () => {
    setSaved(false);
    setDraft({ ...draft, followUps: [...draft.followUps, { label: "", text: "" }] });
  };
  const restoreDefaults = () => {
    setSaved(false);
    setDraft({ ...draft, followUps: defaultFollowUps(t) });
    setGeneration((value) => value + 1);
  };
  const save = async () => {
    const followUps = draft.followUps
      .map((followUp) => ({ label: followUp.label.trim(), text: followUp.text.trim() }))
      .filter((followUp) => followUp.label || followUp.text);
    const incomplete = followUps.some((followUp) => !followUp.label || !followUp.text);
    if (incomplete) return;
    if (await settings.save({ ...settings.values, followUps }, draft.revision)) {
      setDraft(null);
      setGeneration((value) => value + 1);
      setSaved(true);
    }
  };
  const discard = () => {
    setDraft(null);
    setGeneration((value) => value + 1);
    setSaved(false);
    void settings.reload();
  };

  const incomplete = draft.followUps.some((followUp) => !!followUp.label.trim() !== !!followUp.text.trim());
  const dirty = JSON.stringify(draft.followUps) !== JSON.stringify(settings.values.followUps ?? defaultFollowUps(t));

  return (
    <View style={{ gap: 16 }}>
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
      <Text style={{ color: theme.colors.foregroundMuted, fontSize: 13, lineHeight: 19 }}>
        {t("settings.intro")}
      </Text>
      {draft.followUps.map((followUp, index) => (
        <SettingsSection key={`${generation}:${index}`} title={t(index < 9 ? "settings.phraseWithKey" : "settings.phrase", { number: index + 1 })}>
          <SettingsCard>
            <SettingsInput
              label={t("settings.label")}
              initialValue={followUp.label}
              placeholder={t("settings.labelPlaceholder")}
              onChangeText={(label) => update(index, { label })}
            />
            <SettingsInput
              label={t("settings.text")}
              hint={t("settings.textHint")}
              initialValue={followUp.text}
              placeholder={t("settings.textPlaceholder")}
              onChangeText={(text) => update(index, { text })}
            />
            <SettingsAction label={t("settings.removePhrase")} actionLabel={t("settings.remove")} onPress={() => remove(index)} />
          </SettingsCard>
        </SettingsSection>
      ))}
      <SettingsSection title={t("settings.manage")}>
        <SettingsCard>
          <SettingsAction
            label={t("settings.addPhrase")}
            hint={t("settings.addHint", { max: MAX_FOLLOW_UPS })}
            actionLabel={t("settings.add")}
            disabled={draft.followUps.length >= MAX_FOLLOW_UPS}
            onPress={add}
          />
          <SettingsAction label={t("settings.restorePhrases")} actionLabel={t("settings.restore")} onPress={restoreDefaults} />
          <SettingsAction
            label={saved && !dirty ? t("settings.saved") : dirty ? t("settings.unsaved") : t("settings.unchanged")}
            error={
              incomplete
                ? t("settings.incomplete")
                : settings.saveError
                  ? t("settings.saveFailed", { error: String(settings.saveError) })
                  : null
            }
            actionLabel={settings.saving ? t("settings.saving") : t("settings.save")}
            disabled={!dirty || incomplete || settings.saving}
            onPress={() => void save()}
          />
          {settings.saveError ? (
            <SettingsAction label={t("settings.conflict")} actionLabel={t("settings.reload")} onPress={discard} />
          ) : null}
        </SettingsCard>
      </SettingsSection>
    </View>
  );
}
