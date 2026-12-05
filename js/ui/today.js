import { html, useMemo, useState } from '../preact.js';
import { S, emit, entriesFor, dayTotals, addEntries, deleteEntry, upsertFood, toast, saveMeta, saveProfile } from '../store.js';
import { backupOverdue } from './backup.js';
import { latestTrendKg, weightSeries, checkInDue, lifts, nutrientGuides, computeTargets } from '../goals.js';
import { fillTheGap } from '../fillgap.js';
import { amountText, hasUsdaKey } from '../sources.js';
import { Ring, MacroBar, FoodTile, RollNumber } from './common.js';
import { nameParts } from '../foodicon.js';
import { Icon } from './icons.js';
import { openSheet, goTo } from './nav.js';
import { isAiMeal, openAi } from './ai.js';
import { TodayNudge } from './cards.js';
import { TimeChip, openTime } from './timing.js';
import { DayStatus } from './daystatus.js';
import { DrinksPill } from './drinks.js';
import { useTwoColumns } from './layout.js';
import { caffeineOn } from '../drinks.js';
import { MEALS, todayKey, addDays, parseKey, prettyDate, fmtInt, fmtG, fmtW, wUnit, mealForTime, mealLabel } from '../util.js';

function go(delta) {
  S.ui.date = addDays(S.ui.date, delta);
  emit();
}

// Monday-first week containing a date.
function weekOf(date) {
  const d = parseKey(date);
  const back = (d.getDay() + 6) % 7;
  const start = addDays(date, -back);
  return Array.from({ length: 7 }, (_, i) => addDays(start, i));
}

// Tap any day of the week; arrows move a week at a time. Each day shows a tiny ring of calories vs target.
function WeekStrip({ date }) {
  const days = weekOf(date);
  const today = todayKey();
  const target = S.profile.targets.kcal;
  return html`<div class="day-strip" role="tablist" aria-label="Choose a day">
    <button class="ws-arrow" onClick=${() => go(-7)} aria-label="Previous week"><${Icon} n="left" size=${18} /></button>
    ${days.map(d => {
      const kcal = entriesFor(d).reduce((s, e) => s + e.n.kcal, 0);
      const f = target > 0 ? Math.min(1, kcal / target) : 0;
      const future = d > today;
      const dt = parseKey(d);
      const c = 2 * Math.PI * 13;
      return html`<button role="tab" aria-selected=${d === date} disabled=${future}
        class=${'ws-day' + (d === date ? ' on' : '') + (d === today ? ' today' : '') + (kcal > target * 1.08 ? ' over' : '')}
        onClick=${() => { S.ui.date = d; emit(); }} aria-label=${dt.toLocaleDateString(undefined, { weekday: 'long', month: 'long', day: 'numeric' })}>
        <span class="ws-dow">${dt.toLocaleDateString(undefined, { weekday: 'narrow' })}</span>
        <span class="ws-ring"><svg viewBox="0 0 30 30" aria-hidden="true">
          <circle cx="15" cy="15" r="13" class="ws-track" />
          ${kcal > 0 && html`<circle cx="15" cy="15" r="13" class="ws-fill" stroke-dasharray=${c} stroke-dashoffset=${c * (1 - f)} transform="rotate(-90 15 15)" />`}
        </svg><b class="num">${dt.getDate()}</b></span>
      </button>`;
    })}
    <button class="ws-arrow" onClick=${() => go(7)} disabled=${days[6] >= today} aria-label="Next week"><${Icon} n="right" size=${18} /></button>
  </div>`;
}

// The way in to logging, right on Today: search, voice or photo.
function LogBar({ date }) {
  const meal = date === todayKey() ? mealForTime() : 'dinner';
  return html`<div class="log-bar">
    <button class="lb-search" onClick=${() => openSheet('add', { meal, date })}>
      <${Icon} n="search" size=${20} /><span>Log food</span>
    </button>
    <button class="lb-chip" onClick=${() => openSheet('voice', { meal, date })} aria-label="Say what you ate"><${Icon} n="mic" size=${20} /></button>
    <button class="lb-chip" onClick=${() => openAi('photo', { meal, date })} aria-label="Log a meal photo"><${Icon} n="camera" size=${20} /></button>
  </div>`;
}

