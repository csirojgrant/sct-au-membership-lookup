// Membership lookup page (L1 to L9): which sets contain one code.
import type { SetRecord } from '../../harvester/src/model.ts';
import { validateSctid } from '../../harvester/src/sctid.ts';
import { formatDate, formatNumber, isSct, loadSets, lookup, subsetHref, type LookupResult, type Match } from './data.ts';
import { toCsv, toJson } from './export.ts';
import { h, renderShell } from './shell.ts';
import { attachSuggest } from './suggest.ts';
import { REPO_URL, shrimpUrl, TOOLS } from './tools.ts';
import { button, download, external, plural, remembered, table } from './ui.ts';
import { versionNote } from './versionNote.ts';

renderShell(TOOLS[0]!.route);

/** The last code looked up in this tab, restored when the user returns to the page. */
const REMEMBER_KEY = 'membership.code';
const MAX_CODE_LENGTH = 100;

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
const fileSlug = (code: string) => code.replace(/[^A-Za-z0-9._-]+/g, '-');

/** One code in one code system. `first` carries the ids the page is known by; later ones repeat the layout. */
function renderMatch(r: LookupResult, m: Match, first: boolean): Node[] {
  const active = m.entry.a === 1;
  const sct = isSct(m.system);
  const id = (name: string) => (first ? { id: name } : {});
  const exported = { match: m, versions: r.versions, meta: r.meta };
  const name = `membership-${fileSlug(m.code)}${first ? '' : `-${fileSlug(m.system.replace(/^.*[/:]/, ''))}`}`;
  return [
    h('h2', {}, h('span', { ...id('concept-pt') }, m.entry.pt || '(no display term)'), ' ', h('span', { class: 'sctid' }, m.code)),
    h(
      'p',
      { class: 'concept-meta' },
      h('span', { ...id('concept-status'), class: `badge ${active ? 'active' : 'inactive'}` }, active ? 'Active' : 'Inactive'),
      ' ',
      h('span', { class: 'system' }, 'Code system ', h('code', { ...id('concept-system') }, m.system)),
      ...(sct ? [' ', external(shrimpUrl(m.code), 'View concept in Shrimp')] : []),
    ),
    ...(active
      ? []
      : [h('p', { class: 'banner', ...id('inactive-banner') }, h('strong', {}, 'This concept is inactive.'), ' Its memberships are still listed below.')]),
    h('p', { ...id('summary') }, summaryOf(m)),

    h('h3', {}, `Refsets (${formatNumber(m.refsets.length)})`),
    m.refsets.length
      ? table(
          'Reference sets containing this concept',
          ['Name', 'SCTID', 'Members'],
          m.refsets.map((s) => [subsetLink(s), external(shrimpUrl(s.id!), s.id!), formatNumber(s.total)]),
        )
      : h('p', { class: 'none' }, 'Not in any harvested refset.'),

    h('h3', {}, `ValueSets (${formatNumber(m.valuesets.length)})`),
    m.valuesets.length
      ? table(
          'NCTS ValueSets containing this concept',
          ['Title', 'Canonical URL', 'Version', 'Version Note', 'Status', 'Expansion size'],
          m.valuesets.map((s) => [subsetLink(s), h('code', {}, s.url!), s.version ?? '', versionNote(s, r.versions.get(s.k)), s.status ?? '', formatNumber(s.total)]),
        )
      : h('p', { class: 'none' }, 'Not in any harvested ValueSet.'),

    h(
      'div',
      { class: 'actions' },
      button('Download CSV', () => download(`${name}.csv`, 'text/csv;charset=utf-8', toCsv(exported))),
      button('Download JSON', () => download(`${name}.json`, 'application/json', toJson(exported))),
    ),
  ];
}

const summaryOf = (m: Match) => `Found in ${plural(m.refsets.length, 'refset', 'refsets')} and ${plural(m.valuesets.length, 'ValueSet', 'ValueSets')}.`;

function render(r: LookupResult): void {
  const copy = button('Copy link', async () => {
    await navigator.clipboard.writeText(location.href);
    copy.textContent = 'Link copied';
    setTimeout(() => (copy.textContent = 'Copy link'), 2000);
  });
  const several = r.matches.length > 1;
  resultsEl.replaceChildren(
    ...(several ? [h('p', { class: 'notice', id: 'several' }, `The code ${r.code} exists in ${r.matches.length} code systems. Each is listed below.`)] : []),
    ...r.matches.flatMap((m, i) => [...(i ? [h('hr', {})] : []), ...renderMatch(r, m, i === 0)]),
    h('div', { class: 'actions' }, copy),
  );
  const m = r.matches[0]!;
  statusEl.textContent = several
    ? `${r.code} exists in ${r.matches.length} code systems.`
    : `${m.entry.pt}, ${m.entry.a === 1 ? 'active' : 'inactive'}. ${summaryOf(m)}`;
}

/** A well-formed SCTID that is in no harvested set (L6). */
function renderUnknownSctid(r: LookupResult): void {
  const { meta } = r;
  const message =
    `Not in any of the ${plural(meta.counts.refsets, 'refset', 'refsets')} and ` +
    `${plural(meta.counts.valuesets, 'ValueSet', 'ValueSets')} harvested on ${formatDate(meta.harvestedAt)}.`;
  resultsEl.replaceChildren(
    h('h2', {}, h('span', { class: 'sctid' }, r.code)),
    h('p', { class: 'notice' }, message),
    h('p', {}, 'This site only knows codes that belong to at least one set. ', external(shrimpUrl(r.code), 'Check that this concept exists in Shrimp'), '.'),
  );
  statusEl.textContent = `${r.code}: ${message}`;
}

let current = 0;
type History = 'push' | 'replace' | 'none';

async function run(raw: string, history_: History): Promise<void> {
  // Digits may be typed or pasted with spaces; any other code is taken as written.
  const code = /^[\d\s]+$/.test(raw) ? raw.replace(/\s+/g, '') : raw.trim();
  if (code === '') {
    showError('Enter an SCTID or another code. To search by name, type at least 3 letters and pick a concept from the list.');
    return;
  }
  if (code.length > MAX_CODE_LENGTH) {
    showError(`A code can be at most ${MAX_CODE_LENGTH} characters.`);
    return;
  }
  clearError();
  input.value = code;
  const token = ++current;
  statusEl.textContent = 'Looking up…';
  resultsEl.setAttribute('aria-busy', 'true');
  try {
    const result = await lookup(code);
    if (token !== current) return;
    if (result.matches.length === 0) {
      // Not a known code. Digits are most likely a mistyped SCTID, so say what is wrong with it.
      const v = /^\d+$/.test(code) ? validateSctid(code) : undefined;
      if (!v?.ok) {
        remembered.clear(REMEMBER_KEY);
        showError(
          v
            ? `${code} is not a code in any harvested set, and is not a valid SCTID. ${v.message}`
            : `“${code}” is not a code in any harvested set. To search by name, type at least 3 letters and pick a concept from the list.`,
        );
        return;
      }
    }
    remembered.set(REMEMBER_KEY, code);
    const url = new URL(location.href);
    if (history_ !== 'none' && url.searchParams.get('code') !== code) {
      url.searchParams.set('code', code);
      if (history_ === 'push') history.pushState(null, '', url);
      else history.replaceState(null, '', url);
    }
    if (result.matches.length) render(result);
    else renderUnknownSctid(result);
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
  resultsEl.removeAttribute('aria-busy');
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
