// An accessible type-ahead list under a text input (WAI-ARIA combobox with a listbox popup).
// Where the items come from is up to the caller: the terminology server on the Membership lookup
// page, the cached list of sets on the Subset lookup page.
import { h } from './shell.ts';

export interface ComboItem {
  value: string;
  label: string;
  /** Shown in brackets after the label. */
  tag?: string;
  /** Shown on the right, for example an identifier. */
  detail?: string;
}

export interface ComboOptions {
  listLabel: string;
  emptyText: string;
  /** Pause in typing before the source is asked. */
  delayMs: number;
  /** Whether this text should be looked up at all. */
  accept(text: string): boolean;
  source(text: string, signal: AbortSignal): Promise<ComboItem[]>;
  onPick(item: ComboItem): void;
}

export function attachCombobox(input: HTMLInputElement, opts: ComboOptions): void {
  const listId = `${input.id}-suggestions`;
  const list = h('ul', { id: listId, class: 'suggestions', role: 'listbox', 'aria-label': opts.listLabel, hidden: true });
  const status = h('p', { class: 'sr-only', role: 'status' });
  input.after(list, status);
  input.setAttribute('role', 'combobox');
  input.setAttribute('aria-autocomplete', 'list');
  input.setAttribute('aria-controls', listId);
  input.setAttribute('aria-expanded', 'false');

  let items: ComboItem[] = [];
  let active = -1;
  let timer: number | undefined;
  let request: AbortController | undefined;

  function close(): void {
    list.hidden = true;
    list.replaceChildren();
    items = [];
    active = -1;
    input.setAttribute('aria-expanded', 'false');
    input.removeAttribute('aria-activedescendant');
  }

  function cancel(): void {
    window.clearTimeout(timer);
    request?.abort();
    request = undefined;
  }

  function setActive(index: number): void {
    active = index;
    [...list.children].forEach((el, i) => el.setAttribute('aria-selected', String(i === active)));
    if (active >= 0) {
      input.setAttribute('aria-activedescendant', `${input.id}-option-${active}`);
      list.children[active]?.scrollIntoView({ block: 'nearest' });
    } else input.removeAttribute('aria-activedescendant');
  }

  function pick(index: number): void {
    const item = items[index];
    if (!item) return;
    cancel();
    close();
    status.textContent = '';
    opts.onPick(item);
  }

  function show(found: ComboItem[], text: string): void {
    if (input.value.trim() !== text) return; // the user has typed on since this was asked
    items = found;
    active = -1;
    input.removeAttribute('aria-activedescendant');
    if (found.length === 0) {
      list.replaceChildren(h('li', { class: 'empty', role: 'presentation' }, opts.emptyText));
      status.textContent = opts.emptyText;
    } else {
      list.replaceChildren(
        ...found.map((item, i) => {
          const li = h(
            'li',
            { id: `${input.id}-option-${i}`, role: 'option', 'aria-selected': 'false' },
            h('span', { class: 'term' }, item.label, ...(item.tag ? [' ', h('span', { class: 'tag' }, `(${item.tag})`)] : [])),
            ...(item.detail ? [h('span', { class: 'sctid' }, item.detail)] : []),
          );
          // mousedown, not click: keeps focus in the input so the list is not closed by its blur first.
          li.addEventListener('mousedown', (e) => {
            e.preventDefault();
            pick(i);
          });
          return li;
        }),
      );
      status.textContent = `${found.length} ${found.length === 1 ? 'match' : 'matches'}. Use the arrow keys to choose one.`;
    }
    list.hidden = false;
    input.setAttribute('aria-expanded', 'true');
  }

  async function search(text: string): Promise<void> {
    const mine = (request = new AbortController());
    try {
      show(await opts.source(text, mine.signal), text);
    } catch {
      // Suggestions are a convenience: if the source fails, typing a value by hand still works.
      if (!mine.signal.aborted) close();
    }
  }

  input.addEventListener('input', () => {
    cancel();
    const text = input.value.trim();
    if (!opts.accept(text)) {
      close();
      status.textContent = '';
      return;
    }
    timer = window.setTimeout(() => void search(text), opts.delayMs);
  });

  input.addEventListener('keydown', (e) => {
    if (list.hidden || items.length === 0) return;
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault();
      const step = e.key === 'ArrowDown' ? 1 : -1;
      setActive(active < 0 ? (step === 1 ? 0 : items.length - 1) : (active + step + items.length) % items.length);
    } else if (e.key === 'Enter' && active >= 0) {
      e.preventDefault();
      pick(active);
    } else if (e.key === 'Escape') {
      e.preventDefault();
      close();
    }
  });

  input.addEventListener('blur', () => {
    cancel();
    close();
  });
  input.form?.addEventListener('submit', () => {
    cancel();
    close();
  });
}
