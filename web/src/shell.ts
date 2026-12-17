// Site shell: header, navigation and footer shared by every page (S2, S3).
import { formatDate, loadMeta } from './data.ts';
import { ABOUT_ROUTE, LICENCE_NOTICE, SITE_TITLE, TOOLS } from './tools.ts';

type Child = Node | string;
type Attrs = Record<string, string | boolean | undefined>;

/** Small DOM helper: h('a', { href }, 'text'). */
export function h<K extends keyof HTMLElementTagNameMap>(tag: K, attrs: Attrs = {}, ...children: Child[]): HTMLElementTagNameMap[K] {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) {
    if (v === undefined || v === false) continue;
    el.setAttribute(k, v === true ? '' : v);
  }
  el.append(...children);
  return el;
}

export function renderShell(currentRoute: string): void {
  const links = [...TOOLS.map((t) => ({ route: t.route, title: t.title, hint: t.description })), { route: ABOUT_ROUTE, title: 'About', hint: undefined }];
  document.getElementById('site-header')!.replaceChildren(
    h(
      'div',
      { class: 'bar' },
      h('a', { class: 'brand', href: './' }, SITE_TITLE),
      h(
        'nav',
        { 'aria-label': 'Main' },
        h(
          'ul',
          {},
          ...links.map((l) =>
            h('li', {}, h('a', { href: l.route, title: l.hint, 'aria-current': l.route === currentRoute ? 'page' : undefined }, l.title)),
          ),
        ),
      ),
    ),
  );

  const built = h('p', { id: 'build-info' }, 'Loading harvest details…');
  document.getElementById('site-footer')!.replaceChildren(
    built,
    h('p', { class: 'licence' }, LICENCE_NOTICE),
    h(
      'p',
      {},
      'Terminology content from the ',
      h('a', { href: 'https://www.healthterminologies.gov.au/' }, 'National Clinical Terminology Service'),
      ', Australian Digital Health Agency. ',
      h('a', { href: ABOUT_ROUTE }, 'About this site'),
      '.',
    ),
  );
  loadMeta().then(
    (meta) => {
      built.replaceChildren(
        'Content harvested on ',
        h('time', { datetime: meta.harvestedAt }, formatDate(meta.harvestedAt)),
        `. Build triggered by feed entry “${meta.trigger.title}”.`,
      );
    },
    () => {
      built.textContent = 'Harvest details are unavailable.';
    },
  );
}
