// About page (S1): harvest date, data source, licence notice, limitations, sets that could not be expanded.
import { formatDate, formatNumber, loadMeta } from './data.ts';
import { h, renderShell } from './shell.ts';
import { ABOUT_ROUTE, LICENCE_NOTICE } from './tools.ts';

renderShell(ABOUT_ROUTE);
document.getElementById('licence')!.textContent = LICENCE_NOTICE;

const facts = document.getElementById('harvest-facts')!;
const failures = document.getElementById('failures')!;

loadMeta().then(
  (meta) => {
    const fact = (term: string, ...value: (Node | string)[]) => [h('dt', {}, term), h('dd', {}, ...value)];
    facts.replaceChildren(
      ...fact('Harvest date', h('time', { datetime: meta.harvestedAt, id: 'harvest-date' }, formatDate(meta.harvestedAt))),
      ...fact('Triggered by feed entry', meta.trigger.title),
      ...fact('Terminology server', h('code', {}, meta.endpoint)),
      ...(meta.sctVersion ? fact('SNOMED CT version reported by the server', h('code', {}, meta.sctVersion)) : []),
      ...fact('Reference sets', formatNumber(meta.counts.refsets)),
      ...fact('ValueSets', formatNumber(meta.counts.valuesets)),
      ...fact('Concepts indexed', formatNumber(meta.counts.concepts)),
      ...fact('Memberships', formatNumber(meta.counts.memberships)),
    );
    document.getElementById('endpoint')!.replaceChildren(h('code', {}, meta.endpoint));

    if (meta.failures.length === 0) {
      failures.replaceChildren(h('p', {}, 'Every in-scope set was expanded in this harvest.'));
      return;
    }
    failures.replaceChildren(
      h('p', {}, 'The terminology server could not expand these ValueSets, so they are missing from lookup results:'),
      h(
        'ul',
        {},
        ...meta.failures.map((f) =>
          h('li', {}, h('strong', {}, f.title), ' ', h('code', {}, f.version ? `${f.ref}|${f.version}` : f.ref), h('br'), h('span', { class: 'hint' }, f.reason)),
        ),
      ),
    );
  },
  () => {
    facts.replaceChildren(h('dt', {}, 'Harvest date'), h('dd', {}, 'Unavailable'));
    failures.replaceChildren(h('p', {}, 'Harvest details are unavailable.'));
  },
);
