// Type-ahead for the lookup box. As the user types a term, the terminology server is asked for the
// top matches; picking one fills in its SCTID and runs the lookup. This is the only part of the site
// that calls a server at run time: the lookup itself still reads the prebuilt files.
import { loadMeta } from './data.ts';
import { h } from './shell.ts';

const SCT = 'http://snomed.info/sct';
const FSN = '900000000000003001';
export const MIN_CHARS = 3;
export const DELAY_MS = 500;
export const MAX_SUGGESTIONS = 5;

export interface Suggestion {
  code: string;
  display: string;
  /** Semantic tag from the fully specified name, such as "substance" or "trade product unit of use". */
  tag: string;
}

interface Contains {
  code?: string;
  display?: string;
  designation?: { use?: { code?: string }; value?: string }[];
}

/** Active concepts of the edition the index was built from, filtered by the typed text. */
export function suggestUrl(endpoint: string, sctVersion: string | undefined, text: string): string {
  const edition = sctVersion?.replace(/\/version\/.*$/, '') || SCT;
  return (
    `${endpoint}/ValueSet/$expand?url=${encodeURIComponent(`${edition}?fhir_vs`)}` +
    `&filter=${encodeURIComponent(text)}&count=${MAX_SUGGESTIONS}&activeOnly=true&includeDesignations=true`
  );
}

export function toSuggestions(body: { expansion?: { contains?: Contains[] } }): Suggestion[] {
  return (body.expansion?.contains ?? [])
    .filter((c): c is Contains & { code: string } => !!c.code)
    .slice(0, MAX_SUGGESTIONS)
    .map((c) => {
      const fsn = c.designation?.find((d) => d.use?.code === FSN)?.value ?? '';
      return { code: c.code, display: c.display ?? c.code, tag: /\(([^()]+)\)\s*$/.exec(fsn)?.[1] ?? '' };
    });
}

/** True when the text should be searched as a term: long enough and not an identifier being typed. */
export const isTerm = (text: string): boolean => text.length >= MIN_CHARS && !/^[0-9\s]+$/.test(text);

export function attachSuggest(input: HTMLInputElement, onPick: (code: string) => void): void {
  const list = h('ul', { id: 'suggestions', role: 'listbox', 'aria-label': 'Matching concepts', hidden: true });
  const status = h('p', { class: 'sr-only', role: 'status' });
  input.after(list, status);
  input.setAttribute('role', 'combobox');
  input.setAttribute('aria-autocomplete', 'list');
  input.setAttribute('aria-controls', list.id);
  input.setAttribute('aria-expanded', 'false');

  const cache = new Map<string, Suggestion[]>();
  let items: Suggestion[] = [];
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
    if (active >= 0) input.setAttribute('aria-activedescendant', `suggestion-${active}`);
    else input.removeAttribute('aria-activedescendant');
  }

  function pick(index: number): void {
    const item = items[index];
    if (!item) return;
    cancel();
    close();
    status.textContent = '';
    onPick(item.code);
  }

  function show(found: Suggestion[], text: string): void {
    if (input.value.trim() !== text) return; // the user has typed on since this was asked
    items = found;
    active = -1;
    input.removeAttribute('aria-activedescendant');
    if (found.length === 0) {
      list.replaceChildren(h('li', { class: 'empty', role: 'presentation' }, 'No matching concepts.'));
      status.textContent = 'No matching concepts.';
    } else {
      list.replaceChildren(
        ...found.map((s, i) => {
          const li = h(
            'li',
            { id: `suggestion-${i}`, role: 'option', 'aria-selected': 'false' },
            h('span', { class: 'term' }, s.display, ...(s.tag ? [' ', h('span', { class: 'tag' }, `(${s.tag})`)] : [])),
            h('span', { class: 'sctid' }, s.code),
          );
          // mousedown, not click: keeps focus in the input so the list is not closed by its blur first.
          li.addEventListener('mousedown', (e) => {
            e.preventDefault();
            pick(i);
          });
          return li;
        }),
      );
      status.textContent = `${found.length} matching ${found.length === 1 ? 'concept' : 'concepts'}. Use the arrow keys to choose one.`;
    }
    list.hidden = false;
    input.setAttribute('aria-expanded', 'true');
  }

  async function search(text: string): Promise<void> {
    const cached = cache.get(text.toLowerCase());
    if (cached) return show(cached, text);
    request = new AbortController();
    try {
      const meta = await loadMeta();
      const res = await fetch(suggestUrl(meta.endpoint, meta.sctVersion, text), {
        headers: { Accept: 'application/fhir+json' },
        signal: request.signal,
      });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const found = toSuggestions(await res.json());
      cache.set(text.toLowerCase(), found);
      show(found, text);
    } catch {
      // Suggestions are a convenience: if the server cannot be reached, lookup by SCTID still works.
      if (!request?.signal.aborted) close();
    }
  }

  input.addEventListener('input', () => {
    cancel();
    const text = input.value.trim();
    if (!isTerm(text)) {
      close();
      status.textContent = '';
      return;
    }
    timer = window.setTimeout(() => void search(text), DELAY_MS);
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
