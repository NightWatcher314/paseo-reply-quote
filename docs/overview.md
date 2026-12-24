# Reply Quote: overview

This document describes what the plugin consists of and how its parts connect. User-facing usage is in [README.md](../README.md); the plugin listing page shipped in the package is [OVERVIEW.md](../OVERVIEW.md) and [OVERVIEW.zh-CN.md](../OVERVIEW.zh-CN.md).

## What it is

Reply Quote (`paseo-reply-quote`) is a [Paseo](https://paseo.sh) plugin for people who chat with agents in the Paseo app. It inserts an excerpt of an agent reply into that chat's composer as a Markdown blockquote, optionally followed by a saved follow-up phrase. It has three entry surfaces:

- a floating selection bar over highlighted chat text (web and desktop only);
- a per-turn Quote icon button beside Copy and Fork in each completed reply's footer row (web and desktop only, on by default, toggleable in settings);
- a quote sheet that lists replies as selectable blocks (always on iOS and Android through a composer pill; optional on web and desktop through a header button or composer pill, and through the `open-sheet` action).

The plugin manifest `paseo-plugin.json` requires Paseo `>=0.18.2`. The code probes the host at start and uses newer APIs when they exist (see [Host capabilities](#host-capabilities)).

## Parts

| Path | Responsibility |
| --- | --- |
| `paseo-plugin.json` | Plugin manifest: id, name, description and its `zh-CN` translation, icon, listing media, Paseo version requirement. |
| `index.server.ts` | Server entry. Registers the `quote` settings definition with the Paseo host and nothing else. |
| `index.client.tsx` | Client entry. Detects host capabilities and registers every contribution: settings screen, composer pill, header buttons, selection bar, actions, keybindings and the Command Center item. Returns one cleanup that removes them all. |
| `shared/settings.ts` | The `quote` settings definition (zod schema, scope `host`, version 1) and the helpers that resolve stored values into effective ones. Imported by both entries. |
| `client/web.ts` | Selection bar and per-turn footer Quote button for web and desktop, built with plain DOM outside React. Finds the selected or completed reply, asks the registry which installation owns its chat, resolves raw Markdown or serializes DOM fallback, handles shortcut keys, and writes into the composer. A no-op on iOS and Android. |
| `client/web-registry.ts` | The window-wide registry on `globalThis` that every installation joins. The first one mounts the selection bar and footer buttons, the last one to leave removes them, and `owner(agentId)` picks the installation whose host runs a chat. |
| `client/quote-sheet.tsx` | The quote sheet React Native component: loads timeline pages, renders blocks, tracks selection across turns, and inserts or copies the result. Used as a popover and as a modal. |
| `client/replies.ts` | Pure functions that group timeline entries into turns (`collectReplies`) and merge older or newer pages. |
| `client/blocks.ts` | Pure Markdown functions: split a reply into quotable blocks, sentences and code lines; join selected blocks; build the blockquote; append it to an existing draft. |
| `client/insert.ts` | `insertQuote`: appends the blockquote to a composer through the Paseo composer API and moves the cursor to the end. |
| `client/sheet-host.ts` | Host capability detection, sheet layout per surface, action ids, action scopes, default keybindings, and the store that decides which pill instance hosts the modal sheet. |
| `client/settings-screen.tsx` | Settings screen with the follow-up phrase editor and the desktop entry and shortcut options. |
| `client/i18n.ts` | English and `zh-CN` strings, default follow-up phrases and phrase templates. |
| `tests/` | Node test runner suites for `blocks`, `replies`, `settings`, `sheet-host` and `web-registry`; `resolve-ts.mjs` resolves extensionless relative imports to `.ts`. |
| `assets/` | Icon and the screenshots referenced by the manifest, README and listing page. |

There is no `server/` directory and no build output: Paseo loads the TypeScript entries directly.

## Main flows

### One bar per window (web and desktop)

Paseo evaluates the client bundle once per connected host that has the plugin enabled, all in the same window, and each installation's `client` reaches only its own host's agents.

1. When `Platform.OS === "web"`, `contributeWebQuote` (`index.client.tsx`) joins the registry in `client/web-registry.ts` (`joinWebQuote`) with a member that wraps its `client`: `owns`, `quote`, `resolveMarkdown`, its host's phrases and shortcuts, and its `turnQuoteButton` setting.
2. The first member to join runs `installWebQuote` (`client/web.ts`), which mounts the selection bar listeners and the footer button observer once. Later members only join; leaving the plugin (unload or disable) leaves the registry, and the last member to leave removes the bar, the buttons and the listeners.
3. `owner(agentId)` returns the first member whose `client.composers({ agentId })` names the agent, or for `null`, whose `client.composers({ focused: true })` is non-empty. Paseo resolves both only for agents of that installation's host, so this is the host check.

The registry key carries a shape version (`paseo-reply-quote.web-quote.v1`). Installations of an older plugin version that predates the registry still mount their own bar.

### Selection bar (web and desktop)

1. `web.ts` listens on `document` for `mouseup`, `keydown`, `keyup`, `selectionchange` and `scroll`. A selection inside an element with `data-testid="assistant-message"` or `data-testid="user-message"` is a candidate.
2. The agent id comes from the selected `workspace-tab-agent_<id>` tab of the nearest pane. The bar shows only when the registry has an owner for it, and then uses that owner's phrases, shortcuts and language. A chat on a host without the plugin gets no bar.
3. On Quote or a phrase, `web.ts` first writes into the nearest visible `[data-composer-input]` field, the textarea marker of Paseo 0.21 and earlier. Paseo 0.22 replaced the composer with a rich-text editor without that marker, so there the owner's `quote` resolves the composer with `client.composers({ agentId })` (or the focused composer) and calls `insertQuote`. If both fail, the quote goes to the clipboard and the bar says so.
4. Each time the bar opens it asks the owner to re-read its settings over `settingsRpc(quoteSettings.id).read`, so phrases, shortcuts and the desktop entry follow the saved settings. Saving in the settings screen on web applies the new values immediately through `onSettingsApplied`.

The selection bar and per-turn footer Quote button depend on Paseo's DOM markers (`data-testid` values, and `data-composer-input` on older apps), not only on the plugin API.

### Per-turn footer Quote button (web and desktop)

1. `installTurnQuoteButtons` (`client/web.ts`) observes `document.body` via `MutationObserver` (throttled with `requestAnimationFrame`) and injects a compact Quote icon button into each completed `[data-testid="turn-footer"]` row beside Copy and Fork, when the chat's owner has `turnQuoteButton` on (default `true`). Running turns (`[data-testid="turn-working-indicator"]`), turns without a preceding `[data-testid="assistant-message"]` and chats with no owner are skipped. A registry change (a member joining or leaving, or the setting toggled) rechecks every footer and removes buttons that are no longer wanted.
2. On click (or Enter/Space), it reads the turn's preceding `[data-testid="assistant-message"]`, asks the owner's `resolveMarkdown` to match it with `matchAssistantMarkdown` (`client/replies.ts`) against `paseo.agents.ref(agentId).timeline.refetch` and recover exact raw Markdown without touching the clipboard, and falls back to DOM-to-Markdown serialization (`serializeFragment`) when unmatched.
3. The result is inserted through `insertIntoComposer` on older apps or the owner's `quote`, then the clipboard, matching the selection bar behavior.

### Quote sheet

1. The sheet opens from the composer pill, a header button popover, or the `open-sheet` action (default `Alt+Shift+Q`, also listed in the Command Center), which opens it as a modal.
2. `QuoteSheet` loads the agent timeline with `paseo.agents.ref(agentId).timeline.refetch` (`projection: "projected"`, `wholeTurns: true`): the tail first, then older pages on demand. If the newest turn has no assistant reply yet it loads one older page.
3. `collectReplies` groups entries into visual turns, matching Paseo 0.22.0. Every `user_message` starts a new turn even when sharing a runtime `turnId`; daemon-delivered prompt tool calls (`heartbeat`, `agent_message`, `agent_finished`, `agent_errored`, `agent_needs_permission`, `agent_closed`) still group by `turnId` when present. The last assistant message of a turn is its `final` reply; earlier ones are `steps`.
4. `splitBlocks` turns each message into blocks (text, list item, heading, quote, table, code); sentence and code-line modes split blocks further.
5. Insert joins the selected blocks, and `insertQuote` appends the blockquote and optional phrase to the composer returned by `useComposers({ agentId })`.

Each installation renders the sheet only for its own host's agents (its pill, header buttons and actions), so the sheet needs no cross-host routing.

On Paseo 0.20 and later a compact popover is a bottom sheet with a raw canvas: Paseo sizes the sheet from the one ScrollView the plugin renders through `ScrollView` from `@getpaseo/plugin/client/ui`, up to 80% of the window, and long replies scroll inside it. The sheet therefore keeps the reply list as its only such ScrollView on compact layouts; the follow-up list in the insert menu grows the footer instead (`phraseListScrolls`). Plugin versions up to 1.4.6 relied on the outer sheet scrolling, which these Paseo versions no longer do, so long replies could not scroll there.

### Entry selection

- iOS and Android always show the composer pill.
- Web and desktop read `desktopEntry` (`none`, `header`, `pill`) from settings. `header` registers one header button per workspace that has a live agent, tracked through an agent list subscription that includes background agents.
- With `addComposerPillItem` available, one declarative pill item serves all agents and also hosts the modal sheet; `createSheetModalStore` makes the first mounted pill instance of an agent the modal host. Without it, the plugin registers one `addComposerPill` per agent from the same agent subscription.

### Host capabilities

`detectHostCapabilities` (`client/sheet-host.ts`) checks which client APIs exist:

| Capability | Detected by | Effect |
| --- | --- | --- |
| `declarativePill` | `client.addComposerPillItem` | Declarative composer pill instead of per-agent pills. |
| `rawPopoverCanvas` | same as `declarativePill` | The sheet owns its scroll and size inside the popover. |
| `nativeActions` | `client.addAction` and `client.addKeybinding` | Registers the sheet actions, their default keybindings and the Command Center item. |

`resolveSheetLayout` picks the sheet size and scroll behavior from compact/wide layout, bounded canvas and surface (popover or modal).

## Data and configuration

| Data | Where it lives | Owner |
| --- | --- | --- |
| Plugin settings `quote`: `followUps` (max 9), `desktopEntry`, `turnQuoteButton`, `shortcuts` (`enabled`, `quoteKey`, `copyKey`, `phraseDigits`), `showPillOnDesktop` | Paseo host plugin settings, scope `host`; shared by every client of that host | Paseo host; schema in `shared/settings.ts` |
| Agent timelines | Paseo host; read through the app's own connection | Paseo |
| Loaded replies per agent | In-memory cache in `client/quote-sheet.tsx`, keyed by host id and agent id, per app session | This plugin |
| Quote text | The composer draft, until the user sends it | Paseo composer |

`followUps` stays unset until the user saves; the client then shows default phrases in the app language. `resolveDesktopEntry` uses `desktopEntry` when set and otherwise maps `showPillOnDesktop` to `pill` or `none`; saving writes both fields. Shortcut keys are single letters A–Z, normalized by `normalizeShortcutKey`.

The plugin makes no network request of its own and runs no command. Copy writes to the system clipboard.

## Run, build, release, verify

- **Runs in**: the Paseo app (client entry, all platforms) and the Paseo daemon (server entry).
- **Dependencies**: `package.json` declares `devDependencies` only (`@getpaseo/plugin`, React, React Native, `@tanstack/react-query`, zod, TypeScript) and no runtime `dependencies`.
- **Install**: `paseo plugin add git:NightWatcher314/paseo-reply-quote`, or a local path during development followed by `paseo plugin reload paseo-reply-quote`.
- **Package contents**: the `files` list in `package.json` (manifest, `OVERVIEW*.md`, entries, `client/`, `shared/`, `assets/`, `README.md`). `docs/` and `tests/` are not shipped.
- **Release**: the version is the `version` field in `package.json`, bumped on `main`. Release tags use the form `vX.Y.Z`; not every version has a tag.
- **Verify**: `npm run typecheck` (`tsc --noEmit`, excludes `tests/`) and `npm test` (`node --test` over `tests/*.test.ts`). The repository has no CI workflow; both run locally.
