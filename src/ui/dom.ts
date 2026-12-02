type Child = Node | string | null | undefined | false;
type AttrValue = string | number | boolean | undefined;

/** Tiny element factory. `text` sets textContent; `class` sets className; booleans toggle attributes. */
export function h<K extends keyof HTMLElementTagNameMap>(
  tag: K,
  attrs: Readonly<Record<string, AttrValue>> = {},
  children: readonly Child[] = [],
): HTMLElementTagNameMap[K] {
  const el = document.createElement(tag);
  for (const [name, value] of Object.entries(attrs)) {
    if (value === undefined || value === false) continue;
    if (name === 'class') el.className = String(value);
    else if (name === 'text') el.textContent = String(value);
    else el.setAttribute(name, value === true ? '' : String(value));
  }
  for (const child of children) {
    if (child !== null && child !== undefined && child !== false) el.append(child);
  }
  return el;
}

/** Sets textContent only when it changed (keeps per-frame rendering cheap). */
export function setText(el: Element, text: string): void {
  if (el.textContent !== text) el.textContent = text;
}

export function setHidden(el: HTMLElement, hidden: boolean): void {
  if (el.hidden !== hidden) el.hidden = hidden;
}

export function setAttr(el: Element, name: string, value: string | null): void {
  if (value === null) {
    if (el.hasAttribute(name)) el.removeAttribute(name);
  } else if (el.getAttribute(name) !== value) {
    el.setAttribute(name, value);
  }
}

let idCounter = 0;
export function uid(prefix: string): string {
  idCounter += 1;
  return `${prefix}-${idCounter}`;
}

export const EXIT_ICON =
  '<svg viewBox="0 0 24 24" width="26" height="26" aria-hidden="true" focusable="false">' +
  '<path d="M5 5l14 14M19 5L5 19" stroke="currentColor" stroke-width="2.6" stroke-linecap="square" fill="none"/></svg>';

/** Solid triangles for ◀ PREV / NEXT ▶ (SVG, so no emoji presentation or font fallback). */
export const PREV_ICON =
  '<svg class="ctl__icon" viewBox="0 0 10 12" aria-hidden="true" focusable="false">' +
  '<path d="M0 6L10 0V12Z" fill="currentColor"/></svg>';

export const NEXT_ICON =
  '<svg class="ctl__icon" viewBox="0 0 10 12" aria-hidden="true" focusable="false">' +
  '<path d="M10 6L0 0V12Z" fill="currentColor"/></svg>';
