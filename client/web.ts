import { Platform } from "react-native";
import type { FollowUp, ShortcutsConfig } from "../shared/settings";
import { toBlockquote, wrapFencedCode } from "./blocks";

// This plugin typechecks without the DOM library. Declare only what this module uses.
interface DomRect {
  readonly left: number;
  readonly top: number;
  readonly right: number;
  readonly bottom: number;
  readonly width: number;
  readonly height: number;
}
interface DomElement {
  readonly parentElement: DomElement | null;
  readonly style: Record<string, string>;
  readonly offsetWidth: number;
  readonly offsetHeight: number;
  textContent: string | null;
  closest(selector: string): DomElement | null;
  querySelector(selector: string): DomElement | null;
  querySelectorAll(selector: string): ArrayLike<DomElement>;
  getClientRects(): ArrayLike<DomRect>;
  readonly tagName: string;
  getAttribute(name: string): string | null;
  setAttribute(name: string, value: string): void;
  contains(node: unknown): boolean;
  appendChild(child: DomElement): void;
  remove(): void;
  addEventListener(type: string, listener: (event: DomEvent) => void): void;
}
interface DomField extends DomElement {
  value: string;
  readonly selectionStart: number | null;
  readonly selectionEnd: number | null;
  focus(): void;
  setSelectionRange(start: number, end: number): void;
  dispatchEvent(event: unknown): boolean;
}
interface DomNode {
  readonly nodeType: number;
  readonly nodeValue?: string | null;
  readonly tagName?: string;
  readonly parentElement: DomElement | null;
  readonly childNodes: ArrayLike<DomNode>;
}
interface DomFragment {
  readonly childNodes: ArrayLike<DomNode>;
  querySelector?(selector: string): DomElement | null;
}
interface DomRange {
  getBoundingClientRect(): DomRect;
  cloneContents(): DomFragment;
}
interface DomSelection {
  readonly isCollapsed: boolean;
  readonly rangeCount: number;
  readonly anchorNode: DomNode | null;
  readonly focusNode: DomNode | null;
  getRangeAt(index: number): DomRange;
  toString(): string;
  removeAllRanges(): void;
}
interface DomEvent {
  readonly target: unknown;
  readonly button?: number;
  readonly key?: string;
  readonly shiftKey?: boolean;
  readonly ctrlKey?: boolean;
  readonly metaKey?: boolean;
  readonly altKey?: boolean;
  readonly isComposing?: boolean;
  preventDefault(): void;
  stopPropagation(): void;
}
type DomListener = (event: DomEvent) => void;
interface DomDocument {
  readonly body: DomElement;
  readonly activeElement: unknown;
  createElement(tag: string): DomElement;
  getSelection(): DomSelection | null;
  execCommand(command: string, showUi: boolean, value: string): boolean;
  addEventListener(type: string, listener: DomListener, capture?: boolean): void;
  removeEventListener(type: string, listener: DomListener, capture?: boolean): void;
}
interface DomWindow {
  readonly innerWidth: number;
  readonly innerHeight: number;
  requestAnimationFrame(callback: () => void): number;
  cancelAnimationFrame(handle: number): void;
  addEventListener(type: string, listener: () => void, capture?: boolean): void;
  removeEventListener(type: string, listener: () => void, capture?: boolean): void;
}
declare const document: DomDocument;
declare const window: DomWindow;
declare const Event: new (type: string, init: { bubbles: boolean }) => unknown;

/** Chat text Paseo renders itself. Rows drawn by other plugins keep their own selection tools. */
const MESSAGE_SELECTOR = '[data-testid="assistant-message"], [data-testid="user-message"]';
const AGENT_TAB_SELECTOR = '[data-testid^="workspace-tab-agent_"][aria-selected="true"]';
const AGENT_TAB_PREFIX = "workspace-tab-agent_";
/** Paseo marks its composer input with `dataSet={{ composerInput: "" }}`. */
const COMPOSER_SELECTOR = "[data-composer-input]";
const GAP = 8;

export interface SelectionQuoteHandlers {
  /**
   * Fallback when no composer is on screen beside the message: puts the quote in the agent's
   * composer through the plugin API; false when there is none.
   */
  quote(text: string, agentId: string | null, followUp: string): Promise<boolean>;
  copy(text: string): Promise<void>;
  /** The follow-up buttons to show, as last loaded. */
  followUps(): readonly FollowUp[];
  /** Current desktop keyboard shortcut configuration. */
  shortcuts(): ShortcutsConfig;
  /** Called when the bar opens, to pick up edited follow-ups for the next time. */
  refresh(): void;
  /** Bar text in the app's current language. */
  text(key: BarText): string;
}

