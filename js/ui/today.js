import { html, useMemo, useState, useEffect, useRef } from '../preact.js';
import { S, emit, entriesFor, dayTotals, addEntries, deleteEntry, upsertFood, toast, saveMeta, saveProfile } from '../store.js';
import { latestTrendKg, computeTargets } from '../goals.js';
import { fillTheGap } from '../fillgap.js';
import { amountText, hasUsdaKey } from '../sources.js';
import { nameParts, foodIcon } from '../foodicon.js';
import { mealFor, shortAmount } from '../entries.js';
import { fmtTime } from '../timing.js';
import { Icon } from './icons.js';
import { openSheet, goTo } from './nav.js';
import { isAiMeal, openAi } from './ai.js';
import { TodayNudge } from './cards.js';
import { openTime } from './timing.js';
import { DayStatus } from './daystatus.js';
import { DrinksCell } from './drinks.js';
import { DayRing, DayNumbers, ghostFor, overState } from './dayring.js';
import { Usuals, UsualRows, emojis, shortName } from './usuals.js';
import { useTwoColumns, useRoomy } from './layout.js';
import { openCounter } from './counter.js';
import { once } from './common.js';
import { MEALS, todayKey, addDays, parseKey, daysBetween, prettyDate, fmtInt, fmtG, fmtW, wUnit, mealLabel } from '../util.js';

function go(delta) {
  const d = addDays(S.ui.date, delta);
  S.ui.date = d > todayKey() ? todayKey() : d;
  emit();
}

// Seven days ending today (or a whole number of weeks earlier), so today is always at the right, under your thumb.
function weekOf(date) {
  const back = Math.floor(daysBetween(date, todayKey()) / 7) * 7;
  const end = addDays(todayKey(), -back);
  return Array.from({ length: 7 }, (_, i) => addDays(end, i - 6));
}

// Tap any day; the arrows move a week at a time. Each day shows a small ring of calories against its target.
function WeekStrip({ date }) {
  const days = weekOf(date);
  const today = todayKey();
  const target = S.profile.targets.kcal;
  return html`<nav class="day-strip" aria-label="Choose a day">
    <button class="ws-arrow" onClick=${() => go(-7)} aria-label="A week earlier"><${Icon} n="left" size=${18} /></button>
    ${days.map(d => {
      const kcal = entriesFor(d).reduce((s, e) => s + e.n.kcal, 0);
      const f = target > 0 ? Math.min(1, kcal / target) : 0;
      const dt = parseKey(d);
      const c = 2 * Math.PI * 13;
      return html`<button key=${d} aria-current=${d === date ? 'date' : undefined}
        class=${'ws-day' + (d === date ? ' on' : '') + (d === today ? ' today' : '') + (overState(kcal, target) === 'over' ? ' over' : '')}
        onClick=${() => { S.ui.date = d; emit(); }} aria-label=${`${dt.toLocaleDateString(undefined, { weekday: 'long', month: 'long', day: 'numeric' })}, ${kcal ? `${fmtInt(kcal)} kcal` : 'nothing logged'}`}>
        <span class="ws-dow">${dt.toLocaleDateString(undefined, { weekday: 'narrow' })}</span>
        <span class="ws-ring"><svg viewBox="0 0 30 30" aria-hidden="true">
          <circle cx="15" cy="15" r="13" class="ws-track" />
          ${kcal > 0 && html`<circle cx="15" cy="15" r="13" class="ws-fill" stroke-dasharray=${c} stroke-dashoffset=${c * (1 - f)} transform="rotate(-90 15 15)" />`}
        </svg><b class="num">${dt.getDate()}</b></span>
      </button>`;
    })}
    <button class="ws-arrow" onClick=${() => go(7)} disabled=${days[6] >= today} aria-label="A week later"><${Icon} n="right" size=${18} /></button>
  </nav>`;
}

// The one bold button on the screen. It says which meal it logs to; voice and photo sit beside it.
function LogBar({ date }) {
  const meal = mealFor(date);
  return html`<div class="log-bar">
    <button class="lb-log" onClick=${() => openSheet('add', { meal, date })}><${Icon} n="plus" size=${20} /><span>Log ${mealLabel(meal).toLowerCase()}</span></button>
    <button class="lb-chip" onClick=${() => openSheet('voice', { meal, date })} aria-label="Say what you ate"><${Icon} n="mic" size=${22} /></button>
    <button class="lb-chip" onClick=${() => openAi('photo', { meal, date })} aria-label="Log a meal photo"><${Icon} n="camera" size=${22} /></button>
  </div>`;
}

