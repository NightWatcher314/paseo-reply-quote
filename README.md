<p align="center"><img src="assets/icon.png" width="96" alt=""></p>

<h1 align="center">Reply Quote</h1>

<p align="center">Quote any part of an agent's reply in <a href="https://paseo.sh">Paseo</a>, on desktop, web, iOS and Android.</p>

<p align="center"><a href="#中文">中文说明</a></p>

![Reply Quote on desktop and phone](assets/hero.png)

When an agent's answer is long, "about the second point…" is ambiguous. Reply Quote puts the exact text you mean into the composer as a Markdown blockquote, with the cursor ready below it.

Unlike quote tools that only hook into the desktop selection, it covers both ways you use Paseo:

| | Desktop and web | iOS and Android |
| --- | --- | --- |
| How you pick | Select text in the chat (or optional **Quote** pill) | Tap blocks or sentences in a document-flow sheet |
| Quote | **Quote** button or <kbd>Q</kbd> | **Insert quote** or header **Insert (N)** |
| Quote with your own prompt | Phrase buttons or <kbd>1</kbd>–<kbd>9</kbd> | Phrase buttons under the sheet |
| Earlier replies | Scroll and select | **‹ Older**, with the question you asked shown for each turn |
| Edit before inserting | In the composer | In the sheet or in the composer |

## Install

```bash
paseo plugin add git:NightWatcher314/paseo-reply-quote
```

Once the plugin is in the [Paseo plugin registry](https://paseo.sh/plugins), you can also install it from the in-app plugin gallery. Requires Paseo 0.18.2 or later on both the daemon and the app.

## Desktop and web

Select text in an agent's reply and a theme-matched bar appears above it.

![Selection bar](assets/desktop-selection-bar.png)

- **Quote** (<kbd>Q</kbd>) inserts the selection as a quote at the cursor of that chat's composer and moves the cursor to a new line below it.
- **Copy** copies the selection.
- Each **phrase** (<kbd>1</kbd>–<kbd>9</kbd>) inserts the quote followed by your text, with the cursor at the end so you can keep typing.

![Quote with a phrase](assets/desktop-inserted.png)

The keys only work while the bar is showing and nothing editable has focus. With split panes or several tabs, the quote goes to the composer of the chat you selected from.

If you also want the **Quote** pill above the composer on desktop and web, turn on **Show quote pill on desktop** in **Settings → Plugins → Reply Quote**. On desktop it opens as a fixed-height popover scrolled to the bottom of the latest reply.

## iOS and Android

Phones do not let apps extend the system selection menu, so the plugin adds a **Quote** pill above the composer.

<p>
  <img src="assets/phone-quote-sheet.png" width="300" alt="Document-flow quote sheet in sentence mode with inline highlight and nested list indentation">
  <img src="assets/phone-inserted.png" width="300" alt="Quote inserted with a phrase">
</p>

- **Document-flow picker**: Replies keep their Markdown structure — headings, blockquotes, fenced code blocks with language badges, inline formatting (bold, italic, inline code), and nested lists where each item is individually pickable with real indentation. Selected items get a left accent bar and soft highlight while the inserted quote keeps the underlying Markdown.
- **Paragraphs and inline Sentences**: Switch between **Paragraphs** and **Sentences**. Sentence mode highlights sentences inline without breaking paragraphs or list indentation; adjacent sentences rejoin cleanly, and picking nested sub-items normalizes their indentation in the blockquote.
- **Quick insert and turn history**: Selecting items on mobile shows an **Insert (N)** pill in the header so you can insert without scrolling to the bottom. Page back through turns with **‹ Older** — each turn shows the question you asked and lets you expand its earlier intermediate messages.
- **Select all / Clear** act on the visible turn. **Edit** the quote before inserting, or tap a phrase at the bottom to insert it with your prompt.

## Settings

Open **Settings → Plugins → Reply Quote** to configure:

- **Show quote pill on desktop**: Optionally show the **Quote** composer pill on desktop and web alongside the selection bar.
- **Follow-up phrases**: Your own prompts to add below a quote, such as "Can you expand on this?" or "Write a test that covers this." The plugin starts with one example; add up to 9.

Settings are saved on the host, so all your devices share them.

![Plugin settings](assets/settings-phrases.png)

## Data and permissions

The plugin reads agent timelines through the Paseo app's connection to your host and stores its settings (phrases and the desktop pill toggle) on that host. It makes no other network requests and runs no commands. A quote stays in the composer until you send it. Copy writes to the system clipboard.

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

- **桌面端和网页端**：选中回复里的文字，上方弹出自动适配明暗主题的工具条：「引用」（<kbd>Q</kbd>）、「复制」，以及你自己的短语（<kbd>1</kbd>–<kbd>9</kbd>）。引用插在光标处，焦点和光标会自动移到输入框里。也可以在设置中开启「在桌面端显示引用胶囊」，在输入框上方同时使用引用弹层。
- **iOS 和 Android**：手机无法扩展系统的选择菜单，所以输入框上方有一个「引用」胶囊，点开是以 Markdown 文档流呈现的选段弹层——保留标题、引用块、带语言标签的代码块、行内样式以及可逐项勾选的嵌套列表缩进；支持「按段」和行内荧光高亮「按句」切换（连续句子自动重拼，单选嵌套子项自动归一缩进）；移动端选中后顶部会直接出现「插入 N」快捷按钮，无需滑到底部；支持「‹ 更早」跨轮次翻看（每轮展示你当时的提问，并可展开过程消息）、全选/清空以及插入前编辑。
- **设置**：在「设置 → 插件 → 引用回复」里可以开关「在桌面端显示引用胶囊」，并管理自己常用的追问短语（比如「这段能再展开说说吗？」）。短语初始自带一个示例，最多 9 个，设置保存在主机上，所有设备共用。

界面跟随 App 语言，支持中文和英文。安装：

```bash
paseo plugin add git:NightWatcher314/paseo-reply-quote
```

插件不发起额外的网络请求，也不运行任何命令。它通过 App 与主机的现有连接读取对话记录，设置存在主机的插件配置里。

## License

MIT