export type BarText = "quote" | "copy" | "quoted" | "copied" | "noComposer";

interface BarItem {
  readonly label: string;
  /** The key that presses the item while the bar is open. */
  readonly key?: string;
  /** Draws a divider before the item. */
  readonly divide?: boolean;
  run(): Promise<void>;
}

interface Picked {
  readonly text: string;
  readonly agentId: string | null;
  readonly message: DomElement;
  readonly range: DomRange;
}

/**
 * Web and desktop: selecting chat text shows a small bar above the selection with Quote and Copy.
 * The bar follows the selection while the chat scrolls and goes away when the selection does.
 * Returns cleanup; a no-op on iOS and Android.
 */
export function installSelectionQuote(handlers: SelectionQuoteHandlers): () => void {
  if (Platform.OS !== "web" || typeof document === "undefined") return () => {};

  let bar: DomElement | null = null;
  let current: Picked | null = null;
  let frame: number | null = null;

  const hide = () => {
    bar?.remove();
    bar = null;
    current = null;
  };

  const place = () => {
    frame = null;
    if (!bar || !current) return;
    const rect = current.range.getBoundingClientRect();
    if (!rect.width && !rect.height) return hide();
    const width = bar.offsetWidth;
    const height = bar.offsetHeight;
    const above = rect.top - height - GAP;
    const top = above >= GAP ? above : rect.bottom + GAP;
    const left = rect.left + rect.width / 2 - width / 2;
    bar.style.left = `${Math.max(GAP, Math.min(left, window.innerWidth - width - GAP))}px`;
    bar.style.top = `${Math.max(GAP, Math.min(top, window.innerHeight - height - GAP))}px`;
    // Off screen after a scroll: keep the bar, but out of the way until the selection returns.
    bar.style.visibility = rect.bottom < 0 || rect.top > window.innerHeight ? "hidden" : "visible";
  };
  const schedulePlace = () => {
    if (bar && frame === null) frame = window.requestAnimationFrame(place);
  };

  const quote = async (picked: Picked, followUp: string) => {
    // No removeAllRanges here: focusing the composer already moved the selection into it, and
    // clearing the document selection then would also clear the composer's caret.
    if (
      insertIntoComposer(picked.text, picked.message, followUp) ||
      (await handlers.quote(picked.text, picked.agentId, followUp))
    ) {
      notify(handlers.text("quoted"));
    } else {
      await handlers.copy(followUp ? `${toBlockquote(picked.text)}\n\n${followUp}` : picked.text);
      notify(handlers.text("noComposer"));
    }
  };

  let items: readonly BarItem[] = [];
  const show = (picked: Picked) => {
    hide();
    handlers.refresh();
    current = picked;
    const sc = handlers.shortcuts();
    const quoteKey = sc.enabled && sc.quoteKey ? sc.quoteKey : undefined;
    const copyKey = sc.enabled && sc.copyKey && sc.copyKey !== sc.quoteKey ? sc.copyKey : undefined;
    items = [
      { label: handlers.text("quote"), key: quoteKey, run: () => quote(picked, "") },
      {
        label: handlers.text("copy"),
        key: copyKey,
        run: async () => {
          await handlers.copy(picked.text);
          notify(handlers.text("copied"));
        },
      },
      ...handlers.followUps().map((followUp, index) => ({
        label: followUp.label,
        key: sc.enabled && sc.phraseDigits ? String(index + 1) : undefined,
        divide: index === 0,
        run: () => quote(picked, followUp.text),
      })),
    ];
    bar = renderBar(items, hide);
    place();
  };

  // While the bar is open, Q quotes and 1-9 quote with a follow-up. Only bare keys, and only when
  // nothing editable has focus, so typing and the app's own shortcuts are untouched.
  const onKeyDown = (event: DomEvent) => {
    if (!bar || event.ctrlKey || event.metaKey || event.altKey || event.isComposing) return;
    if (isEditable(document.activeElement)) return;
    const key = event.key?.toLowerCase();
    const item = items.find((candidate) => candidate.key === key);
    if (!item) return;
    event.preventDefault();
    event.stopPropagation();
    hide();
    void item.run();
  };

  // The selection settles after the mouse or key is released.
  const check = () => {
    setTimeout(() => {
      const picked = readSelection();
      if (picked) show(picked);
      else hide();
    }, 0);
  };
  const onMouseUp = (event: DomEvent) => {
    if (event.button !== undefined && event.button !== 0) return;
    if (bar?.contains(event.target)) return;
    check();
  };
  const onKeyUp = (event: DomEvent) => {
    if (event.key === "Escape") return hide();
    if (event.shiftKey || event.key === "Shift") check();
  };
  const onSelectionChange = () => {
    if (!bar) return;
    const selection = document.getSelection();
    if (!selection || selection.isCollapsed) hide();
  };

  document.addEventListener("mouseup", onMouseUp);
  document.addEventListener("keydown", onKeyDown, true);
  document.addEventListener("keyup", onKeyUp);
  document.addEventListener("selectionchange", onSelectionChange);
  document.addEventListener("scroll", schedulePlace, true);
  window.addEventListener("resize", schedulePlace);
  return () => {
    document.removeEventListener("mouseup", onMouseUp);
    document.removeEventListener("keydown", onKeyDown, true);
    document.removeEventListener("keyup", onKeyUp);
    document.removeEventListener("selectionchange", onSelectionChange);
    document.removeEventListener("scroll", schedulePlace, true);
    window.removeEventListener("resize", schedulePlace);
    if (frame !== null) window.cancelAnimationFrame(frame);
    hide();
  };
}

