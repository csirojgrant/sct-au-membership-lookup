// CSV and JSON exports (L7): a code's memberships, and the members of one subset.
import { systemOf, type Member, type Meta, type SetRecord } from '../../harvester/src/model.ts';
import type { Match } from './data.ts';
import type { VersionInfo } from '../../harvester/src/versions.ts';

const cell = (v: string | number): string => {
  let s = String(v);
  // Neutralise spreadsheet formulas, then quote as needed.
  if (/^[=+\-@\t\r]/.test(s)) s = `'${s}`;
  return /[",\r\n]/.test(s) ? `"${s.replaceAll('"', '""')}"` : s;
};
const csv = (rows: (string | number)[][]): string => rows.map((cells) => cells.map(cell).join(',')).join('\r\n') + '\r\n';

/** One code's memberships, with what is needed to describe them. */
export interface MembershipExport {
  match: Match;
  versions: Map<number, VersionInfo>;
  meta: Meta;
}

export function toCsv({ match: r, versions }: MembershipExport): string {
  const header = ['concept_id', 'code_system', 'concept_term', 'concept_active', 'set_type', 'set_name', 'set_id_or_url', 'set_version', 'set_version_note', 'set_status', 'set_size'];
  const row = (s: SetRecord) => [
    r.code,
    r.system,
    r.entry.pt,
    r.entry.a === 1 ? 'true' : 'false',
    s.kind,
    s.title,
    s.id ?? s.url ?? '',
    s.version ?? '',
    versions.get(s.k)?.note ?? '',
    s.status ?? '',
    s.total,
  ];
  return csv([header, ...[...r.refsets, ...r.valuesets].map(row)]);
}

export function toJson({ match: r, versions, meta }: MembershipExport): string {
  const set = (s: SetRecord) => ({
    name: s.title,
    id: s.id,
    url: s.url,
    version: s.version,
    versionNote: versions.get(s.k)?.note,
    status: s.status,
    size: s.total,
  });
  return JSON.stringify(
    {
      concept: { id: r.code, system: r.system, term: r.entry.pt, active: r.entry.a === 1 },
      harvestedAt: meta.harvestedAt,
      trigger: meta.trigger.title,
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
  const header = ['set_type', 'set_name', 'set_id_or_url', 'set_version', 'concept_id', 'concept_term', 'code_system', 'concept_active'];
  const fixed = [x.set.kind, x.set.title, x.set.id ?? x.set.url ?? '', x.set.version ?? ''];
  return csv([header, ...x.members.map((m) => [...fixed, m[0], m[1], systemOf(m), m[2] ? 'false' : 'true'])]);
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
      members: x.members.map((m) => ({ id: m[0], term: m[1], system: systemOf(m), active: !m[2] })),
    },
    null,
    1,
  );
}
