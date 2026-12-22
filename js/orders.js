// Restaurant orders you've logged before, and the places they came from. Read from your own log: no lookup, no cost.
import { S } from './store.js';
import { addDays, todayKey } from './util.js';

export const isOrder = f => f?.source === 'ai-restaurant';
export const placeKey = t => String(t || '').toLowerCase().normalize('NFD').replace(/[^\p{L}\p{N}]+/gu, '');
const orderKcal = f => (f.per100?.kcal || 0) * (f.servings?.[0]?.g || 100) / 100;

// Every lookup makes a new food, so the same order can be there several times. Same place, same name and calories
// within 5% count as one, and the newest stands for all. Hidden foods are left out.
function groups() {
  const byName = new Map();
  const order = new Map(); // food id → its group
  for (const e of [...S.entries].sort((a, b) => b.createdAt - a.createdAt)) {
    let g = order.get(e.foodId);
    if (!g) {
      const f = S.foods.get(e.foodId);
      if (!isOrder(f) || S.meta.hiddenFoods?.[f.id]) continue;
      const key = placeKey(f.brand) + '|' + placeKey(f.name), kcal = orderKcal(f);
      const same = byName.get(key) || [];
      g = same.find(x => Math.abs(x.kcal - kcal) <= 0.05 * Math.max(x.kcal, kcal));
      if (!g) { g = { food: f, kcal, entries: [] }; same.push(g); byName.set(key, same); }
      order.set(f.id, g);
    }
    g.entries.push(e);
  }
  return { list: [...byName.values()].flat(), order };
}

// Food id → the id that stands for that order. Foods that aren't orders aren't in it.
export function orderAlias() {
  return new Map([...groups().order].map(([id, g]) => [id, g.food.id]));
}

const last = g => g.entries.reduce((d, e) => (e.date > d ? e.date : d), '');

// Past orders, the ones you have at this meal first, then the most recent: [{ food, count, last }].
export function pastOrders(meal) {
  const since = addDays(todayKey(), -60);
  return groups().list
    .map(g => ({ food: g.food, count: g.entries.length, last: last(g), here: g.entries.filter(e => e.meal === meal && e.date >= since).length }))
    .sort((a, b) => b.here - a.here || b.last.localeCompare(a.last));
}

// Places you've ordered from, most recent first: [{ key, name, orders, last }].
export function pastPlaces(meal) {
  const places = new Map();
  for (const o of pastOrders(meal)) {
    const key = placeKey(o.food.brand);
    if (!key) continue;
    if (!places.has(key)) places.set(key, { key, name: o.food.brand, orders: [], last: '' });
    const p = places.get(key);
    p.orders.push(o);
    if (o.last > p.last) { p.last = o.last; p.name = o.food.brand; }
  }
  return [...places.values()].sort((a, b) => b.last.localeCompare(a.last));
}
