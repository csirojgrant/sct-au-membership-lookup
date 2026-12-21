# SCT-AU and AMT concept membership lookup

A static GitHub Pages site that answers one question about a SNOMED CT-AU or Australian Medicines
Terminology concept: which reference sets and NCTS ValueSets contain it.

No FHIR terminology operation answers "which sets contain code X", so a GitHub Actions workflow works the
answer out once per release and publishes it as static JSON. A lookup reads only those files.

The lookup box also takes a name. After 3 letters and a 0.5 s pause in typing, the page asks the terminology
server (the endpoint recorded in `data/meta.json`) for the top 5 matching active concepts; picking one runs
the lookup. This is the only run-time call to a server, and identifiers are never sent.

## How it works

```
NCTS syndication feed ──poll daily──▶ new SCT-AU SNAPSHOT entry?
                                          │ yes
                                          ▼
FHIR terminology server ──$expand──▶ harvest ──▶ build index ──▶ build site ──▶ GitHub Pages
                                                                                    │
                                                                 .harvest/last-entry-id (marker commit)
```

- **Poll.** `.github/workflows/update.yml` runs once a day and on demand. It rebuilds when the newest
  `SCT_RF2_SNAPSHOT` entry for the SCT-AU module has an `id` different from the one in
  `.harvest/last-entry-id`. The manual run has a `force` option.
- **Harvest.** Every refset matched by `REFSET_ECL` and the latest version of every ValueSet under
  `VS_URL_PREFIX` is expanded page by page. At most two requests are in flight; 429 and 5xx responses are
  retried with exponential backoff that honours `Retry-After`.
- **Index.** `data/meta.json`, `data/sets.json` and 256 shards `data/index/<xx>.json`, where `<xx>` is the
  first two hex characters of SHA-1(SCTID). The page fetches `sets.json` and one shard per lookup.
  `data/sets/<k>.json` holds each set's members (`[code, display, inactive, system]`) for the Subset
  lookup page, which fetches one such file when a subset is pinned.
- **Code systems.** Codes from every code system are harvested and indexed. The code system URI is stored
  with each member and index entry, except where it is `http://snomed.info/sct`: that is the default and
  is left out, which keeps the data about a third smaller. A shard maps a code to one entry, or to a list
  of entries when the same code exists in more than one code system. `meta.json` lists the code systems.
- **Type-ahead.** The only run-time call to the terminology server. One `$expand` POST with a `filter`
  searches all of SNOMED CT-AU together with every harvested ValueSet that holds codes from another code
  system, so the server ranks them in one list.
- **Version Note.** ValueSets whose canonical URLs differ only in the final number are generations of one
  set. The highest is "Current version"; the others say "Later version exists". This is derived in the
  browser from `sets.json` (`harvester/src/versions.ts`).
- **Deploy.** The data ships only in the Pages artifact. The only commit a run makes is the marker, and
  only after a successful deploy, so a failed build is retried at the next poll.

If any set still fails after retries, or the built site is over 800 MB, the run fails before deploying and
the live site and the marker stay as they were. The one exception is a ValueSet the server refuses to
expand at all: it is listed on the About page. See [docs/spike.md](docs/spike.md) for the measurements
behind these choices.

## Layout

| Path | Contents |
| --- | --- |
| `harvester/src` | CLI (`poll`, `harvest`, `build-index`, `check-size`, `mark`, `summary`) and its modules |
| `harvester/fixtures` | Synthetic feed and trimmed recorded FHIR responses used by every test |
| `harvester/test` | Vitest unit and whole-run tests |
| `web` | The site: Vite and plain TypeScript. Membership lookup, Subset lookup and About pages |
| `e2e` | Playwright smoke tests, run against `vite preview` with fixture data |
| `.github/workflows` | `update.yml` (poll, harvest, deploy) and `ci.yml` (tests) |
| `.harvest/last-entry-id` | The marker: id of the feed entry behind the last successful deploy |

## Develop

Needs Node 22.18 or later and pnpm 9. The harvester runs its TypeScript directly with Node.

```sh
pnpm install
pnpm dev          # the site at http://localhost:5173, using an index built from the fixtures
pnpm typecheck
pnpm test         # Vitest; no live calls
pnpm e2e          # Playwright; set PW_CHANNEL=msedge or chrome to use an installed browser
```

To run the harvester against the live endpoint, set the variables in [.env.example](.env.example) in your
shell, then:

```sh
pnpm harvester harvest --dry-run     # list every set and its size, download nothing
pnpm harvester poll                  # writes work/trigger.json
pnpm harvester harvest               # about 4 minutes
pnpm harvester build-index --out web/public/data
pnpm build && pnpm preview
```

## Configuration

All configuration is repository variables (Settings → Secrets and variables → Actions → Variables):

| Variable | Value |
| --- | --- |
| `TX_BASE_URL` | FHIR terminology endpoint, `https://tx.ontoserver.csiro.au/fhir` |
| `FEED_URL` | NCTS syndication feed |
| `REFSET_ECL` | `< 446609009` (simple type refsets). Widen it to bring in other refset types |
| `VS_URL_PREFIX` | `https://healthterminologies.gov.au/fhir/ValueSet/` |
| `SCT_AU_MODULE` | `32506021000036107` |
| `CONTACT_EMAIL` | Sent in the harvester's `User-Agent` |
| `PAGE_SIZE`, `MAX_SITE_BYTES` | Optional. Defaults: 10,000 and 800 MB |

## Adding a tool

Add the tool's page as an entry in `web/vite.config.ts` and one entry (route, title, description) to
`web/src/tools.ts`. The shell builds its navigation from that list.

## Acceptance tests

| Test | Where |
| --- | --- |
| AT-1, AT-1b | `e2e/lookup.spec.ts`; index content in `harvester/test/pipeline.test.ts` |
| AT-2, AT-3 | `e2e/lookup.spec.ts`; `harvester/test/sctid.test.ts` |
| AT-4, AT-5, AT-6 | `harvester/test/pipeline.test.ts`, which runs poll → harvest → index → size guard → deploy → marker against the fixtures |

## Licence notice

This material includes SNOMED Clinical Terms™ (SNOMED CT®) which is used by permission of the International
Health Terminology Standards Development Organisation (IHTSDO). All rights reserved. SNOMED CT® was
originally created by The College of American Pathologists. "SNOMED" and "SNOMED CT" are registered
trademarks of the IHTSDO. SNOMED CT-AU and Australian Medicines Terminology content is copyright Australian
Digital Health Agency and is published through the National Clinical Terminology Service.
