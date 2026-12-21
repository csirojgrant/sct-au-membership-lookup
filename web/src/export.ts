// CSV and JSON exports (L7): a concept's memberships, and the members of one subset.
import type { Member, Meta, SetRecord } from '../../harvester/src/model.ts';
import type { LookupResult } from './data.ts';

const cell = (v: string | number): string => {
  let s = String(v);
  // Neutralise spreadsheet formulas, then quote as needed.
  if (/^[=+\-@\t\r]/.test(s)) s = `'${s}`;
  return /[",\r\n]/.test(s) ? `"${s.replaceAll('"', '""')}"` : s;
};
const csv = (rows: (string | number)[][]): string => rows.map((cells) => cells.map(cell).join(',')).join('\r\n') + '\r\n';

export function toCsv(r: LookupResult): string {
  const header = ['concept_id', 'concept_term', 'concept_active', 'set_type', 'set_name', 'set_id_or_url', 'set_version', 'set_version_note', 'set_status', 'set_size'];
  const row = (s: SetRecord) => [
    r.sctid,
    r.entry?.pt ?? '',
    r.entry?.a === 1 ? 'true' : 'false',
    s.kind,
    s.title,
    s.id ?? s.url ?? '',
    s.version ?? '',
    r.versions.get(s.k)?.note ?? '',
    s.status ?? '',
    s.total,
  ];
  return csv([header, ...[...r.refsets, ...r.valuesets].map(row)]);
}

export function toJson(r: LookupResult): string {
  const set = (s: SetRecord) => ({
    name: s.title,
    id: s.id,
    url: s.url,
    version: s.version,
    versionNote: r.versions.get(s.k)?.note,
    status: s.status,
    size: s.total,
  });
  return JSON.stringify(
    {
      concept: { id: r.sctid, term: r.entry?.pt ?? null, active: r.entry ? r.entry.a === 1 : null },
      harvestedAt: r.meta.harvestedAt,
      trigger: r.meta.trigger.title,
      refsets: r.refsets.map(set),
      valuesets: r.valuesets.map(set),
    },
    null,
    2,
  );
}

/** Members of one subset: the whole subset, or the matches of a search within it. */
export interface SubsetExport {
  set: SetRecord;
  versionNote?: string;
  /** The search the members were filtered by; blank means the whole subset. */
  query: string;
  members: Member[];
  meta: Meta;
}

export function subsetToCsv(x: SubsetExport): string {
  const header = ['set_type', 'set_name', 'set_id_or_url', 'set_version', 'concept_id', 'concept_term', 'concept_active'];
  const fixed = [x.set.kind, x.set.title, x.set.id ?? x.set.url ?? '', x.set.version ?? ''];
  return csv([header, ...x.members.map(([code, term, inactive]) => [...fixed, code, term, inactive ? 'false' : 'true'])]);
}

export function subsetToJson(x: SubsetExport): string {
  const s = x.set;
  return JSON.stringify(
    {
      set: { type: s.kind, name: s.title, id: s.id, url: s.url, version: s.version, versionNote: x.versionNote, status: s.status, size: s.total },
      harvestedAt: x.meta.harvestedAt,
      trigger: x.meta.trigger.title,
      query: x.query || null,
      count: x.members.length,
      members: x.members.map(([id, term, inactive]) => ({ id, term, active: !inactive })),
    },
    null,
    1,
  );
}
