// A cooked meal copied from By Heart: one line of text with the numbers for a single portion.
import { assessQuality } from './sources.js';
import { round } from './util.js';

const CORE = ['kcal', 'p', 'c', 'f'];
const MORE = ['fiber', 'sugar', 'addedSugar', 'satFat', 'sodium'];
const MAX = { kcal: 5000, sodium: 20000 }; // everything else is grams

// Returns the food to save, or null when the text isn't a cooked meal or a number can't be right.
// An unknown nutrient arrives as null and stays null.
export function cookedFood(text) {
  let m;
  try { m = JSON.parse(String(text).trim()); } catch { return null; }
  if (!m || typeof m !== 'object' || m.app !== 'mise' || m.v !== 1) return null;
  if (typeof m.id !== 'string' || !/^[a-z0-9-]{1,80}$/.test(m.id)) return null;
  const name = typeof m.name === 'string' ? m.name.trim().slice(0, 100) : '';
  const g = m.portionG, per = m.per;
  if (!name || !Number.isFinite(g) || g < 10 || g > 5000 || !per || typeof per !== 'object') return null;
  const ok = (k, v) => Number.isFinite(v) && v >= 0 && v <= (MAX[k] || 1000);
  if (!CORE.every(k => ok(k, per[k])) || !MORE.every(k => per[k] == null || ok(k, per[k]))) return null;
  const per100 = Object.fromEntries([...CORE, ...MORE].map(k => [k, per[k] == null ? null : (per[k] * 100) / g]));
  return {
    id: 'cooked:' + m.id, // cooking it again updates this food; days already logged keep their numbers
    name, brand: '', source: 'custom', base: 'g', per100,
    servings: [{ label: `1 portion (${m.estimate ? 'about ' : ''}${round(g, 0)} g)`, g }],
    verified: true, quality: assessQuality(per100), conflict: null, last: { qty: 1, unit: 's0' },
  };
}