// ---------- meals ----------
const openEntry = e => openSheet(isAiMeal(e) ? 'ai-entry' : e.foodId ? 'food' : 'quick', { entry: e });

function Entry({ e, mealAt }) {
  // "Oatmeal, cooked with water" reads as "Oatmeal" with the detail underneath.
  const { title, detail } = nameParts(e.name);
  // The meal shows its time once; a row only says its own when it was eaten at another time.
  const own = Number.isFinite(e.at) && mealAt != null && Math.abs(e.at - mealAt) > 15 ? fmtTime(e.at) : '';
  return html`<button class="entry" onClick=${() => openEntry(e)}>
    <span class="e-ico" aria-hidden="true">${foodIcon(e)}</span>
    <span class="e-main">
      <span class="e-name">${title}</span>
      <span class="e-sub">${[own, shortAmount(e.amount), e.brand, detail].filter(Boolean).join(' · ')}</span>
    </span>
    <span class="e-nums num"><b>${fmtInt(e.n.kcal)}</b><small>${fmtG(e.n.p)} g P</small></span>
  </button>`;
}

// Lifters do best with protein spread over the day: about 0.4 g per kg of goal weight per meal.
const perMealProtein = () => (S.profile.lifts ? Math.round(0.4 * S.profile.goalWeightKg) : null);
const middle = a => (a.length ? [...a].sort((x, y) => x - y)[(a.length - 1) >> 1] : null);

function Meal({ meal, date, list, open, onToggle, now, chips }) {
  const kcal = list.reduce((s, e) => s + e.n.kcal, 0);
  const p = list.reduce((s, e) => s + e.n.p, 0);
  const goodP = perMealProtein();
  const at = middle(list.map(e => e.at).filter(Number.isFinite));
  const estimated = list.length > 0 && list.every(e => e.atSrc === 'est' || !Number.isFinite(e.at));
  const yesterday = list.length || chips ? [] : entriesFor(addDays(date, -1)).filter(e => e.meal === meal.id);
  const name = meal.label.toLowerCase();
  async function copy() {
    const made = await addEntries(yesterday.map(({ id, createdAt, at, atSrc, ...rest }) => ({ ...rest, date })));
    toast(`Copied ${made.length} item${made.length > 1 ? 's' : ''} to ${name}`, { label: 'Undo', fn: () => made.forEach(e => deleteEntry(e.id)) });
  }
  const head = html`<span class="meal-name">${meal.label}${at != null && html`<small class="num">${estimated ? '~' : ''}${fmtTime(at)}</small>`}</span>
    ${list.length > 0 && html`<span class="meal-nums num"><b>${fmtInt(kcal)}</b><span class=${goodP && p >= goodP ? 'good' : ''}
      title=${goodP ? `About ${goodP} g a meal spreads your protein well` : undefined}>${fmtInt(p)} g P</span></span>`}`;
  return html`<section class=${'meal' + (open && list.length ? ' open' : '') + (list.length ? '' : ' empty')}>
    <header class="meal-head">
      ${list.length ? html`<button class="meal-toggle" onClick=${onToggle} aria-expanded=${open}>${head}</button>` : html`<h2 class="meal-toggle">${head}</h2>`}
      <button class=${'icon-btn add' + (now ? ' now' : '')} onClick=${() => openSheet('add', { meal: meal.id, date })} aria-label=${'Add to ' + name}><${Icon} n="plus" /></button>
    </header>
    ${list.length > 0 && !open && html`<button class="meal-line" onClick=${onToggle} tabindex="-1" aria-hidden="true">
      <span class="ml-ico">${emojis(list)}</span><span class="ml-names">${list.map(e => shortName(e.name)).join(', ')}</span></button>`}
    ${open && list.map(e => html`<${Entry} key=${e.id} e=${e} mealAt=${at} />`)}
    ${open && list.length > 0 && html`<div class="meal-tools">
      <button onClick=${() => openTime(list)}><${Icon} n="clock" size=${16} /> ${at != null ? 'Change time' : 'Set time'}</button>
      ${list.length >= 2 && html`<button onClick=${() => openSheet('save-meal', { date, meal: meal.id })}><${Icon} n="save" size=${16} /> Save meal</button>`}
    </div>`}
    ${chips}
    ${yesterday.length > 0 && html`<button class="same-link" onClick=${() => once(copy)}>
      <${Icon} n="copy" size=${15} /> Same as ${date === todayKey() ? 'yesterday' : 'the day before'}
      <span class="num">${fmtInt(yesterday.reduce((s, e) => s + e.n.kcal, 0))} kcal</span></button>`}
  </section>`;
}

