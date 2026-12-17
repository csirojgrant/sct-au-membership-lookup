// NCTS syndication feed parsing (requirement U1). Pure.
import { XMLParser } from 'fast-xml-parser';

export interface FeedEntry {
  id: string;
  title: string;
  category: string;
  contentItemVersion: string;
  updated: string;
}

export const SNAPSHOT_CATEGORY = 'SCT_RF2_SNAPSHOT';

const parser = new XMLParser({
  ignoreAttributes: false,
  attributeNamePrefix: '@',
  removeNSPrefix: true,
  parseTagValue: false,
  isArray: (name) => name === 'entry' || name === 'category',
});

const text = (v: unknown): string =>
  typeof v === 'string' ? v.trim() : v && typeof v === 'object' && '#text' in v ? String((v as { '#text': unknown })['#text']).trim() : '';

export function parseFeed(xml: string): FeedEntry[] {
  const doc = parser.parse(xml) as { feed?: { entry?: Record<string, unknown>[] } };
  if (!doc.feed) throw new Error('Not an Atom feed: no <feed> element');
  const entries: FeedEntry[] = [];
  for (const e of doc.feed.entry ?? []) {
    const categories = (e.category as { '@term'?: string }[] | undefined) ?? [];
    for (const c of categories) {
      entries.push({
        id: text(e.id),
        title: text(e.title),
        category: c['@term'] ?? '',
        contentItemVersion: text(e.contentItemVersion),
        updated: text(e.updated),
      });
    }
  }
  return entries;
}

/** Entries that can trigger a build: RF2 SNAPSHOT entries of the given SNOMED CT module. */
export function qualifyingEntries(entries: FeedEntry[], module: string): FeedEntry[] {
  const prefix = `http://snomed.info/sct/${module}/version/`;
  return entries.filter((e) => e.category === SNAPSHOT_CATEGORY && e.contentItemVersion.startsWith(prefix) && e.id !== '');
}

/** The newest qualifying entry, by content version and then by updated time. */
export function newestQualifyingEntry(entries: FeedEntry[], module: string): FeedEntry | undefined {
  return qualifyingEntries(entries, module).sort(
    (a, b) => a.contentItemVersion.localeCompare(b.contentItemVersion) || a.updated.localeCompare(b.updated),
  ).at(-1);
}

/** "SNOMED CT-AU 30 November 2026 (RF2 SNAPSHOT)" -> "SNOMED CT-AU 30 November 2026" */
export function displayTitle(entry: FeedEntry): string {
  return entry.title.replace(/\s*\(RF2 SNAPSHOT\)\s*$/i, '');
}
