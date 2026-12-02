import { Platform } from "react-native";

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
  getAttribute(name: string): string | null;
  setAttribute(name: string, value: string): void;
  contains(node: unknown): boolean;
  appendChild(child: DomElement): void;
  remove(): void;
  addEventListener(type: string, listener: (event: DomEvent) => void): void;
}
interface DomNode {
  readonly nodeType: number;
  readonly parentElement: DomElement | null;
}
interface DomRange {
  getBoundingClientRect(): DomRect;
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
  preventDefault(): void;
  stopPropagation(): void;
}
type DomListener = (event: DomEvent) => void;
interface DomDocument {
  readonly body: DomElement;
  createElement(tag: string): DomElement;
  getSelection(): DomSelection | null;
  addEventListener(type: string, listener: DomListener, capture?: boolean): void;
  removeEventListener(type: string, listener: DomListener, capture?: boolean): void;
}
interface DomWindow {
  readonly innerWidth: number;
  readonly innerHeight: number;
  getComputedStyle(element: DomElement): { readonly color: string; readonly backgroundColor: string };
  requestAnimationFrame(callback: () => void): number;
  cancelAnimationFrame(handle: number): void;
  addEventListener(type: string, listener: () => void, capture?: boolean): void;
  removeEventListener(type: string, listener: () => void, capture?: boolean): void;
}
declare const document: DomDocument;
declare const window: DomWindow;

/** Chat text Paseo renders itself. Rows drawn by other plugins keep their own selection tools. */
const MESSAGE_SELECTOR = '[data-testid="assistant-message"], [data-testid="user-message"]';
const AGENT_TAB_SELECTOR = '[data-testid^="workspace-tab-agent_"][aria-selected="true"]';
const AGENT_TAB_PREFIX = "workspace-tab-agent_";
const GAP = 8;

export interface SelectionQuoteHandlers {
  /** Puts the quote in the agent's composer; false when there is no composer to take it. */
  quote(text: string, agentId: string | null): Promise<boolean>;
  copy(text: string): Promise<void>;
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

  const show = (picked: Picked) => {
    hide();
    current = picked;
    bar = renderBar(picked.message, [
      {
        label: "引用",
        run: async () => {
          if (await handlers.quote(picked.text, picked.agentId)) {
            document.getSelection()?.removeAllRanges();
            notify("已引用到输入框");
          } else {
            await handlers.copy(picked.text);
            notify("没有找到输入框，引用内容已复制");
          }
        },
      },
      {
        label: "复制",
        run: async () => {
          await handlers.copy(picked.text);
          notify("已复制");
        },
      },
    ], hide);
    place();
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
  document.addEventListener("keyup", onKeyUp);
  document.addEventListener("selectionchange", onSelectionChange);
  document.addEventListener("scroll", schedulePlace, true);
  window.addEventListener("resize", schedulePlace);
  return () => {
    document.removeEventListener("mouseup", onMouseUp);
    document.removeEventListener("keyup", onKeyUp);
    document.removeEventListener("selectionchange", onSelectionChange);
    document.removeEventListener("scroll", schedulePlace, true);
    window.removeEventListener("resize", schedulePlace);
    if (frame !== null) window.cancelAnimationFrame(frame);
    hide();
  };
}

function readSelection(): Picked | null {
  const selection = document.getSelection();
  if (!selection || selection.isCollapsed || !selection.rangeCount) return null;
  const text = selection.toString().trim();
  if (!text) return null;
  // Both ends must sit in chat messages, so a drag that runs into the composer or sidebar is ignored.
  const anchor = messageOf(selection.anchorNode);
  const focus = messageOf(selection.focusNode);
  if (!anchor || !focus) return null;
  return { text, agentId: agentIdOf(anchor), message: anchor, range: selection.getRangeAt(0) };
}

function messageOf(node: DomNode | null): DomElement | null {
  if (!node) return null;
  const element = node.nodeType === 1 ? (node as unknown as DomElement) : node.parentElement;
  return element?.closest(MESSAGE_SELECTOR) ?? null;
}

/** The agent whose chat holds `element`: the selected agent tab of the nearest pane that has one. */
function agentIdOf(element: DomElement): string | null {
  for (let scope = element.parentElement; scope; scope = scope.parentElement) {
    const tab = scope.querySelector(AGENT_TAB_SELECTOR);
    if (tab) return tab.getAttribute("data-testid")?.slice(AGENT_TAB_PREFIX.length) ?? null;
  }
  return null;
}

function renderBar(
  source: DomElement,
  items: readonly { label: string; run(): Promise<void> }[],
  hide: () => void,
): DomElement {
  const colors = paletteOf(source);
  const bar = document.createElement("div");
  bar.setAttribute("role", "toolbar");
  bar.setAttribute("data-testid", "reply-quote-bar");
  Object.assign(bar.style, {
    position: "fixed",
    zIndex: "2147483000",
    left: "0px",
    top: "0px",
    display: "flex",
    gap: "2px",
    padding: "3px",
    borderRadius: "8px",
    border: `1px solid ${colors.border}`,
    background: colors.background,
    color: colors.foreground,
    boxShadow: "0 6px 18px rgba(0, 0, 0, 0.16)",
    font: "13px/1.4 system-ui, -apple-system, sans-serif",
    userSelect: "none",
    whiteSpace: "nowrap",
  });
  for (const item of items) {
    const button = document.createElement("div");
    button.setAttribute("role", "button");
    button.textContent = item.label;
    Object.assign(button.style, { padding: "4px 10px", borderRadius: "6px", cursor: "pointer" });
    button.addEventListener("mouseenter", () => void (button.style.background = colors.hover));
    button.addEventListener("mouseleave", () => void (button.style.background = "transparent"));
    // Act on mousedown and cancel it, so pressing the bar does not clear the selection first.
    button.addEventListener("mousedown", (event) => {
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
    background: "rgba(20, 20, 20, 0.86)",
    color: "#fff",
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

/** Colors taken from the chat itself, so the bar follows light and dark themes. */
function paletteOf(source: DomElement) {
  const foreground = window.getComputedStyle(source).color || "rgb(30, 30, 30)";
  let background = "";
  for (let element: DomElement | null = source; element && !background; element = element.parentElement) {
    const value = window.getComputedStyle(element).backgroundColor;
    if (value && value !== "transparent" && !/rgba\(.*,\s*0\)$/.test(value)) background = value;
  }
  return {
    foreground,
    background: background || "rgb(255, 255, 255)",
    border: withAlpha(foreground, 0.16),
    hover: withAlpha(foreground, 0.08),
  };
}

function withAlpha(color: string, alpha: number): string {
  const match = /rgba?\((\d+),\s*(\d+),\s*(\d+)/.exec(color);
  return match ? `rgba(${match[1]}, ${match[2]}, ${match[3]}, ${alpha})` : `rgba(128, 128, 128, ${alpha})`;
}
