// What you usually have: saved meals that fit a meal, and foods you keep logging together ("combos").
// Everything comes from your own last 30 days; nothing is guessed with fewer than three examples.
import { S, entriesFor, recentFoods } from './store.js';
import { rankForMeal, preview } from './ui/quicklog.js';
import { isOrder, orderAlias } from './orders.js';
import { MEALS, addDays, todayKey } from './util.js';

const DAYS = 30;
const MIN_TIMES = 3;

// Days in the last month → the set of foods logged at this meal.
function mealDays(meal) {
  const since = addDays(todayKey(), -DAYS);
  const days = new Map();
  for (const e of S.entries) {
    if (e.meal !== meal || !e.foodId || e.date < since || e.date >= todayKey()) continue;
    const f = S.foods.get(e.foodId);
    if (!f || f.aiItems || S.meta.hiddenFoods?.[e.foodId]) continue;
    if (!days.has(e.date)) days.set(e.date, new Set());
    days.get(e.date).add(e.foodId);
  }
  return [...days.values()];
}

// The foods most often eaten together at a meal: the strongest pair, plus anything that nearly always comes with it.
export function usualCombo(meal) {
  const days = mealDays(meal);
  const pairs = new Map();
  for (const set of days) {
    const ids = [...set].sort();
    for (let i = 0; i < ids.length; i++) for (let j = i + 1; j < ids.length; j++) {
      const k = ids[i] + '\n' + ids[j];
      pairs.set(k, (pairs.get(k) || 0) + 1);
    }
  }
  const best = [...pairs].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))[0];
  if (!best || best[1] < MIN_TIMES) return null;
  const ids = best[0].split('\n');
  let count = best[1];
  for (;;) {
    const withAll = days.filter(s => ids.every(id => s.has(id)));
    const next = new Map();
    for (const s of withAll) for (const id of s) if (!ids.includes(id)) next.set(id, (next.get(id) || 0) + 1);
    const top = [...next].sort((a, b) => b[1] - a[1])[0];
    if (!top || ids.length >= 4 || top[1] < MIN_TIMES || top[1] < withAll.length * 0.7) break;
    ids.push(top[0]);
    count = top[1];
  }
  const foods = ids.map(id => S.foods.get(id)).sort((a, b) => preview(b).n.kcal - preview(a).n.kcal);
  return { foods, count };
}

const sumOf = list => list.reduce((t, n) => ({ kcal: t.kcal + n.kcal, p: t.p + n.p }), { kcal: 0, p: 0 });

// Saved meals whose foods you mostly eat at this meal, best fit first; ones never logged here still count if used lately.
export function mealsFor(meal) {
  const since = addDays(todayKey(), -DAYS);
  const at = new Map(), any = new Map();
  for (const e of S.entries) {
    if (e.date < since) continue;
    const k = e.foodId || e.name;
    any.set(k, (any.get(k) || 0) + 1);
    if (e.meal === meal) at.set(k, (at.get(k) || 0) + 1);
  }
  const fit = m => m.items.reduce((s, i) => { const k = i.foodId || i.name; return s + (any.get(k) ? (at.get(k) || 0) / any.get(k) : 0); }, 0) / (m.items.length || 1);
  return S.meals.map(m => ({ m, fit: fit(m) })).sort((a, b) => b.fit - a.fit || b.m.usedAt - a.m.usedAt);
}

const timesAt = (id, meal, idOf) => { const since = addDays(todayKey(), -DAYS); return S.entries.filter(e => e.meal === meal && e.date >= since && idOf(e.foodId) === id).length; };

// Up to `max` one-tap suggestions for a meal, best first: { key, kind, title, foods, kcal, p, ... }.
export function usualsFor(date, meal, max = 3) {
  const here = entriesFor(date).filter(e => e.meal === meal);
  const alias = orderAlias(), idOf = id => alias.get(id) || id;
  const have = new Set(here.map(e => idOf(e.foodId)));
  const out = [];
  const yesterday = entriesFor(addDays(date, -1)).filter(e => e.meal === meal);
  if (!here.length && yesterday.length) {
    out.push({ key: 'yesterday', kind: 'entries', title: 'Same as yesterday', entries: yesterday, foods: yesterday, ...sumOf(yesterday.map(e => e.n)) });
  }
  const covered = new Set(have);
  const top = mealsFor(meal).find(x => x.fit >= 0.5 && x.m.items.some(i => !have.has(i.foodId)));
  if (top) {
    out.push({ key: 'meal:' + top.m.id, kind: 'meal', title: top.m.name, m: top.m, foods: top.m.items, ...sumOf(top.m.items.map(i => i.n)) });
    top.m.items.forEach(i => covered.add(i.foodId));
  }
  const combo = usualCombo(meal);
  if (combo && !combo.foods.every(f => covered.has(f.id)) && !combo.foods.some(f => have.has(f.id))) {
    const ids = combo.foods.map(f => f.id).sort().join();
    const same = yesterday.length && yesterday.map(e => e.foodId).sort().join() === ids; // already offered as "Same as yesterday"
    if (!same) out.push({ key: 'combo:' + ids, kind: 'combo', title: 'Your usual', foods: combo.foods, count: combo.count, ...sumOf(combo.foods.map(f => preview(f).n)) });
    combo.foods.forEach(f => covered.add(f.id));
  }
  for (const f of rankForMeal(recentFoods(40), meal)) {
    if (out.length >= max) break;
    // Photo and spoken estimates are one-offs. A restaurant order you've had here twice this month is a regular.
    if (covered.has(f.id) || (f.aiItems && !isOrder(f)) || (isOrder(f) && timesAt(f.id, meal, idOf) < 2)) continue;
    out.push({ key: f.id, kind: 'food', title: f.name, food: f, foods: [f], ...sumOf([preview(f).n]) });
  }
  return out.slice(0, max);
}

// Everything from the day before, for a day with nothing logged yet.
export function yesterdayAll(date) {
  const y = entriesFor(addDays(date, -1));
  return y.length && !entriesFor(date).length ? { list: y, meals: MEALS.filter(m => y.some(e => e.meal === m.id)), ...sumOf(y.map(e => e.n)) } : null;
}
