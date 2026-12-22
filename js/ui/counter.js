// Counter mode: Tally propped up in the kitchen. One half shows your day, big enough to read across the room; the
// other half has large one-tap buttons for what you usually eat. For an unfolded iPhone Duo (either way up, or half
// open on the counter) and iPad. The screen stays on while it's open, and lets go after 20 quiet minutes.
//
// It opens from the Counter button on Today. Where the browser reports the fold (js/fold.js), setting the phone down
// half open on Today opens it by itself; closed by hand, it stays closed until the phone has been opened flat again.
import { html, useState, useEffect, useRef, useMemo } from '../preact.js';
import { S, emit, dayTotals, deleteEntry } from '../store.js';
import { usualsFor } from '../usuals.js';
import { commonFoods } from '../search.js';
import { logUsual, emojis, shortName } from './usuals.js';
import { preview } from './quicklog.js';
import { DayRing, DayNumbers } from './dayring.js';
import { MealPicker, once } from './common.js';
import { Icon } from './icons.js';
import { openSheet } from './nav.js';
import { isRoomy } from './layout.js';
import { fmtInt, mealForTime, mealLabel, todayKey } from '../util.js';

const IDLE = 20 * 60 * 1000;
const STAPLES = ['usda:170894', 'usda:173424', 'usda:173944', 'usda:171287']; // for a log that's still empty
let closedByHand = false;

export function openCounter() {
  if (!S.profile || !isRoomy()) return;
  S.ui.counter = true;
  S.ui.tab = 'today';
  S.ui.date = todayKey();
  emit();
}
export function closeCounter({ byHand = false } = {}) {
  if (!S.ui.counter) return;
  if (byHand) closedByHand = true;
  S.ui.counter = false;
  emit();
}

// Half open and set down like a laptop for a moment, on Today, with nothing else open.
export function installCounter() {
  let timer;
  addEventListener('tally:fold', () => {
    clearTimeout(timer);
    if (!isRoomy()) return closeCounter(); // folded shut: back to plain Today
    if (!document.documentElement.classList.contains('fold-laptop')) { closedByHand = false; return; }
    if (closedByHand || S.settings.autoCounter === false) return;
    timer = setTimeout(() => { if (S.ui.tab === 'today' && !S.ui.sheets.length && !S.ui.counter) openCounter(); }, 600);
  });
}

// Keep the screen on while visible. If the phone says no (low power), carry on without it.
function useAwake(touched) {
  useEffect(() => {
    let lock = null, alive = true;
    const ask = async () => {
      if (!alive || document.visibilityState !== 'visible') return;
      try { lock = await navigator.wakeLock?.request('screen'); if (!alive) lock?.release(); } catch {}
    };
    ask();
    document.addEventListener('visibilitychange', ask);
    const idle = setInterval(() => { if (Date.now() - touched.current > IDLE) closeCounter(); }, 60000);
    return () => { alive = false; clearInterval(idle); document.removeEventListener('visibilitychange', ask); lock?.release?.().catch?.(() => {}); };
  }, []);
}

function tilesFor(date, meal) {
  const list = usualsFor(date, meal, 4);
  const have = new Set(list.flatMap(o => o.foods.map(f => f.foodId || f.id)));
  const byId = new Map(commonFoods().map(f => [f.id, f]));
  const spare = [...STAPLES.map(id => byId.get(id)), ...byId.values()].filter(f => f && !have.has(f.id));
  while (list.length < 4 && spare.length) {
    const f = spare.shift(), p = preview(f);
    list.push({ key: f.id, kind: 'food', title: f.name, food: f, foods: [f], kcal: p.n.kcal, p: p.n.p });
  }
  return list;
}

export function Counter() {
  const date = todayKey(); // rolls over by itself at midnight
  const [meal, setMeal] = useState(mealForTime());
  const [flash, setFlash] = useState(null);
  const [undo, setUndo] = useState(null); // the last thing added here
  const touched = useRef(Date.now());
  const timer = useRef(0);
  const root = useRef(null);
  useAwake(touched);
  useEffect(() => { root.current?.focus({ preventScroll: true }); return () => clearTimeout(timer.current); }, []);
  // Chosen once per meal, so tiles never change places while you tap.
  const tiles = useMemo(() => tilesFor(date, meal), [date, meal]);
  const t = S.profile.targets;
  const tot = dayTotals(date);
  const add = o => once(async () => {
    const made = await logUsual(o, { date, meal, quiet: true });
    setUndo({ ids: made.map(e => e.id), title: shortName(o.title) });
    setFlash(o.key);
    clearTimeout(timer.current);
    timer.current = setTimeout(() => setFlash(null), 1200);
  });
  const canUndo = undo && undo.ids.some(id => S.entries.some(e => e.id === id));
  const takeBack = () => { undo.ids.forEach(id => deleteEntry(id)); setUndo(null); };

  return html`<div class="counter" ref=${root} tabindex="-1" role="dialog" aria-label="Counter mode" onPointerDown=${() => { touched.current = Date.now(); }}>
    <div class="ct-show">
      <button class="icon-btn ct-x" onClick=${() => closeCounter({ byHand: true })} aria-label="Leave counter mode"><${Icon} n="x" /></button>
      <${DayRing} tot=${tot} t=${t} />
      <${DayNumbers} tot=${tot} t=${t} />
    </div>
    <div class="ct-hinge" aria-hidden="true"></div>
    <div class="ct-pad">
      <${MealPicker} value=${meal} onChange=${setMeal} />
      <div class="ct-tiles">
        ${tiles.map(o => html`<button key=${o.key} class=${'ct-tile' + (flash === o.key ? ' hit' : '')} onClick=${() => add(o)}
            aria-label=${`Add ${o.title} to ${mealLabel(meal).toLowerCase()}, ${fmtInt(o.kcal)} kcal`}>
          <span class="ct-ico" aria-hidden="true">${flash === o.key ? html`<${Icon} n="check" size=${34} />` : emojis(o.foods)}</span>
          <b>${shortName(o.title)}</b>
          <small class="num">${fmtInt(o.kcal)} kcal · ${fmtInt(o.p)} g P</small>
        </button>`)}
      </div>
      <div class="ct-tools">
        <button class="ct-tool" onClick=${() => openSheet('voice', { meal, date })}><${Icon} n="mic" size=${24} /><span>Say it</span></button>
        <button class="ct-scan" onClick=${() => openSheet('scanner', { meal, date })} aria-label="Scan a barcode"><${Icon} n="scan" size=${30} /></button>
        <button class="ct-tool" onClick=${takeBack} disabled=${!canUndo} aria-label=${canUndo ? `Undo ${undo.title}` : 'Nothing to undo'}><${Icon} n="undo" size=${24} /><span>Undo</span></button>
      </div>
      <p class="sr-only" role="status">${flash && undo ? `Added ${undo.title}` : ''}</p>
    </div>
  </div>`;
}
