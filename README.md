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
| Shortcuts (desktop/web) | <kbd>Q</kbd> to quote, <kbd>1</kbd>–<kbd>9</kbd> to quote with a follow-up phrase |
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

To also open the quote sheet on desktop and web, choose **Header icon button** or **Composer pill** under **Settings → Plugins → Reply Quote → Desktop & shortcuts**. On desktop it opens as a fixed-height popover scrolled to the bottom of the latest reply, with keyboard navigation (<kbd>↑</kbd>/<kbd>↓</kbd>, <kbd>Space</kbd>, <kbd>Enter</kbd>, <kbd>Esc</kbd>).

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

Settings are stored on the Paseo host and shared automatically across all connected devices.

![Plugin settings](assets/settings-phrases.png)

## Data and permissions

Reply Quote reads agent timelines exclusively through the Paseo app's existing connection to your host and stores its configuration (follow-up phrases and the desktop pill toggle) on that host. It makes no external network requests and executes no commands. Quoted text stays in your composer until you send it. **Copy** writes to the system clipboard.

## FAQ

**Why do iOS and Android use a quote sheet instead of the system selection menu?**  
iOS and Android do not expose APIs for apps to inject custom actions into the system text selection popover reliably inside chat timelines. The composer **Quote** pill opens a native document-flow sheet that lets you pick whole paragraphs, nested list items, or individual sentences in one tap.

**Does Reply Quote keep Markdown formatting?**  
Yes. On mobile (and in the desktop quote sheet), headings, code blocks, inline code, bold/italic styles, and nested list indentation are preserved in the inserted Markdown blockquote, with relative indentation normalized when you pick nested sub-items.

**How do custom follow-up phrases sync across devices?**  
Follow-up phrases and plugin settings are stored in your Paseo host's plugin settings, so every desktop, web, iOS, and Android client connected to that host shares the same phrases.

**Does it work with split panes or multiple open chats?**  
Yes. Selecting text in any pane or tab inserts the quote into that specific chat's composer.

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

`client/web.ts` implements the DOM floating selection bar for desktop and web. All other UI is React Native and runs across desktop, web, iOS, and Android.

See [docs/overview.md](docs/overview.md) for the plugin's parts, main flows, settings storage, and release process.

---

## 中文

**Reply Quote**（`paseo-reply-quote`）是一款面向 [Paseo](https://paseo.sh) 的跨平台回复引用插件，支持 **桌面端、网页端、iOS 和 Android**。它能把 Agent 回复里的任意片段以 Markdown 引用块的形式插入输入框，并将光标自动移至引用下方，避免「第二点那里……」「上面那段代码……」这类指代不清的追问。

### 核心特性与规格

- **插件 ID**：`paseo-reply-quote`（要求 Paseo `>= 0.18.2`，零运行时依赖）
- **桌面端和网页端**：在回复里划词选中文字，上方弹出自动适配明暗主题的悬浮工具条——支持「引用」（默认 <kbd>Q</kbd>，可自定义）、「复制」（可设快捷键）和最多 9 条自定义追问短语（<kbd>1</kbd>–<kbd>9</kbd> 可开关）。每条已完成回复的底部操作栏（Copy 与 Fork 之间）还提供「引用整条回复」图标按钮，一键引用整条回复（优先从时间线还原原始 Markdown，失败时回退到 DOM 序列化，默认开启、可在设置中开关）。划选代码块或行内代码时自动保留代码围栏与反引号，窄分屏下工具条自动折行；分屏或多标签页下精准插入当前对话的输入框；桌面端引用弹层入口支持「仅划词 / 顶栏图标按钮 / 输入框上方胶囊」三选一，并支持键盘导航（<kbd>↑</kbd>/<kbd>↓</kbd>、<kbd>Space</kbd>、<kbd>Enter</kbd>）。
- **iOS 和 Android**：针对手机无法扩展系统选区菜单的限制，在输入框上方提供「引用」胶囊。点开是以紧凑 Markdown 文档流呈现的选段弹层，保留标题、引用块、带语言标签的代码块、行内样式与嵌套列表缩进；长代码块（4 行以上）支持切换「按行选」精准摘取局部代码并自动补齐围栏；支持「按段」、行内高亮「按句」与关键词筛选；底部提供单行可横滑短语条与统一的「编辑 / 插入 (N)」操作栏，支持「‹ 更早」跨轮次累积勾选。
- **分 Tab 设置面板与多端同步**：在「设置 → 插件 → Reply Quote」中分为「追问短语」与「桌面端与快捷键」两个 Tab，支持实时悬浮条与输入框效果预览、上下调序、一键快捷模板、桌面入口三选一、每轮底部引用按钮开关与快捷键自定义；配置保存在 Paseo 主机上，所有设备共用。插件不发起外部网络请求，也不运行任何命令，界面跟随 App 语言支持英文和简体中文。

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
