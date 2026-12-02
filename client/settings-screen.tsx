import { useSettings, type PluginSurfaceProps } from "@getpaseo/plugin/client";
import { Loading, SettingsAction, SettingsCard, SettingsInput, SettingsSection } from "@getpaseo/plugin/client/ui";
import { useEffect, useState } from "react";
import { Text, View } from "react-native";
import { DEFAULT_FOLLOW_UPS, MAX_FOLLOW_UPS, quoteSettings, type FollowUp } from "../shared/settings";

interface Draft {
  /** The revision the draft was opened from; a save against a newer one is rejected. */
  readonly revision: string;
  readonly followUps: readonly FollowUp[];
}

/** Settings → Plugins → 追问短语: the buttons that insert a quote followed by a line. */
export function FollowUpSettings({ theme }: PluginSurfaceProps) {
  const settings = useSettings(quoteSettings);
  const [draft, setDraft] = useState<Draft | null>(null);
  // Inputs keep their own text; a new generation remounts them after a reset or reload.
  const [generation, setGeneration] = useState(0);
  const [saved, setSaved] = useState(false);

  useEffect(() => {
    if (settings.status === "ready" && draft === null) {
      setDraft({ revision: settings.revision, followUps: settings.values.followUps });
    }
  }, [settings, draft]);

  if (settings.status === "loading") return <Loading />;
  if (settings.status === "error") {
    return <Text style={{ color: theme.colors.statusDanger }}>读取设置失败：{String(settings.error)}</Text>;
  }
  if (settings.status === "invalid") {
    return (
      <SettingsSection title="追问短语">
        <SettingsCard>
          <SettingsAction
            label="保存的设置无法读取"
            hint={String(settings.error)}
            actionLabel="恢复默认"
            onPress={() => void settings.reset().then(() => setDraft(null))}
          />
        </SettingsCard>
      </SettingsSection>
    );
  }
  if (!draft) return <Loading />;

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
    setDraft({ ...draft, followUps: [...DEFAULT_FOLLOW_UPS] });
    setGeneration((value) => value + 1);
  };
  const save = async () => {
    const followUps = draft.followUps
      .map((followUp) => ({ label: followUp.label.trim(), text: followUp.text.trim() }))
      .filter((followUp) => followUp.label || followUp.text);
    const incomplete = followUps.some((followUp) => !followUp.label || !followUp.text);
    if (incomplete) return;
    if (await settings.save({ followUps }, draft.revision)) {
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
  const dirty = JSON.stringify(draft.followUps) !== JSON.stringify(settings.values.followUps);

  return (
    <View style={{ gap: 16 }}>
      <Text style={{ color: theme.colors.foregroundMuted, fontSize: 13, lineHeight: 19 }}>
        选中聊天文字后，浮动条上除了「引用」「复制」，还会显示这些按钮：先插入引用，再在下面接上一句话，你可以接着改再发送。
        桌面端按 Q 引用，按 1–9 用对应的短语引用。手机端在引用弹层底部选用。
      </Text>
      {draft.followUps.map((followUp, index) => (
        <SettingsSection key={`${generation}:${index}`} title={`短语 ${index + 1}${index < 9 ? `（按 ${index + 1}）` : ""}`}>
          <SettingsCard>
            <SettingsInput
              label="按钮名称"
              initialValue={followUp.label}
              placeholder="例如：展开说说"
              onChangeText={(label) => update(index, { label })}
            />
            <SettingsInput
              label="插入的话"
              hint="接在引用下面，光标停在这句话后面"
              initialValue={followUp.text}
              placeholder="例如：这段能再展开说说吗？"
              onChangeText={(text) => update(index, { text })}
            />
            <SettingsAction label="删除这个短语" actionLabel="删除" onPress={() => remove(index)} />
          </SettingsCard>
        </SettingsSection>
      ))}
      <SettingsSection title="管理">
        <SettingsCard>
          <SettingsAction
            label="添加短语"
            hint={`最多 ${MAX_FOLLOW_UPS} 个`}
            actionLabel="添加"
            disabled={draft.followUps.length >= MAX_FOLLOW_UPS}
            onPress={add}
          />
          <SettingsAction label="恢复默认短语" actionLabel="恢复默认" onPress={restoreDefaults} />
          <SettingsAction
            label={saved && !dirty ? "已保存" : dirty ? "有未保存的修改" : "没有修改"}
            error={
              incomplete
                ? "每个短语的按钮名称和插入的话都要填"
                : settings.saveError
                  ? `保存失败：${String(settings.saveError)}`
                  : null
            }
            actionLabel={settings.saving ? "保存中…" : "保存"}
            disabled={!dirty || incomplete || settings.saving}
            onPress={() => void save()}
          />
          {settings.saveError ? (
            <SettingsAction label="设置已在别处修改" actionLabel="放弃修改并重新读取" onPress={discard} />
          ) : null}
        </SettingsCard>
      </SettingsSection>
    </View>
  );
}
