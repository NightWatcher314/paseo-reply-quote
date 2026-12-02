import { Platform } from "react-native";

// This plugin typechecks without the DOM library. Declare only what this module uses.
interface DomRect {
  readonly left: number;
  readonly top: number;
  readonly right: number;
  readonly bottom: number;
}
interface DomElement {
  readonly parentElement: DomElement | null;
  readonly style: Record<string, string>;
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
interface DomSelection {
  readonly isCollapsed: boolean;
  readonly rangeCount: number;
  readonly anchorNode: DomNode | null;
  readonly focusNode: DomNode | null;
  toString(): string;
  removeAllRanges(): void;
}
interface DomEvent {
  readonly target: unknown;
  readonly clientX: number;
  readonly clientY: number;
  readonly key?: string;
  readonly shiftKey?: boolean;
  readonly defaultPrevented: boolean;
  preventDefault(): void;
  stopPropagation(): void;
}
interface DomDocument {
  readonly body: DomElement;
  createElement(tag: string): DomElement;
  getSelection(): DomSelection | null;
  addEventListener(type: string, listener: (event: DomEvent) => void, capture?: boolean): void;
  removeEventListener(type: string, listener: (event: DomEvent) => void, capture?: boolean): void;
}
interface DomWindow {
  readonly innerWidth: number;
  readonly innerHeight: number;
  getComputedStyle(element: DomElement): { readonly color: string; readonly backgroundColor: string };
  addEventListener(type: string, listener: () => void, capture?: boolean): void;
  removeEventListener(type: string, listener: () => void, capture?: boolean): void;
}
declare const document: DomDocument;
declare const window: DomWindow;

/** Chat text Paseo renders itself. Rows drawn by other plugins keep their own menus. */
const MESSAGE_SELECTOR = '[data-testid="assistant-message"], [data-testid="user-message"]';
const AGENT_TAB_SELECTOR = '[data-testid^="workspace-tab-agent_"][aria-selected="true"]';
const AGENT_TAB_PREFIX = "workspace-tab-agent_";

export interface SelectionQuoteHandlers {
  /** Puts the quote in the agent's composer; false when there is no composer to take it. */
  quote(text: string, agentId: string | null): Promise<boolean>;
  copy(text: string): Promise<void>;
}

/**
 * Web and desktop: right-clicking selected chat text opens a small menu with Quote and Copy in
 * place of the browser's menu. Shift+right-click keeps the browser's menu. Returns cleanup; a no-op
 * on iOS and Android.
 */
export function installSelectionQuote(handlers: SelectionQuoteHandlers): () => void {
  if (Platform.OS !== "web" || typeof document === "undefined") return () => {};

  let menu: DomElement | null = null;

  const closeMenu = () => {
    menu?.remove();
    menu = null;
    document.removeEventListener("mousedown", onOutsideDown, true);
    document.removeEventListener("keydown", onKeyDown, true);
    window.removeEventListener("blur", closeMenu);
    window.removeEventListener("resize", closeMenu);
  };

  const onOutsideDown = (event: DomEvent) => {
    if (menu && !menu.contains(event.target)) closeMenu();
  };
  const onKeyDown = (event: DomEvent) => {
    if (event.key === "Escape") {
      event.stopPropagation();
      closeMenu();
    }
  };

  const onContextMenu = (event: DomEvent) => {
    if (event.defaultPrevented || event.shiftKey) return;
    const picked = readSelection(event);
    if (!picked) return;
    event.preventDefault();
    closeMenu();
    menu = renderMenu(picked.message, event.clientX, event.clientY, [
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
    ], closeMenu);
    document.addEventListener("mousedown", onOutsideDown, true);
    document.addEventListener("keydown", onKeyDown, true);
    window.addEventListener("blur", closeMenu);
    window.addEventListener("resize", closeMenu);
  };

  // Bubble phase: a handler closer to the text (another plugin's own menu) runs first and wins.
  document.addEventListener("contextmenu", onContextMenu);
  return () => {
    document.removeEventListener("contextmenu", onContextMenu);
    closeMenu();
  };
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
    bottom: "96px",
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

function readSelection(event: DomEvent): { text: string; agentId: string | null; message: DomElement } | null {
  const selection = document.getSelection();
  if (!selection || selection.isCollapsed || !selection.rangeCount) return null;
  const text = selection.toString().trim();
  if (!text) return null;
  const anchor = messageOf(selection.anchorNode);
  const focus = messageOf(selection.focusNode);
  const message = anchor ?? focus;
  if (!message) return null;
  // The click must land on chat text, not on some other part of the screen.
  const target = event.target as DomNode | null;
  const clicked = target && "closest" in (target as object) ? (target as unknown as DomElement) : target?.parentElement;
  if (!clicked?.closest('[data-testid="agent-chat-scroll"]')) return null;
  return { text, agentId: agentIdOf(message), message };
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

function renderMenu(
  source: DomElement,
  x: number,
  y: number,
  items: readonly { label: string; run(): Promise<void> }[],
  close: () => void,
): DomElement {
  const colors = paletteOf(source);
  const menu = document.createElement("div");
  menu.setAttribute("role", "menu");
  menu.setAttribute("data-testid", "reply-quote-menu");
  Object.assign(menu.style, {
    position: "fixed",
    zIndex: "2147483000",
    minWidth: "132px",
    padding: "4px",
    borderRadius: "8px",
    border: `1px solid ${colors.border}`,
    background: colors.background,
    color: colors.foreground,
    boxShadow: "0 8px 24px rgba(0, 0, 0, 0.18)",
    font: "13px/1.4 system-ui, -apple-system, sans-serif",
    userSelect: "none",
  });
  for (const item of items) {
    const row = document.createElement("div");
    row.setAttribute("role", "menuitem");
    row.textContent = item.label;
    Object.assign(row.style, { padding: "6px 12px", borderRadius: "6px", cursor: "pointer" });
    row.addEventListener("mouseenter", () => void (row.style.background = colors.hover));
    row.addEventListener("mouseleave", () => void (row.style.background = "transparent"));
    // Run on mousedown so the selection is still there when the action reads it.
    row.addEventListener("mousedown", (event) => {
      event.preventDefault();
      event.stopPropagation();
      close();
      void item.run();
    });
    menu.appendChild(row);
  }
  document.body.appendChild(menu);
  // Keep the menu on screen.
  const width = 140;
  const height = items.length * 32 + 10;
  menu.style.left = `${Math.max(4, Math.min(x, window.innerWidth - width - 4))}px`;
  menu.style.top = `${Math.max(4, Math.min(y, window.innerHeight - height - 4))}px`;
  return menu;
}

/** Colors taken from the chat itself, so the menu follows light and dark themes. */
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
