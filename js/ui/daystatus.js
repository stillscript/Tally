// A small pill on Today that says whether the day's log is complete, with a tap menu to mark it.
// Only complete and fasted days teach the burn estimate; partial days still count as logged in your week.
import { html, useState, useEffect, useRef } from '../preact.js';
import { dayStatusInfo, setDayStatus } from '../goals.js';
import { Icon } from './icons.js';
import { todayKey } from '../util.js';

const OPTIONS = [
  { id: 'complete', icon: 'checkCircle', label: 'Complete', sub: 'Everything I ate is logged' },
  { id: 'partial', icon: 'list', label: 'Partial', sub: 'Some of it is missing' },
  { id: 'fasted', icon: 'moon', label: 'Fasted', sub: 'Ate nothing, or close to it' },
];

function pillFor({ status, explicit }) {
  if (explicit && status === 'complete') return { cls: 'done', icon: 'check', text: 'Complete' };
  if (explicit && status === 'partial') return { cls: 'partial', icon: 'list', text: 'Partial' };
  if (explicit && status === 'fasted') return { cls: 'fasted', icon: 'moon', text: 'Fasted' };
  return { cls: 'auto', icon: 'checkCircle', text: 'Mark day' };
}

// Room on screen below and above the pill. (Keep upright turns the page, so these use the page's own layout.)
const MENU_H = 250; // about how tall the menu is
// The tab bar floats at the bottom except where it's a rail at the side (wide screens, a phone-size window held sideways).
const RAIL = matchMedia('(min-width: 860px) and (min-height: 500px), (orientation: landscape) and (max-height: 499.98px)');
const barSpace = () => (RAIL.matches && !turned() ? (document.querySelector('.today-side .log-bar') ? 88 : 8) : 90);
const turned = () => /upright-/.test(document.documentElement.className);
const pageTop = el => { let y = 0; for (let n = el; n; n = n.offsetParent) y += n.offsetTop; return y; };
const scroller = () => document.querySelector('main.screen');
function roomBelow(el) {
  if (turned()) { const s = scroller(); return s.clientHeight - (pageTop(el) - s.scrollTop + el.offsetHeight) - barSpace(); }
  return innerHeight - el.getBoundingClientRect().bottom - barSpace();
}
function roomAbove(el) {
  if (turned()) { const s = scroller(); return pageTop(el) - s.scrollTop; }
  return el.getBoundingClientRect().top;
}

export function DayStatus({ date }) {
  const [open, setOpen] = useState(false);
  const [up, setUp] = useState(false);
  const wrap = useRef(null);
  const today = todayKey();
  useEffect(() => {
    if (!open) return;
    const onKey = e => { if (e.key === 'Escape') { e.stopPropagation(); setOpen(false); } };
    window.addEventListener('keydown', onKey, true);
    wrap.current?.querySelector('[role=menuitemradio]')?.focus?.({ preventScroll: true });
    wrap.current?.querySelector('.ds-menu')?.scrollIntoView?.({ block: 'nearest' }); // short screens: bring all of it into view
    return () => window.removeEventListener('keydown', onKey, true);
  }, [open]);
  if (!date || date > today) return null;
  const info = dayStatusInfo(date);
  // Today with nothing logged yet: nothing to mark (unless already marked, e.g. fasted).
  if (date === today && info.status === 'unlogged' && !info.explicit) return null;
  const pill = pillFor(info);
  const current = info.explicit ? info.status : null;

  async function choose(id) {
    setOpen(false);
    await setDayStatus(date, id === current ? null : id);
  }

  return html`<span class="daystatus" ref=${wrap}>
    <button type="button" class=${'st-cell ds-pill ' + pill.cls} aria-label=${info.explicit ? `Day marked ${pill.text.toLowerCase()}. Change` : 'Mark this day complete, partial or fasted'} aria-haspopup="menu" aria-expanded=${open}
      onClick=${e => { if (!open) { const below = roomBelow(e.currentTarget); setUp(below < MENU_H && roomAbove(e.currentTarget) > below); } setOpen(!open); }}>
      <${Icon} n=${pill.icon} size=${18} filled=${info.explicit} />
      <span>${pill.text}</span>
    </button>
    ${open && html`<button type="button" class="ds-scrim" aria-label="Close" onClick=${() => setOpen(false)}></button>
      <div class=${'ds-menu' + (up ? ' up' : '')} role="menu" aria-label="Mark this day">
        ${OPTIONS.map(o => html`<button type="button" role="menuitemradio" aria-checked=${current === o.id}
          class=${'ds-item' + (current === o.id ? ' on' : '')} onClick=${() => choose(o.id)}>
          <${Icon} n=${o.icon} size=${20} />
          <span class="ds-text"><b>${o.label}</b><small>${o.sub}</small></span>
          ${current === o.id && html`<${Icon} n="check" size=${18} className="ds-check" />`}
        </button>`)}
        <p class="ds-foot">${current ? 'Tap the checked one again to go back to automatic. ' : ''}Only complete days (and fasted ones) teach your burn estimate.</p>
      </div>`}
  </span>`;
}
