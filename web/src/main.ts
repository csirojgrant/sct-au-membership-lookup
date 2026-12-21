// Membership lookup page (L1 to L9): which sets contain one concept.
import type { SetRecord } from '../../harvester/src/model.ts';
import { validateSctid } from '../../harvester/src/sctid.ts';
import { formatDate, formatNumber, loadSets, lookup, subsetHref, type LookupResult } from './data.ts';
import { toCsv, toJson } from './export.ts';
import { h, renderShell } from './shell.ts';
import { attachSuggest } from './suggest.ts';
import { REPO_URL, shrimpUrl, TOOLS } from './tools.ts';
import { button, download, external, plural, remembered, table } from './ui.ts';
import { versionNote } from './versionNote.ts';

renderShell(TOOLS[0]!.route);

/** The last concept looked up in this tab, restored when the user returns to the page. */
const REMEMBER_KEY = 'membership.code';

const form = document.getElementById('lookup-form') as HTMLFormElement;
const input = document.getElementById('code') as HTMLInputElement;
const errorEl = document.getElementById('code-error')!;
const statusEl = document.getElementById('status')!;
const resultsEl = document.getElementById('results')!;

if (REPO_URL) {
  (document.getElementById('feedback-link') as HTMLAnchorElement).href = `${REPO_URL}/issues/new?template=feedback.yml`;
  document.getElementById('feedback')!.hidden = false;
}

function showError(message: string): void {
  errorEl.textContent = message;
  input.setAttribute('aria-invalid', 'true');
  resultsEl.replaceChildren();
  statusEl.textContent = '';
  input.focus();
}
function clearError(): void {
  errorEl.textContent = '';
  input.removeAttribute('aria-invalid');
}

const subsetLink = (s: SetRecord) => h('a', { href: subsetHref(s), title: 'Search within this subset' }, s.title);

function render(r: LookupResult): void {
  const { meta } = r;
  if (!r.entry) {
    const message =
      `Not in any of the ${plural(meta.counts.refsets, 'refset', 'refsets')} and ` +
      `${plural(meta.counts.valuesets, 'ValueSet', 'ValueSets')} harvested on ${formatDate(meta.harvestedAt)}.`;
    resultsEl.replaceChildren(
      h('h2', {}, h('span', { class: 'sctid' }, r.sctid)),
      h('p', { class: 'notice' }, message),
      h('p', {}, 'This site only knows concepts that belong to at least one set. ', external(shrimpUrl(r.sctid), 'Check that this concept exists in Shrimp'), '.'),
    );
    statusEl.textContent = `${r.sctid}: ${message}`;
    return;
  }

  const active = r.entry.a === 1;
  const summary = `Found in ${plural(r.refsets.length, 'refset', 'refsets')} and ${plural(r.valuesets.length, 'ValueSet', 'ValueSets')}.`;
  const copy = button('Copy link', async () => {
    await navigator.clipboard.writeText(location.href);
    copy.textContent = 'Link copied';
    setTimeout(() => (copy.textContent = 'Copy link'), 2000);
  });

  resultsEl.replaceChildren(
    h('h2', {}, h('span', { id: 'concept-pt' }, r.entry.pt || '(no display term)'), ' ', h('span', { class: 'sctid' }, r.sctid)),
    h(
      'p',
      { class: 'concept-meta' },
      h('span', { id: 'concept-status', class: `badge ${active ? 'active' : 'inactive'}` }, active ? 'Active' : 'Inactive'),
      ' ',
      external(shrimpUrl(r.sctid), 'View concept in Shrimp'),
    ),
    ...(active
      ? []
      : [h('p', { class: 'banner', id: 'inactive-banner' }, h('strong', {}, 'This concept is inactive.'), ' Its memberships are still listed below.')]),
    h('p', { id: 'summary' }, summary),

    h('h3', {}, `Refsets (${formatNumber(r.refsets.length)})`),
    r.refsets.length
      ? table(
          'Reference sets containing this concept',
          ['Name', 'SCTID', 'Members'],
          r.refsets.map((s) => [subsetLink(s), external(shrimpUrl(s.id!), s.id!), formatNumber(s.total)]),
        )
      : h('p', { class: 'none' }, 'Not in any harvested refset.'),

    h('h3', {}, `ValueSets (${formatNumber(r.valuesets.length)})`),
    r.valuesets.length
      ? table(
          'NCTS ValueSets containing this concept',
          ['Title', 'Canonical URL', 'Version', 'Version Note', 'Status', 'Expansion size'],
          r.valuesets.map((s) => [subsetLink(s), h('code', {}, s.url!), s.version ?? '', versionNote(s, r.versions.get(s.k)), s.status ?? '', formatNumber(s.total)]),
        )
      : h('p', { class: 'none' }, 'Not in any harvested ValueSet.'),

    h(
      'div',
      { class: 'actions' },
      button('Download CSV', () => download(`membership-${r.sctid}.csv`, 'text/csv;charset=utf-8', toCsv(r))),
      button('Download JSON', () => download(`membership-${r.sctid}.json`, 'application/json', toJson(r))),
      copy,
    ),
  );
  statusEl.textContent = `${r.entry.pt}, ${active ? 'active' : 'inactive'}. ${summary}`;
}

