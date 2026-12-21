// The "Version Note" shown for a ValueSet, with a pop-up listing the other generations of the same set.
// The pop-up opens on hover, on keyboard focus plus Enter or Space, and on tap; Escape or a click
// elsewhere closes it.
import type { SetRecord } from '../../harvester/src/model.ts';
import type { VersionInfo } from '../../harvester/src/versions.ts';
import { formatNumber, subsetHref } from './data.ts';
import { h } from './shell.ts';

let nextId = 0;
const slug = (s: SetRecord) => s.url?.replace(/^.*\//, '') ?? s.id ?? '';

export function versionNote(set: SetRecord, info: VersionInfo | undefined): Node | string {
  if (!info) return '';
  if (info.family.length < 2) return info.note;

  const id = `version-pop-${nextId++}`;
  const pop = h(
    'div',
    { id, class: 'version-pop', popover: 'auto', role: 'group', 'aria-label': `Versions of ${set.title}` },
    h('p', { class: 'pop-title' }, `Versions of ${set.title}`),
    h(
      'ul',
      {},
      ...info.family.map((s, i) =>
        h(
          'li',
          { class: s.k === set.k ? 'this' : undefined },
          h('a', { href: subsetHref(s) }, slug(s)),
          h('span', { class: 'pop-detail' }, [s.version && `version ${s.version}`, s.status, `${formatNumber(s.total)} codes`].filter(Boolean).join(' · ')),
          h('span', { class: 'pop-flags' }, [i === info.family.length - 1 ? 'Current version' : '', s.k === set.k ? 'This result' : ''].filter(Boolean).join(' · ')),
        ),
      ),
    ),
  );
  const btn = h('button', { type: 'button', class: `note-btn ${info.note === 'Current version' ? 'current' : 'later'}`, 'aria-expanded': 'false', 'aria-controls': id }, info.note);

  let pinned = false; // opened by click or keyboard, so moving the mouse away must not close it
  let hideTimer: number | undefined;
  const isOpen = () => pop.matches(':popover-open');
  const place = () => {
    const r = btn.getBoundingClientRect();
    pop.style.top = `${Math.min(r.bottom + 6, window.innerHeight - pop.offsetHeight - 8)}px`;
    pop.style.left = `${Math.max(8, Math.min(r.left, window.innerWidth - pop.offsetWidth - 8))}px`;
  };
  const open = () => {
    window.clearTimeout(hideTimer);
    if (!isOpen()) pop.showPopover();
    place();
  };
  const hideSoon = () => {
    if (pinned) return;
    hideTimer = window.setTimeout(() => isOpen() && pop.hidePopover(), 250);
  };

  btn.addEventListener('click', () => {
    pinned = true;
    open();
  });
  btn.addEventListener('mouseenter', open);
  btn.addEventListener('mouseleave', hideSoon);
  pop.addEventListener('mouseenter', () => window.clearTimeout(hideTimer));
  pop.addEventListener('mouseleave', hideSoon);
  pop.addEventListener('toggle', () => {
    btn.setAttribute('aria-expanded', String(isOpen()));
    if (!isOpen()) pinned = false;
  });
  // Keep the pop-up attached to its button when the page or the table scrolls. (Closing it on scroll
  // would also close it when the browser scrolls a newly focused button into view.)
  window.addEventListener('scroll', () => isOpen() && place(), { passive: true, capture: true });
  window.addEventListener('resize', () => isOpen() && place(), { passive: true });

  return h('span', { class: 'note' }, btn, pop);
}
