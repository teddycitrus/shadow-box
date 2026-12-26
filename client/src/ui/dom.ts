type Child = Node | string | null | undefined | false;

export function h<K extends keyof HTMLElementTagNameMap>(tag: K, attrs: Record<string, string> = {}, ...kids: Child[]): HTMLElementTagNameMap[K] {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) el.setAttribute(k, v);
  for (const k of kids) if (k) el.append(k);
  return el;
}

/** Sets textContent only when it differs, so per-frame updates do not dirty layout for nothing. */
export function setText(el: HTMLElement, text: string): void {
  if (el.textContent !== text) el.textContent = text;
}

/** Sets style.width only when it differs. */
export function setWidth(el: HTMLElement, width: string): void {
  if (el.style.width !== width) el.style.width = width;
}

export function button(label: string, onClick: () => void, cls = ''): HTMLButtonElement {
  const b = h('button', { class: `btn ${cls}`.trim(), type: 'button' }, label);
  b.addEventListener('click', onClick);
  return b;
}

export const params = new URLSearchParams(location.search);
export const flag = (name: string) => params.get(name) === '1';

/** Goes to a page, keeping the debug, keys and replay flags. */
export function go(path: string, query: Record<string, string> = {}): void {
  const q = new URLSearchParams();
  for (const k of ['debug', 'keys', 'replay', 'arena']) if (params.has(k)) q.set(k, params.get(k)!);
  for (const [k, v] of Object.entries(query)) q.set(k, v);
  const s = q.toString();
  location.assign(s ? `${path}?${s}` : path);
}
