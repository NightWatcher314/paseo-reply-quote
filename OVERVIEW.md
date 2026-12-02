Reply Quote lets you quote part of an agent's reply when you write your next message. The quote goes into the composer as a Markdown blockquote, so the agent sees exactly which part you mean. It works on desktop, in the browser, and in the iOS and Android apps.

## On desktop and web

Select text in an agent's reply. A small bar appears above the selection:

- **Quote** (or press <kbd>Q</kbd>) inserts the selection as a quote at the cursor in that chat's composer, then puts the cursor on a new line below it.
- **Copy** copies the selection.
- Your **phrases** (or press <kbd>1</kbd>–<kbd>9</kbd>) insert the quote followed by a line of your own, such as "Can you expand on this?". You can edit it before sending.

The keys work only while the bar is showing and nothing editable has focus, so typing is never affected. When a chat is split or several tabs are open, the quote goes to the composer of the chat you selected from.

## On iOS and Android

Phones cannot extend the system text selection menu, so the plugin adds a **Quote** pill above the composer. It opens a sheet with the agent's replies:

- Pick whole **paragraphs**, or switch to **sentences** to quote just one or two lines.
- Go back through earlier turns. Each turn shows the question you asked, and you can expand the intermediate messages of a turn.
- **Select all** and **Clear** work on the visible turn. Picked blocks show in full, without Markdown symbols.
- **Edit** the quote before inserting it, or insert it with one of your phrases.

## Phrases

Phrases are your own prompts to add below a quote. Manage them in **Settings → Plugins → Reply Quote**. You get one example phrase to start. You can rename it, change it, delete it, or add up to 9. Phrases are saved on the host, so every device connected to that host uses the same list.

## Data and permissions

The plugin reads agent timelines through the Paseo app's own connection to your host, and saves phrases in the plugin's settings on that host. It makes no other network requests and runs no commands. The quote stays in the composer until you send it. When you send, it goes to the agent's provider like any other message. Copy writes to the system clipboard.

Requires Paseo 0.18.2 or later. The interface is in English and Simplified Chinese and follows the app's language.
