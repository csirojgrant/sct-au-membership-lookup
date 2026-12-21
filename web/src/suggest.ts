// Type-ahead for the Membership lookup box. As the user types a term, the terminology server is asked
// for the top matches; picking one fills in its SCTID and runs the lookup. This is the only part of the
// site that calls a server at run time: the lookups themselves read the prebuilt files.
import { attachCombobox, type ComboItem } from './combobox.ts';
import { loadMeta } from './data.ts';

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
  const cache = new Map<string, ComboItem[]>();
  attachCombobox(input, {
    listLabel: 'Matching concepts',
    emptyText: 'No matching concepts.',
    delayMs: DELAY_MS,
    accept: isTerm,
    async source(text, signal) {
      const key = text.toLowerCase();
      const cached = cache.get(key);
      if (cached) return cached;
      const meta = await loadMeta();
      const res = await fetch(suggestUrl(meta.endpoint, meta.sctVersion, text), { headers: { Accept: 'application/fhir+json' }, signal });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const items = toSuggestions(await res.json()).map((s) => ({ value: s.code, label: s.display, tag: s.tag, detail: s.code }));
      cache.set(key, items);
      return items;
    },
    onPick: (item) => onPick(item.value),
  });
}
