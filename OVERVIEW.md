Reply Quote lets you quote part of an agent's reply when you write your next message. The quote goes into the composer as a Markdown blockquote, so the agent sees exactly which part you mean. It works on desktop, in the browser, and in the iOS and Android apps.

## On desktop and web

Select text in an agent's reply. A small bar matching Paseo's light or dark theme appears above the selection:

- **Quote** (or press <kbd>Q</kbd>) inserts the selection as a quote at the cursor in that chat's composer, then puts the cursor on a new line below it.
- **Copy** copies the selection.
- Your **phrases** (or press <kbd>1</kbd>–<kbd>9</kbd>) insert the quote followed by a line of your own, such as "Can you expand on this?". You can edit it before sending.

The keys work only while the bar is showing and nothing editable has focus, so typing is never affected, and every shortcut can be customized or turned off in settings. Selecting inside code blocks preserves fenced code (with language tags) and inline code keeps its backticks, while the floating bar wraps cleanly in narrow panes. Each completed reply also includes a **Quote reply** icon button beside Copy and Fork in its footer row to quote the full reply into the composer (preferring the original Markdown from the timeline, falling back to DOM serialization; toggleable in settings). When a chat is split or several tabs are open, the quote goes to the composer of the chat you selected from. You can also choose **Header icon button** or **Composer pill** in settings to open the quote sheet on desktop and web too (with <kbd>↑</kbd>/<kbd>↓</kbd>, <kbd>Space</kbd>, <kbd>Enter</kbd> keyboard navigation).

## On iOS and Android

Phones cannot extend the system text selection menu, so the plugin adds a **Quote** pill above the composer. It opens a compact document-flow sheet with the agent's replies:

- Pick whole **paragraphs**, individual nested list items, or switch long code blocks (4+ lines) into **Pick lines** mode to quote exact line ranges with automatic Markdown fencing, or switch to **sentences** to highlight individual sentences inline without breaking document structure.
- Filter blocks in the current turn by keyword with the search button in the header.
- Go back through earlier turns with selections preserved across turns (with a cross-turn count in the footer). Each turn shows a compact single-line prompt hint and expandable intermediate messages.
- **Select all** and **Clear** work on the visible turn. Nested list items normalize their indentation when quoted, and the inserted quote keeps the underlying Markdown.
- Swipe through your follow-up phrases in a single-row chip strip above the unified **Edit** and **Insert (N)** footer bar.

## Settings

Manage plugin settings in **Settings → Plugins → Reply Quote** across two tabs:

- **Follow-up phrases**: An interactive phrase studio with live selection-bar & composer preview, up/down reordering for shortcuts <kbd>1</kbd>–<kbd>9</kbd>, inline expand-to-edit cards, and one-tap starter templates (up to 9 phrases).
- **Desktop & shortcuts**: Pick the desktop quote sheet entry (**Selection bar only**, **Header icon button**, or **Composer pill**), toggle the per-turn **Quote reply** footer button (on by default), toggle shortcuts on or off, and customize the Quote key, optional Copy key, and <kbd>1</kbd>–<kbd>9</kbd> phrase keys.

Settings are saved on the host, so every device connected to that host uses the same configuration.

## Data and permissions

The plugin reads agent timelines through the Paseo app's own connection to your host, and saves its settings on that host. It makes no other network requests and runs no commands. The quote stays in the composer until you send it. When you send, it goes to the agent's provider like any other message. Copy writes to the system clipboard.

Requires Paseo 0.18.2 or later. The interface is in English and Simplified Chinese and follows the app's language.

## More Paseo plugins

Companion plugins from the same author that pair well with Reply Quote:

- **[Tree Sidebar](https://github.com/NightWatcher314/paseo-tree-sidebar)** — Agent tree sidebar that nests sub-agents, background tasks, and linked git worktrees under their parent session, with inline search, filtering, pins, and folding.
- **[Custom Title](https://github.com/NightWatcher314/paseo-custom-title)** — Customize global workspace title prompts across all workspaces (including non-Git directories), reusing Paseo's Metadata Generation model.
- **[Live Browser](https://github.com/NightWatcher314/paseo-live-browser)** — Shared live Chromium browser on the daemon host that agents drive while you watch and take over from desktop or phone.
- **[Usage Bridge](https://github.com/NightWatcher314/paseo-usage-bridge)** — Bridge any executable script into Paseo Usage to track quotas, rolling windows, and balances from relays or custom APIs.
- **[Paseo Loader](https://github.com/NightWatcher314/paseo-loader)** — Replace Paseo's working dot loader with a spinning symbol, cycling status words, and pulsing dots.