let current = 0;
type History = 'push' | 'replace' | 'none';

async function run(raw: string, history_: History): Promise<void> {
  const v = validateSctid(raw);
  if (!v.ok) {
    showError(v.error === 'not-digits' ? `${v.message} To search by name, type at least 3 letters and pick a concept from the list.` : v.message);
    return;
  }
  clearError();
  input.value = v.sctid;
  remembered.set(REMEMBER_KEY, v.sctid);
  const url = new URL(location.href);
  if (history_ !== 'none' && url.searchParams.get('code') !== v.sctid) {
    url.searchParams.set('code', v.sctid);
    if (history_ === 'push') history.pushState(null, '', url);
    else history.replaceState(null, '', url);
  }
  const token = ++current;
  statusEl.textContent = 'Looking up…';
  resultsEl.setAttribute('aria-busy', 'true');
  try {
    const result = await lookup(v.sctid);
    if (token === current) render(result);
  } catch (err) {
    if (token === current) {
      resultsEl.replaceChildren(h('p', { class: 'error', role: 'alert' }, `The lookup failed: ${err instanceof Error ? err.message : String(err)}. Try again.`));
      statusEl.textContent = '';
    }
  } finally {
    if (token === current) resultsEl.removeAttribute('aria-busy');
  }
}

/** Blanks the field and the results, and forgets the remembered lookup. */
function reset(): void {
  current++;
  input.value = '';
  clearError();
  resultsEl.replaceChildren();
  statusEl.textContent = '';
  remembered.clear(REMEMBER_KEY);
}

form.addEventListener('submit', (e) => {
  e.preventDefault();
  void run(input.value, 'push');
});
input.addEventListener('input', () => {
  if (errorEl.textContent) clearError();
});
document.getElementById('clear')!.addEventListener('click', () => {
  reset();
  const url = new URL(location.href);
  if (url.searchParams.has('code')) {
    url.searchParams.delete('code');
    history.pushState(null, '', url);
  }
  statusEl.textContent = 'Cleared.';
  input.focus();
});

attachSuggest(input, (code) => {
  input.value = code;
  void run(code, 'push');
});

// Back and forward: show what that history entry showed.
window.addEventListener('popstate', () => {
  const code = new URL(location.href).searchParams.get('code');
  if (code !== null) void run(code, 'none');
  else reset();
});

// First load: a link with ?code= wins; otherwise restore what this tab last looked up.
const linked = new URL(location.href).searchParams.get('code');
const last = remembered.get<string>(REMEMBER_KEY);
if (linked !== null) void run(linked, 'none');
else if (last) void run(last, 'replace');

void loadSets().catch(() => {}); // warm the cache so the first lookup only waits for one shard
