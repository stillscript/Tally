// One-tap suggestions built from what you usually eat (js/usuals.js): chips on Today, tiles in Counter mode.
import { html, useMemo, useState } from '../preact.js';
import { S, addEntries, deleteEntry, upsertFood, toast } from '../store.js';
import { usualsFor, yesterdayAll } from '../usuals.js';
import { isOrder } from '../orders.js';
import { preview, entryOf, quickLog } from './quicklog.js';
import { logSavedMeal } from './meals.js';
import { nameParts, foodIcon } from '../foodicon.js';
import { Icon } from './icons.js';
import { once } from './common.js';
import { fmtInt, mealLabel, prettyDate } from '../util.js';

const fresh = ({ id, createdAt, at, atSrc, ...rest }) => rest;
const undoAll = made => ({ label: 'Undo', fn: () => made.forEach(e => deleteEntry(e.id)) });
export const shortName = name => nameParts(name).title;
export const emojis = foods => [...new Set(foods.map(f => foodIcon(f)))].slice(0, 3).join('');

// Log any suggestion. Returns the entries made; `quiet` leaves the message to the caller.
export async function logUsual(o, { date, meal, quiet = false }) {
  if (o.kind === 'food') return [await quickLog(o.food, { date, meal, quiet })];
  if (o.kind === 'meal') return logSavedMeal(o.m, { date, meal, quiet });
  let list;
  if (o.kind === 'combo') {
    for (const f of o.foods) await upsertFood({ ...f, last: preview(f).a });
    list = o.foods.map(f => entryOf(f, { date, meal }));
  } else list = o.entries.map(e => ({ ...fresh(e), date, meal }));
  const made = await addEntries(list);
  if (!quiet) toast(`Added ${made.length} item${made.length > 1 ? 's' : ''} to ${mealLabel(meal)} · ${fmtInt(o.kcal)} kcal`, undoAll(made));
  return made;
}

// Copy a whole day, meal by meal, so each keeps its own usual time.
export async function copyDay(day, date) {
  const made = [];
  for (const m of day.meals) made.push(...await addEntries(day.list.filter(e => e.meal === m.id).map(e => ({ ...fresh(e), date }))));
  toast(`Copied ${made.length} items from the day before`, undoAll(made));
}

// Chosen once per day and meal, so chips never move under your finger. One you've used shows a check and stays put.
export function Usuals({ date, meal, max = 3 }) {
  const list = useMemo(() => usualsFor(date, meal, max), [date, meal, S.meals.length]);
  const [used, setUsed] = useState(() => new Set());
  const all = useMemo(() => yesterdayAll(date), [date, S.entries]);
  if (!list.length && !all) return null;
  const add = o => once(async () => {
    await logUsual(o, { date, meal });
    setUsed(s => new Set(s).add(o.key));
  });
  return html`<div class="usuals" role="group" aria-label=${'Your usuals for ' + mealLabel(meal).toLowerCase()}>
    ${list.map(o => html`<button key=${o.key} class=${'usual' + (used.has(o.key) ? ' done' : '')} onClick=${() => add(o)}
        aria-label=${`Add ${o.kind === 'food' ? shortName(o.title) : `${o.title}: ${o.foods.map(f => shortName(f.name)).join(', ')}`}, ${fmtInt(o.kcal)} kcal`}>
      <span class="usual-ico" aria-hidden="true">${emojis(o.foods)}</span>
      <span class="usual-t">${shortName(o.title)}</span>
      <span class="usual-k num">${fmtInt(o.kcal)}</span>
      <${Icon} n=${used.has(o.key) ? 'check' : 'plus'} size=${15} />
    </button>`)}
    ${all && html`<button class="usual quiet" onClick=${() => once(copyDay, all, date)}>
      <${Icon} n="copy" size=${15} /><span class="usual-t">All of ${prettyDate(date) === 'Today' ? 'yesterday' : 'the day before'}</span>
      <span class="usual-k num">${all.list.length} items</span></button>`}
  </div>`;
}

// The same suggestions as rows, for the left column on wide screens.
export function UsualRows({ date, meal, max = 3, sub }) {
  const list = useMemo(() => usualsFor(date, meal, max), [date, meal, S.meals.length]);
  const [used, setUsed] = useState(() => new Set());
  if (!list.length) return null;
  const add = o => once(async () => {
    await logUsual(o, { date, meal });
    setUsed(s => new Set(s).add(o.key));
  });
  return html`<section class="usual-rows" aria-label=${'Your usuals for ' + mealLabel(meal).toLowerCase()}>
    <header><b>For ${mealLabel(meal).toLowerCase()}</b>${sub && html`<span>${sub}</span>`}</header>
    ${list.map(o => html`<button key=${o.key} class=${'usual-row' + (used.has(o.key) ? ' done' : '')} onClick=${() => add(o)}
        aria-label=${`Add ${o.title}, ${fmtInt(o.kcal)} kcal`}>
      <span class="ur-ico" aria-hidden="true">${emojis(o.foods.slice(0, 1))}</span>
      <span class="ur-main"><b>${shortName(o.title)}</b><small>${o.kind === 'food' ? (isOrder(o.food) && o.food.brand) || preview(o.food).text : o.foods.map(f => shortName(f.name)).join(', ')}</small></span>
      <span class="ur-nums num"><b>${fmtInt(o.kcal)}</b><small>${fmtInt(o.p)} g P</small></span>
      <span class="ur-add"><${Icon} n=${used.has(o.key) ? 'check' : 'plus'} size=${18} /></span>
    </button>`)}
  </section>`;
}