/**
 * The composer of the chat the message is in. Paseo keeps every open tab and split pane mounted,
 * hidden with `display: none`, so the search widens from the message one ancestor at a time and
 * takes the first composer that is on screen.
 */
function nearestComposer(from: DomElement): DomField | null {
  for (let scope: DomElement | null = from; scope; scope = scope.parentElement) {
    const marked = Array.from(scope.querySelectorAll(COMPOSER_SELECTOR));
    for (const element of marked) {
      const field = (/^(TEXTAREA|INPUT)$/.test(element.tagName) ? element : element.querySelector("textarea, input")) as
        | DomField
        | null;
      if (field && field.getClientRects().length > 0) return field;
    }
  }
  return null;
}

/**
 * Writes the quote into the composer at its caret, focuses it and leaves the caret after the quote.
 * The quote starts on a fresh paragraph and is followed by a blank line, so what is typed next is
 * not folded into the blockquote. Returns whether the composer took it.
 *
 * `insertText` goes through the browser's own editing path, which is what the composer's change
 * handler listens for, and keeps undo working. Assigning `value` through the native setter plus a
 * bubbling `input` event is the fallback.
 */
export function insertIntoComposer(text: string, from: DomElement, followUp = ""): boolean {
  const field = nearestComposer(from);
  if (!field) return false;
  const before = field.value;
  const start = field.selectionStart ?? before.length;
  const end = field.selectionEnd ?? start;
  const head = before.slice(0, start);
  const tail = before.slice(end);
  const lead = !head || head.endsWith("\n\n") ? "" : head.endsWith("\n") ? "\n" : "\n\n";
  // The caret lands on its own paragraph after the quote; text after the caret moves down a paragraph.
  const typed = lead + toBlockquote(text) + "\n\n" + followUp;
  const rest = !tail || tail.startsWith("\n\n") ? "" : tail.startsWith("\n") ? "\n" : "\n\n";
  const insert = typed + rest;
  const next = head + insert + tail;
  const caret = head.length + typed.length;

  field.focus();
  field.setSelectionRange(start, end);
  if (document.execCommand("insertText", false, insert) && field.value === next) {
    field.setSelectionRange(caret, caret);
    keepFocus(field, caret);
    return true;
  }
  const setValue = Object.getOwnPropertyDescriptor(Object.getPrototypeOf(field), "value")?.set;
  if (!setValue) return false;
  setValue.call(field, next);
  field.dispatchEvent(new Event("input", { bubbles: true }));
  if (field.value !== next) return false;
  field.focus();
  field.setSelectionRange(caret, caret);
  keepFocus(field, caret);
  return true;
}

/**
 * Puts focus back in the composer if something takes it in the moments after the quote lands,
 * such as the host reacting to the press that triggered it.
 */
function keepFocus(field: DomField, caret: number): void {
  for (const delay of [0, 60, 200]) {
    setTimeout(() => {
      if (document.activeElement === field || field.getClientRects().length === 0) return;
      field.focus();
      field.setSelectionRange(caret, caret);
    }, delay);
  }
}

function isEditable(element: unknown): boolean {
  const target = element as DomElement | null;
  if (!target?.tagName) return false;
  return /^(INPUT|TEXTAREA|SELECT)$/.test(target.tagName) || target.closest('[contenteditable=""], [contenteditable="true"]') !== null;
}

