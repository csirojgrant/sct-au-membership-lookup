// Subset lookup page: pin one refset or ValueSet, then search within its members.
// Everything is read from the prebuilt files; the terminology server is not called.
import { SCT_SYSTEM, systemOf, type Member, type Meta, type SetRecord } from '../../harvester/src/model.ts';
import { versionInfo, type VersionInfo } from '../../harvester/src/versions.ts';
import { attachCombobox } from './combobox.ts';
import { findSet, formatNumber, loadMembers, loadMeta, loadSets, setRef } from './data.ts';
import { subsetToCsv, subsetToJson } from './export.ts';
import { h, renderShell } from './shell.ts';
import { indexMembers, searchMembers, type MemberIndex } from './subsetSearch.ts';
import { shrimpUrl, SUBSET_ROUTE } from './tools.ts';
import { button, download, external, plural, remembered, table } from './ui.ts';
import { versionNote } from './versionNote.ts';

renderShell(SUBSET_ROUTE);

const PAGE = 50;
const REMEMBER_KEY = 'subset.state';
/** What the page is showing. `q` undefined means a subset is pinned but nothing has been searched. */
interface State {
  set?: string;
  q?: string;
}

const picker = document.getElementById('picker') as HTMLFormElement;
const setInput = document.getElementById('set') as HTMLInputElement;
const setError = document.getElementById('set-error')!;
const pinnedEl = document.getElementById('pinned')!;
const memberForm = document.getElementById('member-form') as HTMLFormElement;
const qInput = document.getElementById('q') as HTMLInputElement;
const statusEl = document.getElementById('status')!;
const resultsEl = document.getElementById('results')!;

let sets: SetRecord[] = [];
let versions = new Map<number, VersionInfo>();
let meta: Meta | undefined;
let pinned: SetRecord | undefined;
let index: MemberIndex | undefined;
let loadToken = 0;