function Entry({ e }) {
  const open = () => openSheet(isAiMeal(e) ? 'ai-entry' : e.foodId ? 'food' : 'quick', { entry: e });
  // "Oatmeal, cooked with water" reads as "Oatmeal" with the detail underneath.
  const { title, detail } = nameParts(e.name);
  return html`<button class="entry" onClick=${open}>
    <${FoodTile} food=${e} />
    <span class="e-main">
      <span class="e-name">${title}</span>
      <span class="e-sub"><${TimeChip} entry=${e} />${[e.brand, detail, e.amount].filter(Boolean).join(' · ')}</span>
    </span>
    <span class="e-nums"><b>${fmtInt(e.n.kcal)}</b><small>${fmtG(e.n.p)}g P</small></span>
  </button>`;
}

// Lifters do best with protein spread over the day: about 0.4 g per kg of goal weight per meal.
const perMealProtein = () => (S.profile.lifts ? Math.round(0.4 * S.profile.goalWeightKg) : null);

function Meal({ meal, date, list }) {
  const kcal = list.reduce((s, e) => s + e.n.kcal, 0);
  const p = list.reduce((s, e) => s + e.n.p, 0);
  const goodP = perMealProtein();
  const yesterday = list.length ? [] : entriesFor(addDays(date, -1)).filter(e => e.meal === meal.id);
  async function copy() {
    const made = await addEntries(yesterday.map(({ id, createdAt, at, atSrc, ...rest }) => ({ ...rest, date })));
    toast(`Copied ${made.length} item${made.length > 1 ? 's' : ''} to ${meal.label}`, { label: 'Undo', fn: () => made.forEach(e => deleteEntry(e.id)) });
  }
  return html`<section class="meal">
    <header class="meal-head">
      <h3>${meal.label}</h3>
      ${list.length > 0 && html`<span class="meal-kcal">${fmtInt(kcal)} kcal · <span class=${goodP && p >= goodP ? 'meal-p good' : 'meal-p'}
        title=${goodP ? `About ${goodP} g a meal spreads your protein well` : ''}>${fmtInt(p)} g P</span></span>`}
      ${list.length > 0 && html`<button class="icon-btn" onClick=${() => openTime(list)} aria-label=${'Set the time for ' + meal.label}><${Icon} n="clock" size=${19} /></button>`}
      ${list.length >= 2 && html`<button class="icon-btn" onClick=${() => openSheet('save-meal', { date, meal: meal.id })} aria-label=${'Save ' + meal.label + ' as a meal for one-tap logging'}>
        <${Icon} n="save" size=${19} /></button>`}
      <button class="icon-btn add" onClick=${() => openSheet('add', { meal: meal.id, date })} aria-label=${'Add to ' + meal.label}>
        <${Icon} n="plus" />
      </button>
    </header>
    ${list.map(e => html`<${Entry} key=${e.id} e=${e} />`)}
    ${!list.length && yesterday.length > 0 && html`<button class="copy-link" onClick=${copy}>
      <${Icon} n="copy" size=${16} /> Same as yesterday? ${yesterday.length} item${yesterday.length > 1 ? 's' : ''} · ${fmtInt(yesterday.reduce((s, e) => s + e.n.kcal, 0))} kcal
    </button>`}
  </section>`;
}

// One-time setup reminder: the shared USDA demo key runs out after ~10 lookups an hour.
function KeyCard() {
  if (hasUsdaKey() || S.meta.usdaCardHidden) return null;
  return html`<section class="card setup-card">
    <div><b>Finish setup: free USDA key</b>
      <p class="small muted">Barcode lookups share a demo key that runs out after about 10 scans an hour. Your own key takes a minute and lifts that to ~1,000.</p>
      <div class="row-btns"><button class="btn small primary" onClick=${() => goTo('settings', 'food-data')}>Set it up</button>
        <button class="btn small ghost" onClick=${() => { saveMeta({ usdaCardHidden: true }); emit(); }}>Later</button></div>
    </div>
  </section>`;
}

