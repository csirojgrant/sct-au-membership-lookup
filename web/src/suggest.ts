// Type-ahead for the Membership lookup box. As the user types a term, the terminology server is asked
// for the top matches; picking one fills in its code and runs the lookup. This is the only part of the
// site that calls a server at run time: the lookups themselves read the prebuilt files.
//
// One request searches all of SNOMED CT-AU together with every harvested ValueSet that holds codes from
// another code system, so the server ranks SNOMED CT and other codes in one list.
import { SCT_SYSTEM, type SetRecord } from '../../harvester/src/model.ts';
import { attachCombobox, type ComboItem } from './combobox.ts';
import { loadMeta, loadSets } from './data.ts';
import { systemLabel } from './systems.ts';

const FSN = '900000000000003001';
export const MIN_CHARS = 3;
export const DELAY_MS = 500;
export const MAX_SUGGESTIONS = 5;

export interface Suggestion {
  code: string;
  system: string;
  display: string;
  /** SNOMED CT: the semantic tag from the fully specified name. Other code systems: the system's short name. */
  tag: string;
}

interface Contains {
  system?: string;
  code?: string;
  display?: string;
  designation?: { use?: { code?: string }; value?: string }[];
}

const edition = (sctVersion: string | undefined): string => sctVersion?.replace(/\/version\/.*$/, '') || SCT_SYSTEM;

/** SNOMED CT only: active concepts of the edition the index was built from. Used when the wider search fails. */
export function suggestUrl(endpoint: string, sctVersion: string | undefined, text: string): string {
  return (
    `${endpoint}/ValueSet/$expand?url=${encodeURIComponent(`${edition(sctVersion)}?fhir_vs`)}` +
    `&filter=${encodeURIComponent(text)}&count=${MAX_SUGGESTIONS}&activeOnly=true&includeDesignations=true`
  );
}

/** ValueSets that hold codes from a code system other than SNOMED CT, as `url|version`. */
export const otherSystemValueSets = (sets: SetRecord[]): string[] =>
  sets.filter((s) => s.kind === 'valueset' && s.url && s.total !== s.sct).map((s) => (s.version ? `${s.url}|${s.version}` : s.url!));

/** Body of the `$expand` request that searches SNOMED CT-AU and those ValueSets together. */
export function suggestBody(sctVersion: string | undefined, valueSets: string[], text: string): object {
  const sct = edition(sctVersion);
  return {
    resourceType: 'Parameters',
    parameter: [
      {
        name: 'valueSet',
        resource: {
          resourceType: 'ValueSet',
          status: 'active',
          compose: {
            include: [sct === SCT_SYSTEM ? { system: SCT_SYSTEM } : { system: SCT_SYSTEM, version: sct }, ...valueSets.map((v) => ({ valueSet: [v] }))],
          },
        },
      },
      { name: 'filter', valueString: text },
      { name: 'count', valueInteger: MAX_SUGGESTIONS },
      { name: 'activeOnly', valueBoolean: true },
      { name: 'includeDesignations', valueBoolean: true },
    ],
  };
}

export function toSuggestions(body: { expansion?: { contains?: Contains[] } }): Suggestion[] {
  return (body.expansion?.contains ?? [])
    .filter((c): c is Contains & { code: string } => !!c.code)
    .slice(0, MAX_SUGGESTIONS)
    .map((c) => {
      const system = c.system ?? SCT_SYSTEM;
      const fsn = c.designation?.find((d) => d.use?.code === FSN)?.value ?? '';
      const tag = system === SCT_SYSTEM ? (/\(([^()]+)\)\s*$/.exec(fsn)?.[1] ?? '') : systemLabel(system);
      return { code: c.code, system, display: c.display ?? c.code, tag };
    });
}

/** True when the text should be searched as a term: long enough and not an identifier being typed. */
export const isTerm = (text: string): boolean => text.length >= MIN_CHARS && !/^[0-9\s]+$/.test(text);

const FHIR = 'application/fhir+json';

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
      const [meta, sets] = await Promise.all([loadMeta(), loadSets()]);
      const others = otherSystemValueSets(sets);
      let res = others.length
        ? await fetch(`${meta.endpoint}/ValueSet/$expand`, {
            method: 'POST',
            headers: { Accept: FHIR, 'Content-Type': FHIR },
            body: JSON.stringify(suggestBody(meta.sctVersion, others, text)),
            signal,
          })
        : undefined;
      // If the wider search is refused, SNOMED CT alone still works.
      if (!res?.ok) res = await fetch(suggestUrl(meta.endpoint, meta.sctVersion, text), { headers: { Accept: FHIR }, signal });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const items = toSuggestions(await res.json()).map((s) => ({ value: s.code, label: s.display, tag: s.tag, detail: s.code }));
      cache.set(key, items);
      return items;
    },
    onPick: (item) => onPick(item.value),
  });
}