// Meals in clock order. Today opens the meal you're in and the last one you logged; the rest fold to one line.
// Past days (and wide screens, where there's room) show everything. A meal you open yourself stays open.
function Meals({ date, list, two }) {
  const isToday = date === todayKey();
  const now = mealFor(date);
  const last = list.at(-1)?.meal;
  const [picked, setPicked] = useState({});
  const seen = useRef(new Set());
  const auto = id => !isToday || two || list.length <= 3 || id === now || id === last;
  // Once shown open, a meal isn't folded again just because the clock or the last entry moved on.
  const isOpen = id => { if (picked[id] != null) return picked[id]; if (auto(id)) seen.current.add(id); return seen.current.has(id); };
  return html`<div class="meals">
    ${MEALS.map(m => {
      const own = list.filter(e => e.meal === m.id);
      const open = isOpen(m.id);
      return html`<${Meal} key=${m.id} meal=${m} date=${date} list=${own} open=${open} now=${isToday && m.id === now}
        onToggle=${() => setPicked(x => ({ ...x, [m.id]: !open }))}
        chips=${isToday && !two && m.id === now ? html`<${Usuals} key=${m.id} date=${date} meal=${m.id} />` : null} />`;
    })}
  </div>`;
}

// ---------- small cards ----------
// One-time setup reminder, once you've logged a little: the shared USDA demo key runs out quickly.
function KeyCard() {
  return html`<div class="ic-nudge" role="status">
    <span class="ic-nudge-icon"><${Icon} n="key" size=${18} /></span>
    <span class="ic-nudge-text">Barcode lookups share a public key that runs out quickly. Your own is free.</span>
    <button class="ic-nudge-go" onClick=${() => goTo('settings', 'food-data')}>Set up</button>
    <button class="ic-nudge-x" aria-label="Not now" onClick=${() => { saveMeta({ usdaCardHidden: true }); emit(); }}><${Icon} n="x" size=${16} /></button>
  </div>`;
}

// Late in the day with protein to go: a small combo that covers it within your calories. One tap adds.
// After you add one it stays put, checked, until its message is gone, so nothing swaps under your finger.
function useGap(date) {
  const live = useMemo(() => fillTheGap(date), [S.entries, date, S.profile.targets, new Date().getHours()]);
  const [held, setHeld] = useState(null);
  const timer = useRef(0);
  useEffect(() => () => clearTimeout(timer.current), []);
  if (S.meta.gapHidden === todayKey() || date !== todayKey()) return null;
  const gap = held || live;
  if (!gap) return null;
  async function add(o) {
    setHeld(gap);
    clearTimeout(timer.current);
    timer.current = setTimeout(() => setHeld(null), 5000);
    const meal = mealFor(date);
    for (const i of o.items) if (!S.foods.has(i.food.id)) await upsertFood({ ...i.food, last: { qty: i.qty, unit: i.unit.key } });
    const made = await addEntries(o.items.map(i => ({
      date, meal, foodId: i.food.id, name: i.food.name, brand: i.food.brand || '',
      qty: i.qty, unit: i.unit.key, unitLabel: i.unit.label, amount: amountText(i.qty, i.unit), grams: i.grams, n: i.n,
    })));
    toast(`Added to ${mealLabel(meal)} · ${fmtG(o.p)} g protein`, { label: 'Undo', fn: () => { made.forEach(e => deleteEntry(e.id)); setHeld(null); } });
  }
  return { gap, added: !!held, add };
}

function FillGap({ state: { gap, added, add } }) {
  const o = gap.options[0];
  return html`<section class="gap-card" aria-label="Fill the gap">
    <span class="gap-ico" aria-hidden="true">${emojis(o.items.map(i => i.food))}</span>
    <span class="gap-main"><small>+${fmtG(o.p)} g protein · ${fmtInt(o.kcal)} kcal</small>
      <b>${o.items.map(i => shortName(i.food.name)).join(' + ')}</b></span>
    <button class="icon-btn add now" onClick=${() => once(add, o)} disabled=${added} aria-label=${`Add ${o.items.map(i => `${i.food.name}, ${amountText(i.qty, i.unit)}`).join(' and ')}`}>
      <${Icon} n=${added ? 'check' : 'plus'} /></button>
    <button class="ic-nudge-x" aria-label="Hide for today" onClick=${() => { saveMeta({ gapHidden: todayKey() }); emit(); }}><${Icon} n="x" size=${16} /></button>
  </section>`;
}