// Late in the day with protein to go: one or two small combos that cover it within your calories. One tap adds.
function FillGap({ date }) {
  const gap = useMemo(() => fillTheGap(date), [S.entries, date, S.profile.targets, new Date().getHours()]);
  if (!gap || S.meta.gapHidden === todayKey()) return null;
  async function add(o) {
    const meal = mealForTime();
    for (const i of o.items) if (!S.foods.has(i.food.id)) await upsertFood({ ...i.food, last: { qty: i.qty, unit: i.unit.key } });
    const made = await addEntries(o.items.map(i => ({
      date, meal, foodId: i.food.id, name: i.food.name, brand: i.food.brand || '',
      qty: i.qty, unit: i.unit.key, unitLabel: i.unit.label, amount: amountText(i.qty, i.unit), grams: i.grams, n: i.n,
    })));
    toast(`Added to ${mealLabel(meal)} · ${fmtG(o.p)} g protein`, { label: 'Undo', fn: () => made.forEach(e => deleteEntry(e.id)) });
  }
  return html`<section class="card gap-card">
    <header class="gap-head">
      <span><b>Fill the gap</b><small>${fmtInt(gap.pLeft)} g protein and ${fmtInt(gap.kLeft)} kcal left today</small></span>
      <button class="icon-btn small" aria-label="Hide for today" onClick=${() => { saveMeta({ gapHidden: todayKey() }); emit(); }}><${Icon} n="x" size=${16} /></button>
    </header>
    ${gap.options.map(o => html`<div class="gap-option">
      <span class="gap-main"><b>${o.items.map(i => i.food.name).join(' + ')}</b>
        <small>${o.items.map(i => amountText(i.qty, i.unit)).join(' · ')}</small>
        <small><b class="gap-p">${fmtG(o.p)} g protein</b> · ${fmtInt(o.kcal)} kcal</small></span>
      <button class="btn small" onClick=${() => add(o)} aria-label=${'Add ' + o.items.map(i => i.food.name).join(' and ')}><${Icon} n="plus" size=${16} /> Add</button>
    </div>`)}
  </section>`;
}

// Fiber, sugars, saturated fat and sodium, folded away until you want them.
const OPEN_KEY = 'tally.nutrientsOpen';
function readOpen() {
  try { return localStorage.getItem(OPEN_KEY) === '1'; } catch { return false; }
}
function NutrientPanel({ tot, kcal }) {
  const [open, setOpen] = useState(readOpen);
  const toggle = () => {
    setOpen(!open);
    try { localStorage.setItem(OPEN_KEY, open ? '0' : '1'); } catch {}
  };
  const guides = nutrientGuides(kcal);
  const fmt = (v, unit) => (unit === 'mg' ? fmtInt(v) : fmtG(v));
  return html`<div class="nutrients">
    ${open && html`<div class="nutrient-list">
      ${guides.map(g => {
        const v = tot[g.key] || 0;
        const frac = g.target ? Math.min(1, v / g.target) : 0;
        const over = g.kind === 'limit' && v > g.target;
        const status = g.kind === 'goal' ? (v >= g.target ? 'goal met' : `${fmt(g.target - v, g.unit)} ${g.unit} to go`)
          : g.kind === 'limit' ? (over ? `${fmt(v - g.target, g.unit)} ${g.unit} over` : 'under limit') : '';
        return html`<div class=${`nutrient ${g.kind}${over ? ' over' : ''}`} title=${g.why}>
          <div class="macro-top">
            <span class="macro-label">${g.label}</span>
            <span class="macro-num"><b>${fmt(v, g.unit)}</b>${g.target ? ` / ${fmt(g.target, g.unit)}` : ''} ${g.unit}</span>
          </div>
          ${g.target ? html`<div class="bar"><div class="bar-fill" style=${{ width: frac * 100 + '%' }}></div></div>` : null}
          <span class="nutrient-note">${status ? html`<b>${status}</b> · ` : ''}${g.why}</span>
        </div>`;
      })}
      <p class="nutrient-foot">Quick adds and some database items don’t list these, so totals can read a little low.</p>
    </div>`}
    <button class="nutrients-toggle" onClick=${toggle} aria-expanded=${open}>
      ${open ? 'Hide' : 'Fiber, sugars, sodium & more'} <${Icon} n=${open ? 'up' : 'down'} size=${16} />
    </button>
  </div>`;
}

// Profiles created before the lifting question existed get asked once.
function LiftCard() {
  const p = S.profile;
  if (p.lifts !== undefined) return null;
  async function answer(yes) {
    const next = { ...p, lifts: yes };
    if (!p.manualTargets) next.targets = computeTargets(next, p.tdee, latestTrendKg());
    await saveProfile(next);
    toast(yes ? `Protein stays at ${next.targets.protein} g, set higher for lifting` : `Protein set to ${next.targets.protein} g`);
  }
  return html`<section class="card setup-card">
    <div><b>Quick question: do you lift weights or strength train?</b>
      <p class="small muted">It decides your protein target. Lifters get more (about 0.9 g per lb of goal weight) to keep muscle while losing fat.</p>
      <div class="row-btns"><button class="btn small primary" onClick=${() => answer(true)}>Yes, I lift</button>
        <button class="btn small" onClick=${() => answer(false)}>No</button></div>
    </div>
  </section>`;
}

