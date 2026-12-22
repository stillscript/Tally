// One-tap logging, shared by the Log sheet, Today and Counter mode: a food's usual amount, and which foods to offer first.
import { S, addEntry, deleteEntry, upsertFood, toast } from '../store.js';
import { nutrientsFor, findUnit, defaultAmount, amountText } from '../sources.js';
import { orderAlias } from '../orders.js';
import { fmtInt, mealLabel, addDays, todayKey } from '../util.js';

export function preview(food) {
  const a = defaultAmount(food);
  const u = findUnit(food, a.unit);
  return { n: nutrientsFor(food.per100, a.qty * u.g), text: amountText(a.qty, u), a, u };
}

// The entry a food makes at its usual amount.
export function entryOf(food, { date, meal }) {
  const p = preview(food);
  return {
    date, meal, foodId: food.id, name: food.name, brand: food.brand || '',
    qty: p.a.qty, unit: p.u.key, unitLabel: p.u.label, amount: p.text, grams: p.a.qty * p.u.g, n: p.n,
  };
}

// Recent foods, ranked for the meal you're adding to: what you usually have at this meal comes first.
// The same restaurant order looked up twice counts as one.
export function rankForMeal(list, meal) {
  const since = addDays(todayKey(), -30);
  const atMeal = new Map();
  const anyMeal = new Map();
  const alias = orderAlias(), idOf = id => alias.get(id) || id;
  for (const e of S.entries) {
    if (!e.foodId || e.date < since) continue;
    const id = idOf(e.foodId);
    anyMeal.set(id, (anyMeal.get(id) || 0) + 1);
    if (e.meal === meal) atMeal.set(id, (atMeal.get(id) || 0) + 1);
  }
  const score = (f, i) => 3 * (atMeal.get(f.id) || 0) + 0.3 * (anyMeal.get(f.id) || 0) + (list.length - i) * 0.05;
  return list.filter(f => idOf(f.id) === f.id).map((f, i) => ({ f, s: score(f, i) })).sort((a, b) => b.s - a.s).map(x => x.f);
}

// One tap: log a food with its usual amount, with Undo.
export async function quickLog(food, { date, meal, quiet = false }) {
  const p = preview(food);
  await upsertFood({ ...food, last: p.a });
  const made = await addEntry(entryOf(food, { date, meal }));
  if (!quiet) toast(`Added to ${mealLabel(meal)} · ${fmtInt(p.n.kcal)} kcal`, { label: 'Undo', fn: () => deleteEntry(made.id) });
  return made;
}