// Profiles created before the lifting question existed get asked once.
function LiftCard() {
  const p = S.profile;
  async function answer(yes) {
    const next = { ...p, lifts: yes };
    if (!p.manualTargets) next.targets = computeTargets(next, p.tdee, latestTrendKg());
    await saveProfile(next);
    toast(yes ? `Protein stays at ${next.targets.protein} g, set higher for lifting` : `Protein set to ${next.targets.protein} g`);
  }
  return html`<section class="card setup-card">
    <b>Do you lift weights or strength train?</b>
    <p class="small muted">It sets your protein target. Lifting needs more to keep muscle while losing fat.</p>
    <div class="row-btns"><button class="btn small primary" onClick=${() => answer(true)}>Yes, I lift</button>
      <button class="btn small" onClick=${() => answer(false)}>No</button></div>
  </section>`;
}

// ---------- the screen ----------
export function Today() {
  const date = S.ui.date;
  const t = S.profile.targets;
  const tot = dayTotals(date);
  const units = S.settings.units;
  const weighIn = S.weights.find(w => w.date === date);
  const isToday = date === todayKey();
  const list = entriesFor(date);
  const two = useTwoColumns();
  const roomy = useRoomy();
  const ghost = two ? ghostFor(date) : null;
  const gap = useGap(date);
  const meal = mealFor(date);

  const head = html`<header class="today-head">
      <h1 class="screen-title">${prettyDate(date)}</h1>
      ${!isToday && html`<button class="btn small" onClick=${() => { S.ui.date = todayKey(); emit(); }}>Today</button>`}
      ${isToday && roomy && html`<button class="btn small counter-btn" onClick=${() => openCounter()} aria-label="Counter mode: a big view for the kitchen"><${Icon} n="rows" size=${18} /> Counter</button>`}
    </header>`;
  const strip = html`<${WeekStrip} date=${date} />`;
  const hero = html`<button class=${'day-hero' + (ghost ? ' ghosting' : '')} onClick=${() => openSheet('targets-info', { date })}
      aria-label=${`${fmtInt(tot.kcal)} of ${fmtInt(t.kcal)} kcal eaten, ${fmtInt(tot.p)} of ${fmtInt(t.protein)} g protein. See the whole day`}>
      <${DayRing} tot=${tot} t=${t} ghost=${ghost} /><${DayNumbers} tot=${tot} t=${t} ghost=${ghost} />
    </button>`;
  const status = html`<div class="status-strip">
      <button class="st-cell" onClick=${() => openSheet('weight', { date })}
        aria-label=${weighIn ? `Weighed ${fmtW(weighIn.kg, units)} ${wUnit(units)}. Change it` : 'Log your weight'}>
        <${Icon} n="scale" size=${18} /><span>${weighIn ? html`<b class="num">${fmtW(weighIn.kg, units)}</b> ${wUnit(units)}` : 'Weigh in'}</span>
      </button>
      <${DrinksCell} date=${date} />
      <${DayStatus} date=${date} />
    </div>`;
  const nudge = S.profile.lifts === undefined ? html`<${LiftCard} />`
    : isToday && !hasUsdaKey() && !S.meta.usdaCardHidden && S.entries.length >= 3 ? html`<${KeyCard} />`
    : isToday ? html`<${TodayNudge} key=${date} date=${date} />` : null;
  const meals = html`<${Meals} key=${date + two} date=${date} list=${list} two=${two} />`;
  const first = !S.entries.length && html`<p class="first-hint">Scan a barcode, search, or just say what you had. Your first meal starts the ring.</p>`;

  // Wide screens (an unfolded iPhone Duo held sideways, an iPad) and a half-folded Duo: the date and week on top; on the
  // left your day with one suggestion, and the Log button at the bottom where the left thumb rests; meals on the right,
  // scrolling on their own. Half-folded like a book, the left half holds the top and your day.
  if (two) {
    const pLeft = Math.round(t.protein - tot.p);
    return html`<div class="today-screen two">
      <div class="today-top">${head}${strip}</div>
      <div class="today-side">
        <div class="today-scroll">${hero}${status}${gap ? html`<${FillGap} state=${gap} />` : null}
          ${isToday && html`<${UsualRows} key=${meal} date=${date} meal=${meal} max=${gap ? 2 : 3} sub=${pLeft > 0 ? '' : 'protein goal met'} />`}</div>
        <${LogBar} date=${date} />
      </div>
      <div class="today-main">${nudge}${first}${meals}</div>
    </div>`;
  }
  return html`<div class="today-screen">
    ${head}${strip}${hero}<${LogBar} date=${date} />${status}${first}${nudge}${meals}${gap && html`<${FillGap} state=${gap} />`}
  </div>`;
}
