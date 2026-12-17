# Spike: harvesting from the public Ontoserver

Run on 17 December 2026 against `https://tx.ontoserver.csiro.au/fhir` (Ontoserver 6.32.3) and the NCTS
syndication feed. It answers S1 to S3 from the spec's "Risks and spikes" and records the decisions the
harvester is built on.

## Summary

| Question | Answer |
| --- | --- |
| S1: do large expansions time out or cap the page size? | No timeouts. Pages of 10,000 return in under 1 s. The server rejects a single page of 200,000 (HTTP 422); 50,000 works. **Page size set to 10,000.** |
| S2: which ValueSets mix code systems or cannot be expanded? | 208 of 210 expand. 2 fail with HTTP 404 because a code system is not on the server. 81 contain no SNOMED CT codes and 12 mix SNOMED CT with other systems. **A ValueSet the server refuses to expand is listed on the About page; every other failure fails the run.** |
| S3: how big is the index? | **56.3 MB** for 538,921 concepts and 5,042,128 memberships. The PT stays in the index; the fallback is not needed. |
| Build time | A full harvest took **4 min 17 s** (846 requests, 2 in flight). The whole run should finish in well under 15 minutes. |

## What the endpoint serves

- With no version given, SNOMED CT resolves to the SCT-AU edition, `http://snomed.info/sct/32506021000036107/version/20261130`.
  The server also holds other editions, so the harvester names the edition in every implicit ValueSet URL
  (`http://snomed.info/sct/32506021000036107?fhir_vs=…`). This selects the edition only; the version is still
  whatever the server serves, as the spec requires.
- `REFSET_ECL` = `< 446609009` matches **179 refsets**. 37 are empty. Together they have 1,267,123 members.
  The largest is Problem/Diagnosis reference set (133,609). The largest AMT refset is Containered trade
  product pack reference set (52,706).
- `ValueSet?url:below=https://healthterminologies.gov.au/fhir/ValueSet/` returns 299 resources for
  **210 canonical URLs**. The harvester keeps the highest version of each URL (158 active, 52 draft).
  Their expansions total 3,781,120 codes, of which 3,775,005 are SNOMED CT.

## S1: page size and timing

Time for one page, in milliseconds, at the start, middle and end of each expansion:

| Set | Total | 1,000 | 5,000 | 10,000 |
| --- | ---: | --- | --- | --- |
| `australian-medication-1` | 172,144 | 484 / 467 / 600 | 657 / 647 / 528 | 731 / 881 / 568 |
| Problem/Diagnosis reference set | 133,609 | 868 / 636 | 738 / 608 | 697 / 792 |
| Containered trade product pack reference set | 52,706 | 294 / 307 | 445 / 361 | 686 / 393 |

- Time per page barely grows with page size, so larger pages mean fewer requests and a shorter harvest.
- Deep offsets are no slower than the first page.
- `count=50000` returned in 2.4 s. `count=200000` was rejected with HTTP 422.
- Every one of the 387 expansions returned exactly `total` unique codes when paged at 10,000, so the U3
  check (codes received match `total`, with no duplicates across pages) holds on real data.

Decision: `PAGE_SIZE` defaults to 10,000 and can be lowered with a repository variable. The "split by ECL
sub-ranges" fallback is not needed.

## S2: ValueSet catalogue

- 127 ValueSets include SNOMED CT directly in their definition; others reach it through nested ValueSets.
- After expansion: 115 are SNOMED CT only, 12 mix SNOMED CT with other code systems, 81 have no SNOMED CT
  codes (LOINC, HL7 v3, NCTIS data components and similar). All 208 are kept in `sets.json` so the counts
  on the site are complete; only SNOMED CT codes go into the index.
- Two cannot be expanded. Both fail with HTTP 404, "A usable code system with URL
  urn:oid:1.2.36.1.2001.1005.22 could not be resolved":
  - `australian-dhs-modifications-pbs-mbs-dva-item-1` (1.0.2)
  - `australian-dhs-modified-pbs-item-1` (1.0.2)

Decision (the rule S2 asked for): when the server answers the first page of a ValueSet expansion with a 4xx
other than 429, the ValueSet is recorded in `meta.json` under `failures` and listed on the About page, and
the run continues. Any refset failure, any 5xx or network error that survives the retries, and any
expansion whose codes do not match `total` fails the run, so nothing is deployed and the marker is left
alone (U5).

## S3: index size

Full build from the harvest above:

| Measure | Value |
| --- | ---: |
| Sets indexed | 179 refsets + 208 ValueSets |
| Concepts | 538,921 |
| Memberships | 5,042,128 |
| `data/` total | 56.3 MB |
| Shard size (256 shards) | 225 KB average, 240 KB largest, before compression |
| `sets.json` | 65 KB |
| Index build time | 8 s |

A lookup fetches `sets.json` and one shard. The site is far below the 800 MB guard (U7).

## Other findings

- **AT-1b is confirmed.** 933477721000036102 is in `australian-medication-1` (checked with `$validate-code`
  and again in the built index, which lists it in 2 refsets and 8 ValueSets).
- **The ValueSet resources on this endpoint were last updated on 19 December 2023.** The SNOMED CT content
  is current, so expansions reflect the November 2026 release, but ValueSets that NCTS has published or
  revised since late 2023 may be missing or at an older version here. This needs checking with whoever
  runs the endpoint; it affects what "all NCTS ValueSets" means on the site.
- Expansions flag inactive members with `inactive: true` when `activeOnly=false` is sent. This is where
  the index's active flag comes from. ValueSet expansions follow each ValueSet's own rules about
  inactive concepts, so the flag relies mainly on the refset expansions.
- The feed has 59 entries. Each SCT-AU release has one `SCT_RF2_SNAPSHOT` entry with a stable `urn:uuid:`
  id and a title such as "SNOMED CT-AU 30 November 2026 (RF2 SNAPSHOT)". The footer drops the bracketed
  suffix. When several releases are in the feed, the newest is the one with the highest
  `ncts:contentItemVersion`.
- ECL member-field filters work on this server (`^ <refset> {{ C active = false }}` was used to find a
  refset with inactive members for the fixtures).

## Still open

- R4, fair use: no guidance from CSIRO yet. A full harvest is about 850 requests over four minutes, at
  most two at a time, once per release.