function readSelection(): Picked | null {
  const selection = document.getSelection();
  if (!selection || selection.isCollapsed || !selection.rangeCount) return null;
  const raw = selection.toString().trim();
  if (!raw) return null;
  // Both ends must sit in chat messages, so a drag that runs into the composer or sidebar is ignored.
  const anchor = messageOf(selection.anchorNode);
  const focus = messageOf(selection.focusNode);
  if (!anchor || !focus) return null;
  const range = selection.getRangeAt(0);
  const text = extractSelectionMarkdown(selection, range, raw);
  return { text, agentId: agentIdOf(anchor), message: anchor, range };
}

/**
 * Preserves code structure when quoting from desktop/web:
 * - Selections entirely inside a `<pre>` block get wrapped in a fenced code block (with language).
 * - Inline `<code>` elements inside prose selections get wrapped in backticks.
 */
function extractSelectionMarkdown(selection: DomSelection, range: DomRange, fallback: string): string {
  const anchorEl = elementOf(selection.anchorNode);
  const focusEl = elementOf(selection.focusNode);
  const anchorPre = anchorEl?.closest("pre") ?? null;
  const focusPre = focusEl?.closest("pre") ?? null;
  if (anchorPre && anchorPre === focusPre) {
    const codeEl = anchorPre.querySelector("code") ?? anchorPre;
    const lang = codeLanguageOf(codeEl);
    return wrapFencedCode(selection.toString().replace(/^\n+|\n+$/g, ""), lang);
  }
  const anchorInlineCode = anchorEl?.closest("code") ?? null;
  const focusInlineCode = focusEl?.closest("code") ?? null;
  if (anchorInlineCode && anchorInlineCode === focusInlineCode && !anchorPre && !fallback.includes("\n")) {
    return wrapInlineCode(fallback);
  }
  try {
    const fragment = range.cloneContents();
    if (!fragment.querySelector?.("code, pre")) return fallback;
    const serialized = serializeFragment(fragment).trim();
    return serialized || fallback;
  } catch {
    return fallback;
  }
}

function serializeFragment(root: { readonly childNodes: ArrayLike<DomNode> }): string {
  let out = "";
  const children = Array.from(root.childNodes);
  for (const node of children) {
    if (node.nodeType === 3) {
      out += node.nodeValue ?? "";
      continue;
    }
    if (node.nodeType !== 1) continue;
    const tag = node.tagName?.toUpperCase() ?? "";
    const el = node as unknown as DomElement;
    if (tag === "BR") {
      out += "\n";
    } else if (tag === "PRE") {
      const codeEl = el.querySelector("code") ?? el;
      const body = (codeEl.textContent ?? "").replace(/^\n+|\n+$/g, "");
      if (body) out += `\n\n${wrapFencedCode(body, codeLanguageOf(codeEl))}\n\n`;
    } else if (tag === "CODE") {
      const body = el.textContent ?? "";
      out += body.includes("\n") ? wrapFencedCode(body.replace(/^\n+|\n+$/g, ""), codeLanguageOf(el)) : wrapInlineCode(body);
    } else {
      const inner = serializeFragment(node);
      if (/^(P|DIV|LI|BLOCKQUOTE|H[1-6]|TR)$/.test(tag)) {
        if (out && !out.endsWith("\n")) out += "\n";
        out += inner;
        if (inner && !inner.endsWith("\n")) out += "\n";
      } else {
        out += inner;
      }
    }
  }
  return out.replace(/\n{3,}/g, "\n\n");
}

