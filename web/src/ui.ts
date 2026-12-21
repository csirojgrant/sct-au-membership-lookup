// Small pieces shared by the tool pages.
import { formatNumber } from './data.ts';
import { h } from './shell.ts';

export const plural = (n: number, one: string, many: string): string => `${formatNumber(n)} ${n === 1 ? one : many}`;

export const external = (href: string, text: string): HTMLElement =>
  h('a', { href, target: '_blank', rel: 'noopener' }, text, h('span', { class: 'sr-only' }, ' (opens in a new tab)'));

/** A data table with a caption, column headers and a row header in the first column. */
export function table(caption: string, headers: string[], rows: (Node | string)[][], numericLast = true): HTMLElement {
  const last = (i: number, n: number) => (numericLast && i === n - 1 ? 'num' : undefined);
  return h(
    'div',
    { class: 'table-wrap' },
    h(
      'table',
      {},
      h('caption', {}, caption),
      h('thead', {}, h('tr', {}, ...headers.map((t, i) => h('th', { scope: 'col', class: last(i, headers.length) }, t)))),
      h(
        'tbody',
        {},
        ...rows.map((cells) =>
          h('tr', {}, ...cells.map((c, i) => (i === 0 ? h('th', { scope: 'row' }, c) : h('td', { class: last(i, cells.length) }, c)))),
        ),
      ),
    ),
  );
}

export function download(filename: string, mime: string, content: string): void {
  const url = URL.createObjectURL(new Blob([content], { type: mime }));
  const a = h('a', { href: url, download: filename });
  document.body.append(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export function button(label: string, onClick: () => void, cls = 'secondary'): HTMLButtonElement {
  const b = h('button', { type: 'button', class: cls }, label);
  b.addEventListener('click', onClick);
  return b;
}

/** Per-tab memory of what a page last showed, so it can be restored when the user comes back to it. */
export const remembered = {
  get<T>(key: string): T | undefined {
    try {
      const raw = sessionStorage.getItem(key);
      return raw === null ? undefined : (JSON.parse(raw) as T);
    } catch {
      return undefined;
    }
  },
  set(key: string, value: unknown): void {
    try {
      sessionStorage.setItem(key, JSON.stringify(value));
    } catch {
      /* storage unavailable: the page still works, it just will not restore */
    }
  },
  clear(key: string): void {
    try {
      sessionStorage.removeItem(key);
    } catch {
      /* as above */
    }
  },
};