export function Today() {
  const date = S.ui.date;
  const t = S.profile.targets;
  // Caffeine also counts entries logged before it was tracked.
  const tot = { ...dayTotals(date), caffeine: caffeineOn(date) };
  const left = t.kcal - tot.kcal;
  const over = left < 0;
  const units = S.settings.units;
  const weighIn = S.weights.find(w => w.date === date);
  const isToday = date === todayKey();
  const list = entriesFor(date);
  const two = useTwoColumns();

  const head = html`<header class="today-head">
      <h1 class="screen-title">${prettyDate(date)}</h1>
      ${!isToday && html`<button class="btn small" onClick=${() => { S.ui.date = todayKey(); emit(); }}>Today</button>`}
    </header>`;
  const strip = html`<${WeekStrip} date=${date} />`;
  const summary = html`<section class="card summary">
      <div class="ring-wrap">
        <${Ring} value=${tot.kcal} max=${t.kcal} over=${over} />
        <div class="ring-center">
          <span class=${'ring-num num' + (over ? ' over' : '')}><${RollNumber} value=${Math.abs(left)} /></span>
          <span class="ring-label">${over ? 'kcal over' : 'kcal left'}</span>
        </div>
      </div>
      <button class="summary-side" onClick=${() => openSheet('targets-info')} title="How your targets are set">
        <span class="eaten"><span><b class="num"><${RollNumber} value=${tot.kcal} /></b> eaten</span><span class="muted">of ${fmtInt(t.kcal)} <${Icon} n="info" size=${14} className="inline-icon" /></span></span>
        <${MacroBar} label="Protein" value=${tot.p} target=${t.protein} cls="protein" />
        <${MacroBar} label="Carbs" value=${tot.c} target=${t.carbs} cls="carbs" />
        <${MacroBar} label="Fat" value=${tot.f} target=${t.fat} cls="fat" />
      </button>
      <${NutrientPanel} tot=${tot} kcal=${t.kcal} />
    </section>`;
  const logBar = html`<${LogBar} date=${date} />`;
  const nudge = S.profile.lifts === undefined ? html`<${LiftCard} />`
    : isToday && !hasUsdaKey() && !S.meta.usdaCardHidden ? html`<${KeyCard} />`
    : isToday ? html`<${TodayNudge} key=${date} date=${date} />` : null;
  const pills = html`<div class="pills">
      <button class="pill" onClick=${() => openSheet('weight', { date })}>
        <${Icon} n="scale" size=${18} />
        ${weighIn ? html`<span><b>${fmtW(weighIn.kg, units)}</b> ${wUnit(units)} · trend ${fmtW(weightSeries().find(s => s.date === date)?.trend ?? latestTrendKg(), units)}</span>`
          : html`<span>${isToday ? 'Log today’s weight' : 'Log weight for this day'}</span>`}
      </button>
      <${DrinksPill} date=${date} />
      <${DayStatus} date=${date} />
    </div>`;
  const gap = html`<${FillGap} date=${date} />`;
  const meals = html`<div class="card meals">
      ${MEALS.map(m => html`<${Meal} key=${m.id} meal=${m} date=${date} list=${list.filter(e => e.meal === m.id)} />`)}
    </div>`;

  // Wide screens (an unfolded iPhone Duo held sideways, an iPad) and a half-folded Duo get their own arrangement:
  // the date and week on top, your day (ring, log bar, pills) on the left where it stays in view, and the nudge, meals
  // and Fill the gap on the right. Half-folded like a book, the left half holds the top and your day.
  if (two) {
    return html`<div class="today-screen two">
      <div class="today-top">${head}${strip}</div>
      <div class="today-side">${summary}${logBar}${pills}</div>
      <div class="today-main">${nudge}${meals}${gap}</div>
    </div>`;
  }
  return html`<div class="today-screen">
    ${head}${strip}${summary}${logBar}${nudge}${pills}${gap}${meals}
  </div>`;
}
