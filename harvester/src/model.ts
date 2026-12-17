// The static data model served under /data/ (see the spec, "Data model and storage").

export interface SetRecord {
  /** Small integer key used by the index. */
  k: number;
  kind: 'refset' | 'valueset';
  /** Refset SCTID (refsets only). */
  id?: string;
  /** Canonical URL (ValueSets only). */
  url?: string;
  version?: string;
  title: string;
  status?: string;
  /** Size of the full expansion, all code systems. */
  total: number;
  /** Number of SNOMED CT codes indexed from this set. */
  sct: number;
}

export interface Failure {
  kind: 'refset' | 'valueset';
  ref: string;
  version?: string;
  title: string;
  reason: string;
}

export interface Trigger {
  entryId: string;
  title: string;
}

export interface Meta {
  harvestedAt: string;
  trigger: Trigger;
  endpoint: string;
  /** SNOMED CT version the endpoint reported during the harvest. Information only. */
  sctVersion?: string;
  counts: { refsets: number; valuesets: number; concepts: number; memberships: number };
  failures: Failure[];
}

export interface IndexEntry {
  pt: string;
  a: 0 | 1;
  s: number[];
}
export type Shard = Record<string, IndexEntry>;

/** One harvested member: [code, display, inactive]. */
export type Member = [string, string, 0 | 1];

/** Intermediate output of `harvest`, input of `build-index`. */
export interface HarvestManifest {
  harvestedAt: string;
  endpoint: string;
  sctVersion?: string;
  sets: SetRecord[];
  failures: Failure[];
  requests: number;
}