const slug = (s: SetRecord) => s.url?.replace(/^.*\//, '') ?? s.id ?? '';
const fileSlug = (s: SetRecord) => slug(s).replace(/[^A-Za-z0-9._-]+/g, '-');

function save(state: State, how: 'push' | 'replace' | 'none'): void {
  if (state.set) remembered.set(REMEMBER_KEY, state);
  else remembered.clear(REMEMBER_KEY);
  if (how === 'none') return;
  const url = new URL(location.href);
  url.search = '';
  if (state.set) url.searchParams.set('set', state.set);
  if (state.set && state.q !== undefined) url.searchParams.set('q', state.q);
  if (url.href === location.href) return;
  if (how === 'push') history.pushState(null, '', url);
  else history.replaceState(null, '', url);
}

function readUrl(): State {
  const p = new URL(location.href).searchParams;
  const set = p.get('set') ?? undefined;
  // A link that only names the subset lists its first members, the same as pinning it by hand.
  return { set, q: set ? (p.get('q') ?? '') : undefined };
}

// ---- Picking a subset -------------------------------------------------------------------------

/** Sets whose name, SCTID or URL matches every word typed; names that start with the text come first. */
function matchSets(text: string): SetRecord[] {
  const tokens = text.toLowerCase().split(/\s+/).filter(Boolean);
  const hay = (s: SetRecord) => `${s.title} ${s.id ?? ''} ${s.url ?? ''}`.toLowerCase();
  const first = tokens[0] ?? '';
  return sets
    .filter((s) => tokens.every((t) => hay(s).includes(t)))
    .sort((a, b) => Number(b.title.toLowerCase().startsWith(first)) - Number(a.title.toLowerCase().startsWith(first)) || a.title.localeCompare(b.title) || setRef(a).localeCompare(setRef(b)))
    .slice(0, 8);
}

attachCombobox(setInput, {
  listLabel: 'Matching subsets',
  emptyText: 'No matching refset or ValueSet.',
  delayMs: 120,
  accept: (text) => text.length >= 2,
  source: async (text) =>
    matchSets(text).map((s) => ({
      value: setRef(s),
      label: s.title,
      tag: s.kind === 'refset' ? 'refset' : `ValueSet ${slug(s)}`,
      detail: s.kind === 'refset' ? s.id : `${formatNumber(s.total)} codes`,
    })),
  onPick: (item) => void pin(item.value, '', 'push'),
});

picker.addEventListener('submit', (e) => {
  e.preventDefault();
  const text = setInput.value.trim();
  const exact = findSet(sets, text) ?? (matchSets(text).length === 1 ? matchSets(text)[0] : undefined);
  if (exact) void pin(setRef(exact), '', 'push');
  else setError.textContent = text ? 'Pick a subset from the list.' : 'Type part of a name, a refset SCTID or a ValueSet URL.';
});
setInput.addEventListener('input', () => (setError.textContent = ''));

// ---- The pinned subset -------------------------------------------------------------------------

function renderPinned(s: SetRecord): void {
  const other = s.total - s.sct;
  const fact = (term: string, ...value: (Node | string)[]) => [h('dt', {}, term), h('dd', {}, ...value)];
  pinnedEl.replaceChildren(
    h('p', { class: 'pin-label' }, 'Pinned subset'),
    h('h2', { id: 'pinned-title' }, s.title),
    h(
      'dl',
      { class: 'facts' },
      ...fact('Type', s.kind === 'refset' ? 'Reference set' : 'NCTS ValueSet'),
      ...(s.kind === 'refset'
        ? fact('SCTID', external(shrimpUrl(s.id!), s.id!))
        : [
            ...fact('Canonical URL', h('code', {}, s.url!)),
            ...fact('Version', s.version ?? ''),
            ...fact('Version Note', versionNote(s, versions.get(s.k))),
            ...fact('Status', s.status ?? ''),
          ]),
      ...fact(s.kind === 'refset' ? 'Members' : 'Expansion size', formatNumber(s.total)),
      ...fact(other > 0 && s.sct > 0 ? 'Code systems' : 'Code system', h('span', { id: 'pinned-systems' }, other === 0 ? h('code', {}, SCT_SYSTEM) : 'Loading…')),
    ),
    h('div', { class: 'actions' }, button('Change subset', () => unpin('push'))),
  );
}

/** Lists the code systems the pinned subset draws on, with the number of codes from each. */
function renderSystems(members: Member[]): void {
  const counts = new Map<string, number>();
  for (const m of members) counts.set(systemOf(m), (counts.get(systemOf(m)) ?? 0) + 1);
  const el = document.getElementById('pinned-systems');
  if (!el || counts.size === 0) return;
  const several = counts.size > 1;
  el.replaceChildren(
    ...[...counts]
      .sort((a, b) => b[1] - a[1])
      .map(([system, n]) => h('span', { class: 'system-line' }, h('code', {}, system), ...(several ? [` ${plural(n, 'code', 'codes')}`] : []))),
  );
}

async function pin(ref: string, q: string | undefined, how: 'push' | 'replace' | 'none'): Promise<void> {
  const s = findSet(sets, ref);
  if (!s) {
    unpin('none');
    setError.textContent = 'That subset is not in the current harvest. Pick one from the list.';
    return;
  }
  const token = ++loadToken;
  pinned = s;
  index = undefined;
  setError.textContent = '';
  picker.hidden = true;
  pinnedEl.hidden = false;
  memberForm.hidden = false;
  renderPinned(s);
  qInput.value = q ?? '';
  save({ set: ref, q }, how);
  resultsEl.replaceChildren(h('p', { class: 'none' }, 'Loading members…'));
  statusEl.textContent = `Pinned ${s.title}. Loading members.`;
  resultsEl.setAttribute('aria-busy', 'true');
  try {
    const members: Member[] = await loadMembers(s.k);
    if (token !== loadToken) return;
    index = indexMembers(members);
    renderSystems(members);
    if (q === undefined) {
      resultsEl.replaceChildren();
      statusEl.textContent = `Pinned ${s.title}.`;
    } else renderResults(q);
  } catch (err) {
    if (token !== loadToken) return;
    resultsEl.replaceChildren(h('p', { class: 'error', role: 'alert' }, `The members could not be loaded: ${err instanceof Error ? err.message : String(err)}. Try again.`));
    statusEl.textContent = '';
  } finally {
    if (token === loadToken) resultsEl.removeAttribute('aria-busy');
  }
}

function unpin(how: 'push' | 'replace' | 'none'): void {
  loadToken++;
  pinned = undefined;
  index = undefined;
  picker.hidden = false;
  pinnedEl.hidden = true;
  pinnedEl.replaceChildren();
  memberForm.hidden = true;
  qInput.value = '';
  setInput.value = '';
  resultsEl.replaceChildren();
  statusEl.textContent = '';
  save({}, how);
  if (how === 'push') setInput.focus();
}

// ---- Searching within it ------------------------------------------------------------------------

function renderResults(q: string): void {
  if (!pinned || !index || !meta) return;
  const set = pinned;
  const ix = index;
  const found = searchMembers(ix, q);
  const blank = q.trim() === '';
  const what = blank ? ['member', 'members'] : ['match', 'matches'];
  let shown = Math.min(PAGE, found.length);

  const rows = (from: number, to: number) =>
    found.slice(from, to).map((i) => {
      const member = ix.members[i]!;
      const [code, term, inactive] = member;
      return [
        term || '(no display term)',
        h('a', { href: `./?code=${encodeURIComponent(code)}`, title: 'Show every set that contains this code' }, code),
        h('code', {}, systemOf(member)),
        inactive ? h('span', { class: 'badge inactive' }, 'Inactive') : 'Active',
      ];
    });

  const summary = h('p', { id: 'summary' });
  const more = button(`Show ${PAGE} more`, () => {
    const next = Math.min(shown + PAGE, found.length);
    const body = resultsEl.querySelector('tbody')!;
    const extra = table('', ['', '', '', ''], rows(shown, next), false).querySelector('tbody')!;
    body.append(...extra.children);
    shown = next;
    describe();
  });
  function describe(): void {
    const of = plural(found.length, what[0]!, what[1]!);
    const tail = blank ? '' : ` for “${q.trim()}”`;
    summary.textContent =
      found.length === 0
        ? blank
          ? 'This subset has no members.'
          : `No members match “${q.trim()}”.`
        : shown < found.length
          ? `Showing the first ${formatNumber(shown)} of ${of}${tail}. There are more.`
          : `Showing all ${of}${tail}.`;
    more.hidden = shown >= found.length;
    statusEl.textContent = summary.textContent;
  }

  const exported = () => ({ set, versionNote: versions.get(set.k)?.note, query: q.trim(), members: found.map((i) => ix.members[i]!), meta: meta! });
  const scope = blank ? `all ${plural(found.length, 'member', 'members')}` : plural(found.length, 'match', 'matches');
  const name = `subset-${fileSlug(set)}${blank ? '' : '-matches'}`;

  resultsEl.replaceChildren(
    h('h3', {}, blank ? 'Members' : 'Matching members'),
    summary,
    ...(found.length ? [table(`Members of ${set.title}`, ['Name', 'Code', 'Code system', 'Status'], rows(0, shown), false), h('div', { class: 'actions' }, more)] : []),
    ...(found.length
      ? [
          h(
            'div',
            { class: 'actions' },
            button(`Download CSV (${scope})`, () => download(`${name}.csv`, 'text/csv;charset=utf-8', subsetToCsv(exported()))),
            button(`Download JSON (${scope})`, () => download(`${name}.json`, 'application/json', subsetToJson(exported()))),
          ),
        ]
      : []),
  );
  describe();
}

memberForm.addEventListener('submit', (e) => {
  e.preventDefault();
  if (!pinned) return;
  const q = qInput.value.trim();
  save({ set: setRef(pinned), q }, 'push');
  if (index) renderResults(q);
});

document.getElementById('clear')!.addEventListener('click', () => {
  if (!pinned) return;
  qInput.value = '';
  resultsEl.replaceChildren();
  statusEl.textContent = 'Cleared.';
  save({ set: setRef(pinned) }, 'push');
  qInput.focus();
});

// ---- Start-up, restore, back and forward ------------------------------------------------------------

function show(state: State, how: 'replace' | 'none'): void {
  if (!state.set) unpin('none');
  else if (pinned && setRef(pinned) === state.set && index) {
    qInput.value = state.q ?? '';
    save(state, how);
    if (state.q === undefined) resultsEl.replaceChildren();
    else renderResults(state.q);
  } else void pin(state.set, state.q, how);
}

window.addEventListener('popstate', () => show(readUrl(), 'none'));

Promise.all([loadSets(), loadMeta()]).then(
  ([allSets, m]) => {
    sets = allSets;
    meta = m;
    versions = versionInfo(sets);
    // A link with ?set= wins; otherwise restore what this tab last showed.
    const linked = readUrl();
    if (linked.set) show(linked, 'none');
    else {
      const last = remembered.get<State>(REMEMBER_KEY);
      if (last?.set) show(last, 'replace');
    }
  },
  () => {
    setError.textContent = 'The list of subsets could not be loaded. Reload the page to try again.';
  },
);
