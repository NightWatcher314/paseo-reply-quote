<p align="center"><img src="assets/icon.png" width="96" alt=""></p>

<h1 align="center">Reply Quote</h1>

<p align="center">Quote any part of an agent's reply in <a href="https://paseo.sh">Paseo</a>, on desktop, web, iOS and Android.</p>

<p align="center"><a href="#中文">中文说明</a></p>

![Reply Quote on desktop and phone](assets/hero.png)

When an agent's answer is long, "about the second point…" is ambiguous. Reply Quote puts the exact text you mean into the composer as a Markdown blockquote, with the cursor ready below it.

Unlike quote tools that only hook into the desktop selection, it covers both ways you use Paseo:

| | Desktop and web | iOS and Android |
| --- | --- | --- |
| How you pick | Select text in the chat | Tap paragraphs or sentences in a quote sheet |
| Quote | **Quote** button or <kbd>Q</kbd> | **Insert quote** |
| Quote with your own prompt | Phrase buttons or <kbd>1</kbd>–<kbd>9</kbd> | Phrase buttons under the sheet |
| Earlier replies | Scroll and select | **‹ Older**, with the question you asked shown for each turn |
| Edit before inserting | In the composer | In the sheet or in the composer |

## Install

```bash
paseo plugin add git:NightWatcher314/paseo-reply-quote
```

Once the plugin is in the [Paseo plugin registry](https://paseo.sh/plugins), you can also install it from the in-app plugin gallery. Requires Paseo 0.18.2 or later on both the daemon and the app.

## Desktop and web

Select text in an agent's reply and a bar appears above it.

![Selection bar](assets/desktop-selection-bar.png)

- **Quote** (<kbd>Q</kbd>) inserts the selection as a quote at the cursor of that chat's composer and moves the cursor to a new line below it.
- **Copy** copies the selection.
- Each **phrase** (<kbd>1</kbd>–<kbd>9</kbd>) inserts the quote followed by your text, with the cursor at the end so you can keep typing.

![Quote with a phrase](assets/desktop-inserted.png)

The keys only work while the bar is showing and nothing editable has focus. With split panes or several tabs, the quote goes to the composer of the chat you selected from.

## iOS and Android

Phones do not let apps extend the system selection menu, so the plugin adds a **Quote** pill above the composer.

<p>
  <img src="assets/phone-quote-sheet.png" width="300" alt="Quote sheet in sentence mode">
  <img src="assets/phone-inserted.png" width="300" alt="Quote inserted with a phrase">
</p>

- Switch between **Paragraphs** and **Sentences**. Picking adjacent sentences joins them back as they were written.
- Page back through turns with **‹ Older**. Each turn shows the question you asked, and you can expand the turn's intermediate messages.
- **Select all** and **Clear** act on the visible turn. Picked blocks show in full, with Markdown symbols hidden; the quote itself keeps the Markdown.
- **Edit** the quote before inserting, or tap a phrase to insert it with your prompt.

## Phrases

Phrases are your own prompts to add below a quote, such as "Can you expand on this?" or "Write a test that covers this." Manage them in **Settings → Plugins → Reply Quote**. The plugin starts with one example; add up to 9. They are saved on the host, so all your devices share them.

![Phrase settings](assets/settings-phrases.png)

## Data and permissions

The plugin reads agent timelines through the Paseo app's connection to your host and stores phrases in the plugin's host settings. It makes no other network requests and runs no commands. A quote stays in the composer until you send it. Copy writes to the system clipboard.

## Development

```bash
npm install
npm run typecheck
paseo plugin add /absolute/path/to/paseo-reply-quote
paseo plugin reload paseo-reply-quote
```

The plugin has no runtime dependencies. `client/web.ts` holds the DOM code for the desktop and web selection bar. Everything else is React Native and runs on every platform.

---

## 中文

在 [Paseo](https://paseo.sh) 里引用 Agent 回复的任意部分。**桌面端、网页端、iOS 和 Android 都能用。**

Agent 的回答很长时，只说「第二点那里……」容易有歧义。引用回复会把你指的原文以 Markdown 引用块的形式放进输入框，光标停在引用下方，直接接着写就行。

很多引用工具只支持桌面端选中文字。这个插件在两种使用方式下都能引用：

- **桌面端和网页端**：选中回复里的文字，上方弹出工具条：「引用」（<kbd>Q</kbd>）、「复制」，以及你自己的短语（<kbd>1</kbd>–<kbd>9</kbd>）。引用插在光标处，焦点和光标会自动移到输入框里。
- **iOS 和 Android**：手机无法扩展系统的选择菜单，所以输入框上方有一个「引用」胶囊，点开后可以按段或按句勾选，往前翻看更早的轮次（每轮会显示你当时的提问），全选本轮或清空，插入前还能编辑。
- **短语**：在「设置 → 插件 → 引用回复」里写你自己常用的追问，比如「这段能再展开说说吗？」。引用后会自动接在下面。初始只带一个示例，最多 9 个，保存在主机上，所有设备共用。

界面跟随 App 语言，支持中文和英文。安装：

```bash
paseo plugin add git:NightWatcher314/paseo-reply-quote
```

插件不发起额外的网络请求，也不运行任何命令。它通过 App 与主机的现有连接读取对话记录，短语存在主机的插件设置里。

## License

MIT
