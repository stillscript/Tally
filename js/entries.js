// Rules for logged entries. What you logged is a record: correcting a food later never changes past days.
import { S, entriesFor } from './store.js';
import { mealForTime, todayKey } from './util.js';

// A food rebuilt from an entry, for when its record has been deleted. Keeps the serving it was logged in.
export function foodFromEntry(e) {
  const k = e.grams > 0 ? 100 / e.grams : 0;
  const per100 = {};
  for (const key in e.n) per100[key] = e.n[key] * k;
  const serving = /^s\d/.test(e.unit || '') && e.qty > 0 && e.grams > 0;
  return {
    id: e.foodId, name: e.name, brand: e.brand, source: 'custom', base: e.unit === 'ml' || e.unit === 'floz' ? 'ml' : 'g', per100,
    servings: serving ? [{ label: e.unitLabel || '1 serving', g: e.grams / e.qty }] : [], rebuilt: true,
  };
}

// An entry's own numbers at a new amount: it keeps the calories it was logged with, scaled by weight.
export function rescaled(entry, grams) {
  if (!(entry.grams > 0)) return { ...entry.n };
  const k = grams / entry.grams;
  if (Math.abs(k - 1) < 1e-6) return { ...entry.n };
  const n = {};
  for (const key in entry.n) n[key] = (entry.n[key] || 0) * k;
  return n;
}

// Is this the most recent time this food was logged? Only then does editing it change your usual amount.
export const isLatestOf = entry => !S.entries.some(e => e.foodId === entry.foodId && e.id !== entry.id
  && (e.date > entry.date || (e.date === entry.date && e.createdAt > entry.createdAt)));

// The meal you're most likely logging: by the clock today, the first empty meal on a past day.
export function mealFor(date) {
  if (!date || date === todayKey()) return mealForTime();
  const have = new Set(entriesFor(date).map(e => e.meal));
  return ['breakfast', 'lunch', 'dinner'].find(m => !have.has(m)) || 'snacks';
}

// An amount without the grams in brackets, for tight rows: "1.5 × 4 oz (113 g)" → "1.5 × 4 oz".
export const shortAmount = t => {
  const s = String(t || '').replace(/\s*\((?:about )?[\d.,]+\s*(?:g|ml)\)$/i, '').trim();
  return s || String(t || '');
};