function wrapInlineCode(code: string): string {
  if (!code) return "";
  let maxTicks = 0;
  for (const match of code.matchAll(/`+/g)) {
    if (match[0].length > maxTicks) maxTicks = match[0].length;
  }
  const fence = "`".repeat(maxTicks + 1);
  const pad = code.startsWith("`") || code.endsWith("`") ? " " : "";
  return `${fence}${pad}${code}${pad}${fence}`;
}

function codeLanguageOf(el: DomElement | null): string | undefined {
  if (!el) return undefined;
  const dataLang = el.getAttribute("data-language")?.trim();
  if (dataLang) return dataLang;
  const cls = el.getAttribute("class") ?? "";
  const match = /(?:^|\s)(?:language|lang)-([a-zA-Z0-9_+#.-]+)/.exec(cls);
  return match?.[1];
}

function elementOf(node: DomNode | null): DomElement | null {
  if (!node) return null;
  return node.nodeType === 1 ? (node as unknown as DomElement) : node.parentElement;
}

function messageOf(node: DomNode | null): DomElement | null {
  return elementOf(node)?.closest(MESSAGE_SELECTOR) ?? null;
}

/** The agent whose chat holds `element`: the selected agent tab of the nearest pane that has one. */
function agentIdOf(element: DomElement): string | null {
  for (let scope = element.parentElement; scope; scope = scope.parentElement) {
    const tab = scope.querySelector(AGENT_TAB_SELECTOR);
    if (tab) return tab.getAttribute("data-testid")?.slice(AGENT_TAB_PREFIX.length) ?? null;
  }
  return null;
}

/** Fallback for workspace-level header buttons on web: finds the currently selected agent tab. */
export function activeAgentIdFromDom(): string | null {
  if (Platform.OS !== "web" || typeof document === "undefined") return null;
  const tab = document.body.querySelector(AGENT_TAB_SELECTOR);
  return tab?.getAttribute("data-testid")?.slice(AGENT_TAB_PREFIX.length) ?? null;
}

function renderBar(items: readonly BarItem[], hide: () => void): DomElement {
  const bar = document.createElement("div");
  bar.setAttribute("role", "toolbar");
  bar.setAttribute("data-testid", "reply-quote-bar");
  Object.assign(bar.style, {
    position: "fixed",
    zIndex: "2147483000",
    left: "0px",
    top: "0px",
    display: "flex",
    flexWrap: "wrap",
    alignItems: "center",
    maxWidth: `calc(100vw - ${GAP * 2}px)`,
    gap: "2px",
    padding: "3px",
    borderRadius: "8px",
    border: "1px solid var(--colors-border-accent)",
    background: "var(--colors-popover)",
    color: "var(--colors-foreground)",
    boxShadow: "0 6px 18px rgba(0, 0, 0, 0.16)",
    font: "13px/1.4 system-ui, -apple-system, sans-serif",
    userSelect: "none",
    whiteSpace: "nowrap",
  });
  for (const item of items) {
    if (item.divide) {
      const divider = document.createElement("div");
      Object.assign(divider.style, { width: "1px", margin: "4px 3px", background: "var(--colors-border-accent)" });
      bar.appendChild(divider);
    }
    const button = document.createElement("div");
    button.setAttribute("role", "button");
    button.setAttribute("aria-label", item.key ? `${item.label} (${item.key.toUpperCase()})` : item.label);
    button.textContent = item.label;
    if (item.key) {
      const hint = document.createElement("span");
      hint.textContent = item.key.toUpperCase();
      Object.assign(hint.style, { marginLeft: "5px", fontSize: "11px", color: "var(--colors-foreground-muted)" });
      button.appendChild(hint);
    }
    Object.assign(button.style, { padding: "4px 10px", borderRadius: "6px", cursor: "pointer" });
    button.addEventListener("mouseenter", () => void (button.style.background = "var(--colors-interaction-highlight)"));
    button.addEventListener("mouseleave", () => void (button.style.background = "transparent"));
    // Cancel mousedown so pressing the bar keeps the selection and focus where they are, then act on
    // click, once the press is over: acting on mousedown removed the bar under the pointer, and the
    // release then landed on the chat, which took focus back from the composer in the desktop app.
    button.addEventListener("mousedown", (event) => {
      event.preventDefault();
      event.stopPropagation();
    });
    button.addEventListener("mouseup", (event) => event.stopPropagation());
    button.addEventListener("click", (event) => {
      event.preventDefault();
      event.stopPropagation();
      hide();
      void item.run();
    });
    bar.appendChild(button);
  }
  document.body.appendChild(bar);
  return bar;
}

let toast: DomElement | null = null;
let toastTimer: ReturnType<typeof setTimeout> | undefined;

function notify(message: string): void {
  toast?.remove();
  if (toastTimer !== undefined) clearTimeout(toastTimer);
  const element = document.createElement("div");
  element.setAttribute("role", "status");
  element.textContent = message;
  Object.assign(element.style, {
    position: "fixed",
    zIndex: "2147483000",
    left: "50%",
    top: "56px",
    transform: "translateX(-50%)",
    padding: "8px 14px",
    borderRadius: "8px",
    border: "1px solid var(--colors-border-accent)",
    background: "var(--colors-popover)",
    color: "var(--colors-foreground)",
    boxShadow: "0 6px 18px rgba(0, 0, 0, 0.16)",
    font: "13px/1.4 system-ui, -apple-system, sans-serif",
    pointerEvents: "none",
  });
  document.body.appendChild(element);
  toast = element;
  toastTimer = setTimeout(() => {
    element.remove();
    if (toast === element) toast = null;
  }, 1800);
}
