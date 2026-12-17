// CSV and JSON export of a lookup result (L7).
import type { SetRecord } from '../../harvester/src/model.ts';
import type { LookupResult } from './data.ts';

const cell = (v: string | number): string => {
  let s = String(v);
  // Neutralise spreadsheet formulas, then quote as needed.
  if (/^[=+\-@\t\r]/.test(s)) s = `'${s}`;
  return /[",\r\n]/.test(s) ? `"${s.replaceAll('"', '""')}"` : s;
};

export function toCsv(r: LookupResult): string {
  const header = ['concept_id', 'concept_term', 'concept_active', 'set_type', 'set_name', 'set_id_or_url', 'set_version', 'set_status', 'set_size'];
  const row = (s: SetRecord) => [
    r.sctid,
    r.entry?.pt ?? '',
    r.entry?.a === 1 ? 'true' : 'false',
    s.kind,
    s.title,
    s.id ?? s.url ?? '',
    s.version ?? '',
    s.status ?? '',
    s.total,
  ];
  return [header, ...[...r.refsets, ...r.valuesets].map(row)].map((cells) => cells.map(cell).join(',')).join('\r\n') + '\r\n';
}

export function toJson(r: LookupResult): string {
  const set = (s: SetRecord) => ({ name: s.title, id: s.id, url: s.url, version: s.version, status: s.status, size: s.total });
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
