<p align="center"><img src="assets/icon.png" width="96" alt="Reply Quote plugin icon"></p>

<h1 align="center">Reply Quote</h1>

<p align="center"><strong>Cross-platform reply quoting plugin for <a href="https://paseo.sh">Paseo</a>.</strong><br>Quote any part of an AI agent's reply as a Markdown blockquote into the composer on desktop, web, iOS, and Android.</p>

<p align="center"><a href="#中文">中文说明</a> · <a href="#install">Install</a> · <a href="#faq">FAQ</a></p>

![Reply Quote on desktop and phone](assets/hero.png)

**Reply Quote** (`paseo-reply-quote`) is a zero-dependency [Paseo](https://paseo.sh) plugin that lets you quote exact excerpts from an AI agent's reply directly into the chat composer as a Markdown blockquote, with the cursor placed below it for your follow-up.

When an agent's reply is long, referring to "the second point" or "that code snippet" creates ambiguity. Reply Quote inserts the exact passage you mean—preserving Markdown structure—and pairs it with optional one-tap follow-up phrases.

## At a glance

| Property | Details |
| --- | --- |
| Plugin ID | `paseo-reply-quote` |
| Platforms | Desktop, Web, iOS, Android |
| Requirements | Paseo `>= 0.18.2` (daemon and app) |
| Runtime dependencies | None (pure React Native + lightweight web DOM selection bar) |
| Shortcuts (desktop/web) | <kbd>Q</kbd> to quote, <kbd>1</kbd>–<kbd>9</kbd> to quote with a follow-up phrase, <kbd>Alt</kbd>+<kbd>Shift</kbd>+<kbd>Q</kbd> to open the quote sheet ([all keys](#keyboard-shortcuts)) |
| Languages | English, Simplified Chinese (follows Paseo app language) |
| Storage & privacy | Host-synced plugin settings only; zero external network requests, zero shell commands |
| License | MIT |

## Desktop vs. mobile workflow

Unlike quote tools that only hook into desktop text selection, Reply Quote adapts to how Paseo works on both form factors:

| Capability | Desktop and web | iOS and Android |
| --- | --- | --- |
| Pick text | Highlight text in chat (or optional **Quote** pill) | Tap paragraphs, list items, or inline sentences in a document-flow sheet |
| Insert quote | **Quote** button or <kbd>Q</kbd> | **Insert quote** or header **Insert (N)** |
| Quote with follow-up prompt | Phrase buttons or <kbd>1</kbd>–<kbd>9</kbd> | Phrase buttons at the bottom of the sheet |
| Earlier turns | Scroll and select | **‹ Older**, showing your prompt and expandable intermediate messages |
| Edit before inserting | Directly in the composer | In the quote sheet or in the composer |

## Install

Install from the CLI:

```bash
paseo plugin add git:NightWatcher314/paseo-reply-quote
```

You can also install **Reply Quote** from the in-app [Paseo plugin gallery](https://paseo.sh/plugins). Requires Paseo `0.18.2` or later on both the daemon and the app.

## Desktop and web

Highlight any text inside an agent's reply to reveal a theme-matched floating selection bar above it.

![Selection bar](assets/desktop-selection-bar.png)

- **Quote** (<kbd>Q</kbd>): Inserts the selection as a Markdown blockquote at the cursor of that chat's composer and moves the cursor to a new line below it.
- **Copy**: Copies the selected text to the system clipboard.
- **Follow-up phrases** (<kbd>1</kbd>–<kbd>9</kbd>): Inserts the quote followed by your custom prompt, leaving the cursor at the end so you can keep typing.

![Quote with a phrase](assets/desktop-inserted.png)

Shortcuts are active only while the bar is visible and no editable field has focus, and can be customized or disabled in settings. Selecting inside a code block preserves the fenced code block (with language tag), and inline code spans keep their backticks. Each completed reply also adds a **Quote reply** icon button beside Copy and Fork in its footer row to quote the whole reply into the composer (preferring raw Markdown from the timeline with DOM serialization as fallback; toggleable in settings). With split panes or multiple tabs, the quote always routes to the composer of the chat where you made the selection, and the bar wraps cleanly in narrow panes.

To also open the quote sheet on desktop and web, choose **Header icon button** or **Composer pill** under **Settings → Plugins → Reply Quote → Desktop & shortcuts**, or press <kbd>Alt</kbd>+<kbd>Shift</kbd>+<kbd>Q</kbd> (also **Open quote sheet** in the Command Center) in any chat. On desktop it opens as a fixed-height popover scrolled to the bottom of the latest reply, with the keys listed under [Keyboard shortcuts](#keyboard-shortcuts).

With several hosts connected in one window, the selection bar and the **Quote reply** buttons appear once, and each quote goes to the host that runs the chat. Chats on a host without Reply Quote enabled get no bar.

## Keyboard shortcuts

**Selection bar** (desktop and web, while the bar is showing and no editable field has focus):

| Key | Action |
| --- | --- |
| <kbd>Q</kbd> | Quote. The key can be changed in settings. |
| Copy key | Copy. Unset by default; pick a letter in settings. |
| <kbd>1</kbd>–<kbd>9</kbd> | Quote with follow-up phrase 1–9. Can be turned off in settings. |
| <kbd>Esc</kbd> | Close the bar. |

**Quote sheet** (desktop and web). <kbd>Alt</kbd>+<kbd>Shift</kbd>+<kbd>Q</kbd>, <kbd>O</kbd>, <kbd>←</kbd>/<kbd>→</kbd>, <kbd>A</kbd>, <kbd>C</kbd> and <kbd>Mod</kbd>+<kbd>Enter</kbd> are Paseo keybindings (Paseo 0.20 and later) and can be changed in Paseo's keyboard settings.

| Key | Action |
| --- | --- |
| <kbd>Alt</kbd>+<kbd>Shift</kbd>+<kbd>Q</kbd> | Open or close the quote sheet for the current chat |
| <kbd>O</kbd> | Show or hide the turn outline |
| <kbd>←</kbd> / <kbd>→</kbd> | Older / newer turn |
| <kbd>A</kbd> | Select all in the visible turn, or clear |
| <kbd>C</kbd> | Copy the quote |
| <kbd>Mod</kbd>+<kbd>Enter</kbd> or <kbd>Enter</kbd> | Insert the quote |
| <kbd>1</kbd>–<kbd>9</kbd> | Insert the quote with follow-up phrase 1–9 |
| <kbd>↑</kbd> / <kbd>↓</kbd>, <kbd>Space</kbd> | Move between blocks, toggle the focused block |
| <kbd>Esc</kbd> | Close the phrase menu, filter or outline, then the sheet |

In the outline, <kbd>↑</kbd>/<kbd>↓</kbd> move between turns and <kbd>Enter</kbd> jumps to one.

## iOS and Android

Mobile operating systems do not let apps extend the native text selection menu, so Reply Quote adds a **Quote** pill above the composer.

<p>
  <img src="assets/phone-quote-sheet.png" width="300" alt="Document-flow quote sheet in sentence mode with inline highlight and nested list indentation">
  <img src="assets/phone-inserted.png" width="300" alt="Quote inserted with a phrase">
</p>

- **Document-flow picker & line-level code selection**: Renders replies with their original Markdown structure—headings, blockquotes, fenced code blocks with language badges, inline formatting (bold, italic, inline code), and nested lists where each item is individually selectable with real indentation. Long code blocks (4+ lines) offer a **Pick lines** mode with line numbers so you can quote just a few lines and automatically re-wrap them in a fenced block.
- **Paragraphs, inline Sentences, and Filter**: Switch between **Paragraphs** and **Sentences**, or tap the search icon to filter blocks by keyword within the current turn. Sentence mode highlights individual sentences inline without breaking paragraphs or list indentation; adjacent sentences rejoin cleanly, and selecting nested sub-items normalizes their indentation in the blockquote.
- **Cross-turn history & horizontal phrase strip**: Browse earlier turns with **‹ Older**—selections persist across turns (with an explicit cross-turn count in the footer), and each turn shows a compact single-line prompt hint and expandable intermediate messages. Follow-up phrases sit in a single-row scrollable chip strip above the unified **Edit** and **Insert (N)** footer bar.
- **Select all, Clear, and Edit**: **Select all** and **Clear** act on the visible turn. Tap **Edit** to tweak the quote before inserting, or tap a phrase chip at the bottom to insert it with your prompt.

## Settings

Open **Settings → Plugins → Reply Quote** for two focused tabs:

- **Follow-up phrases**: Interactive phrase studio with live floating-bar & composer preview, up/down reordering (<kbd>1</kbd>–<kbd>9</kbd>), inline expand-to-edit cards, and one-tap starter templates (up to 9 phrases).
- **Desktop & shortcuts**: Choose desktop quote sheet entry (**Selection bar only**, **Header icon button**, or **Composer pill**), toggle the per-turn **Quote reply** footer button (on by default), toggle keyboard shortcuts, and customize the **Quote** key (default <kbd>Q</kbd>), optional **Copy** key, and <kbd>1</kbd>–<kbd>9</kbd> phrase keys with live keycap preview.

| Setting | Values | Default |
| --- | --- | --- |
| Follow-up phrases | Up to 9 label and text pairs | One starter phrase in the app language |
| Desktop quote sheet entry | Selection bar only, Header icon button, Composer pill | Selection bar only |
| Quote reply button under each reply | On, off | On |
| Selection bar shortcuts | On, off | On |
| Quote key | A letter A–Z | <kbd>Q</kbd> |
| Copy key | A letter A–Z, or none | None |
| Phrase keys <kbd>1</kbd>–<kbd>9</kbd> | On, off | On |

The desktop entry, the Quote reply button and the shortcuts apply to desktop and web; iOS and Android always show the composer pill. Settings are stored on the Paseo host and shared automatically across all connected devices.

![Plugin settings](assets/settings-phrases.png)

## Data and permissions

Reply Quote reads agent timelines exclusively through the Paseo app's existing connection to your host and stores its settings (follow-up phrases, desktop quote sheet entry, the Quote reply button and the selection bar shortcuts) on that host. It makes no external network requests and executes no commands. Quoted text stays in your composer until you send it. **Copy** writes to the system clipboard.

## FAQ

**Why do iOS and Android use a quote sheet instead of the system selection menu?**  
iOS and Android do not expose APIs for apps to inject custom actions into the system text selection popover reliably inside chat timelines. The composer **Quote** pill opens a native document-flow sheet that lets you pick whole paragraphs, nested list items, or individual sentences in one tap.

**Does Reply Quote keep Markdown formatting?**  
Yes. On mobile (and in the desktop quote sheet), headings, code blocks, inline code, bold/italic styles, and nested list indentation are preserved in the inserted Markdown blockquote, with relative indentation normalized when you pick nested sub-items.

**How do custom follow-up phrases sync across devices?**  
Follow-up phrases and plugin settings are stored in your Paseo host's plugin settings, so every desktop, web, iOS, and Android client connected to that host shares the same phrases.

**Does it work with split panes or multiple open chats?**  
Yes. Selecting text in any pane or tab inserts the quote into that specific chat's composer.

**Does it work with several hosts connected?**  
Yes. Enable Reply Quote on each host whose chats you want to quote from. The window shows one selection bar, and each quote goes to the composer on the host that runs the chat.

**Does Reply Quote send data to any third-party service?**  
No. It has zero runtime dependencies, makes no external network requests, and runs no commands.

## More Paseo plugins

Companion plugins from the same author that pair well with Reply Quote:

- **[Tree Sidebar](https://github.com/NightWatcher314/paseo-tree-sidebar)** — Agent tree sidebar that nests sub-agents, background tasks, and linked git worktrees under their parent session, with inline search, filtering, pins, and folding.
- **[Custom Title](https://github.com/NightWatcher314/paseo-custom-title)** — Customize global workspace title prompts across all workspaces (including non-Git directories), reusing Paseo's Metadata Generation model.
- **[Live Browser](https://github.com/NightWatcher314/paseo-live-browser)** — Shared live Chromium browser on the daemon host that agents drive while you watch and take over from desktop or phone.
- **[Usage Bridge](https://github.com/NightWatcher314/paseo-usage-bridge)** — Bridge any executable script into Paseo Usage to track quotas, rolling windows, and balances from relays or custom APIs.
- **[Paseo Loader](https://github.com/NightWatcher314/paseo-loader)** — Replace Paseo's working dot loader with a spinning symbol, cycling status words, and pulsing dots.

## Development

```bash
npm install
npm run typecheck
npm test
paseo plugin add /absolute/path/to/paseo-reply-quote
paseo plugin reload paseo-reply-quote
```

`client/web.ts` implements the DOM floating selection bar and per-turn Quote buttons for desktop and web, shared by every installation in the window through `client/web-registry.ts`. All other UI is React Native and runs across desktop, web, iOS, and Android.

See [docs/overview.md](docs/overview.md) for the plugin's parts, main flows, settings storage, and release process.

---

## 中文

**Reply Quote**（`paseo-reply-quote`）是一款面向 [Paseo](https://paseo.sh) 的跨平台回复引用插件，支持 **桌面端、网页端、iOS 和 Android**。它能把 Agent 回复里的任意片段以 Markdown 引用块的形式插入输入框，并将光标自动移至引用下方，避免「第二点那里……」「上面那段代码……」这类指代不清的追问。

### 核心特性与规格

- **插件 ID**：`paseo-reply-quote`（要求 Paseo `>= 0.18.2`，零运行时依赖）
- **桌面端和网页端**：在回复里划词选中文字，上方弹出自动适配明暗主题的悬浮工具条——支持「引用」（默认 <kbd>Q</kbd>，可自定义）、「复制」（可设快捷键）和最多 9 条自定义追问短语（<kbd>1</kbd>–<kbd>9</kbd> 可开关）。每条已完成回复的底部操作栏（Copy 与 Fork 之间）还提供「引用整条回复」图标按钮，一键引用整条回复（优先从时间线还原原始 Markdown，失败时回退到 DOM 序列化，默认开启、可在设置中开关）。划选代码块或行内代码时自动保留代码围栏与反引号，窄分屏下工具条自动折行；分屏或多标签页下精准插入当前对话的输入框；桌面端引用弹层入口支持「仅划词 / 顶栏图标按钮 / 输入框上方胶囊」三选一，也可以在任意对话按 <kbd>Alt</kbd>+<kbd>Shift</kbd>+<kbd>Q</kbd>（或在命令中心选择「打开引用弹层」）打开，弹层内快捷键见下方「快捷键」。同一窗口连接多台主机时只出现一个工具条，引用进入运行该对话的主机的输入框；未启用本插件的主机上的对话不弹工具条。
- **iOS 和 Android**：针对手机无法扩展系统选区菜单的限制，在输入框上方提供「引用」胶囊。点开是以紧凑 Markdown 文档流呈现的选段弹层，保留标题、引用块、带语言标签的代码块、行内样式与嵌套列表缩进；长代码块（4 行以上）支持切换「按行选」精准摘取局部代码并自动补齐围栏；支持「按段」、行内高亮「按句」与关键词筛选；底部提供单行可横滑短语条与统一的「编辑 / 插入 (N)」操作栏，支持「‹ 更早」跨轮次累积勾选。
- **分 Tab 设置面板与多端同步**：在「设置 → 插件 → Reply Quote」中分为「追问短语」与「桌面端与快捷键」两个 Tab，支持实时悬浮条与输入框效果预览、上下调序、一键快捷模板、桌面入口三选一、每轮底部引用按钮开关与快捷键自定义；配置保存在 Paseo 主机上，所有设备共用。插件不发起外部网络请求，也不运行任何命令，界面跟随 App 语言支持英文和简体中文。

### 快捷键

**划词工具条**（桌面端和网页端，工具条显示且焦点不在可编辑区域时）：<kbd>Q</kbd> 引用（可改键）；复制键默认未设置，可在设置中指定字母；<kbd>1</kbd>–<kbd>9</kbd> 带第 1–9 条追问短语引用（可关闭）；<kbd>Esc</kbd> 关闭工具条。

**引用弹层**（桌面端和网页端）：

| 按键 | 作用 |
| --- | --- |
| <kbd>Alt</kbd>+<kbd>Shift</kbd>+<kbd>Q</kbd> | 打开或关闭当前对话的引用弹层 |
| <kbd>O</kbd> | 显示或隐藏轮次大纲 |
| <kbd>←</kbd> / <kbd>→</kbd> | 更早 / 更新的一轮 |
| <kbd>A</kbd> | 全选本轮或清空 |
| <kbd>C</kbd> | 复制引用 |
| <kbd>Mod</kbd>+<kbd>Enter</kbd> 或 <kbd>Enter</kbd> | 插入引用 |
| <kbd>1</kbd>–<kbd>9</kbd> | 带第 1–9 条追问短语插入 |
| <kbd>↑</kbd> / <kbd>↓</kbd>、<kbd>Space</kbd> | 在段落间移动、勾选当前段落 |
| <kbd>Esc</kbd> | 依次关闭短语菜单、筛选或大纲，最后关闭弹层 |

大纲中 <kbd>↑</kbd>/<kbd>↓</kbd> 切换轮次，<kbd>Enter</kbd> 跳转。<kbd>Alt</kbd>+<kbd>Shift</kbd>+<kbd>Q</kbd>、<kbd>O</kbd>、<kbd>←</kbd>/<kbd>→</kbd>、<kbd>A</kbd>、<kbd>C</kbd> 与 <kbd>Mod</kbd>+<kbd>Enter</kbd> 是 Paseo 快捷键（Paseo 0.20 起），可在 Paseo 的快捷键设置中修改。

### 设置项

| 设置 | 取值 | 默认 |
| --- | --- | --- |
| 追问短语 | 最多 9 条（名称 + 文本） | 一条跟随 App 语言的示例短语 |
| 桌面端引用弹层入口 | 仅划词、顶栏图标按钮、输入框上方胶囊 | 仅划词 |
| 每轮底部「引用整条回复」按钮 | 开、关 | 开 |
| 划词工具条快捷键 | 开、关 | 开 |
| 引用键 | 字母 A–Z | <kbd>Q</kbd> |
| 复制键 | 字母 A–Z 或不设 | 不设 |
| 数字键 <kbd>1</kbd>–<kbd>9</kbd> | 开、关 | 开 |

入口、底部按钮和快捷键只作用于桌面端和网页端；iOS 与 Android 始终显示输入框上方的胶囊。设置保存在主机上，连接同一主机的所有设备共用。

### 安装

```bash
paseo plugin add git:NightWatcher314/paseo-reply-quote
```

也可以在 Paseo 应用内的插件市场搜索 **Reply Quote** 直接安装。

### 更多 Paseo 插件

同作者的其他 Paseo 插件，可与 Reply Quote 搭配使用：

- **[Tree Sidebar](https://github.com/NightWatcher314/paseo-tree-sidebar)** — 多代理树形侧边栏，将子代理、后台任务和跨 worktree 会话按血缘嵌套展示，支持内联搜索筛选、置顶与折叠。
- **[Custom Title](https://github.com/NightWatcher314/paseo-custom-title)** — 跨所有工作区（含非 Git 目录）自定义全局标题生成提示词，复用 Paseo 元数据生成模型。
- **[Live Browser](https://github.com/NightWatcher314/paseo-live-browser)** — 宿主机共享实时 Chromium 浏览器，Agent 自动操作的同时你可以在桌面或手机实时观看并随时接管。
- **[Usage Bridge](https://github.com/NightWatcher314/paseo-usage-bridge)** — 将任意可执行脚本接入 Paseo 用量面板，统一监控中转站、第三方服务商或自定义 API 的配额、窗口与余额。
- **[Paseo Loader](https://github.com/NightWatcher314/paseo-loader)** — 将 Paseo 生成回复时的默认点阵替换为旋转符号、轮播状态词与脉冲三点，支持自定义词库与主题配色。

## License

MIT
