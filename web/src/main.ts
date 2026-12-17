// Concept membership lookup page (L1 to L9).
import type { SetRecord } from '../../harvester/src/model.ts';
import { validateSctid } from '../../harvester/src/sctid.ts';
import { formatDate, formatNumber, loadSets, lookup, type LookupResult } from './data.ts';
import { toCsv, toJson } from './export.ts';
import { h, renderShell } from './shell.ts';
import { attachSuggest } from './suggest.ts';
import { REPO_URL, shrimpUrl, TOOLS } from './tools.ts';

renderShell(TOOLS[0]!.route);

const form = document.getElementById('lookup-form') as HTMLFormElement;
const input = document.getElementById('code') as HTMLInputElement;
const errorEl = document.getElementById('code-error')!;
const statusEl = document.getElementById('status')!;
const resultsEl = document.getElementById('results')!;

if (REPO_URL) {
  (document.getElementById('feedback-link') as HTMLAnchorElement).href = `${REPO_URL}/issues/new?template=feedback.yml`;
  document.getElementById('feedback')!.hidden = false;
}

const plural = (n: number, one: string, many: string) => `${formatNumber(n)} ${n === 1 ? one : many}`;
const external = (href: string, text: string) => h('a', { href, target: '_blank', rel: 'noopener' }, text, h('span', { class: 'sr-only' }, ' (opens in a new tab)'));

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

function table(caption: string, headers: string[], rows: (Node | string)[][]): HTMLElement {
  return h(
    'div',
    { class: 'table-wrap' },
    h(
      'table',
      {},
      h('caption', {}, caption),
      h('thead', {}, h('tr', {}, ...headers.map((t, i) => h('th', { scope: 'col', class: i === headers.length - 1 ? 'num' : undefined }, t)))),
      h(
        'tbody',
        {},
        ...rows.map((cells) =>
          h(
            'tr',
            {},
            ...cells.map((c, i) =>
              i === 0 ? h('th', { scope: 'row' }, c) : h('td', { class: i === cells.length - 1 ? 'num' : undefined }, c),
            ),
          ),
        ),
      ),
    ),
  );
}

const refsetRow = (s: SetRecord) => [s.title, external(shrimpUrl(s.id!), s.id!), formatNumber(s.total)];
const valuesetRow = (s: SetRecord) => [s.title, h('code', {}, s.url!), s.version ?? '', s.status ?? '', formatNumber(s.total)];

function download(filename: string, mime: string, content: string): void {
  const url = URL.createObjectURL(new Blob([content], { type: mime }));
  const a = h('a', { href: url, download: filename });
  document.body.append(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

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
  const copy = h('button', { type: 'button', class: 'secondary' }, 'Copy link');
  copy.addEventListener('click', async () => {
    await navigator.clipboard.writeText(location.href);
    copy.textContent = 'Link copied';
    setTimeout(() => (copy.textContent = 'Copy link'), 2000);
  });
  const csv = h('button', { type: 'button', class: 'secondary' }, 'Download CSV');
  csv.addEventListener('click', () => download(`membership-${r.sctid}.csv`, 'text/csv;charset=utf-8', toCsv(r)));
  const json = h('button', { type: 'button', class: 'secondary' }, 'Download JSON');
  json.addEventListener('click', () => download(`membership-${r.sctid}.json`, 'application/json', toJson(r)));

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
      ? table('Reference sets containing this concept', ['Name', 'SCTID', 'Members'], r.refsets.map(refsetRow))
      : h('p', { class: 'none' }, 'Not in any harvested refset.'),

    h('h3', {}, `ValueSets (${formatNumber(r.valuesets.length)})`),
    r.valuesets.length
      ? table('NCTS ValueSets containing this concept', ['Title', 'Canonical URL', 'Version', 'Status', 'Expansion size'], r.valuesets.map(valuesetRow))
      : h('p', { class: 'none' }, 'Not in any harvested ValueSet.'),

    h('div', { class: 'actions' }, csv, json, copy),
  );
  statusEl.textContent = `${r.entry.pt}, ${active ? 'active' : 'inactive'}. ${summary}`;
}

let current = 0;
async function run(raw: string, pushHistory: boolean): Promise<void> {
  const v = validateSctid(raw);
  if (!v.ok) {
    showError(v.error === 'not-digits' ? `${v.message} To search by name, type at least 3 letters and pick a concept from the list.` : v.message);
    return;
  }
  clearError();
  input.value = v.sctid;
  if (pushHistory) {
    const url = new URL(location.href);
    if (url.searchParams.get('code') !== v.sctid) {
      url.searchParams.set('code', v.sctid);
      history.pushState(null, '', url);
    }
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

form.addEventListener('submit', (e) => {
  e.preventDefault();
  void run(input.value, true);
});
input.addEventListener('input', () => {
  if (errorEl.textContent) clearError();
});

function fromUrl(): void {
  const code = new URL(location.href).searchParams.get('code');
  if (code !== null) {
    input.value = code;
    void run(code, false);
  } else {
    input.value = '';
    clearError();
    resultsEl.replaceChildren();
  }
}
attachSuggest(input, (code) => {
  input.value = code;
  void run(code, true);
});
window.addEventListener('popstate', fromUrl);
fromUrl();
void loadSets().catch(() => {}); // warm the cache so the first lookup only waits for one shard
