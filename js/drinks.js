// Zero-sugar drinks (diet and "zero" sodas, sugar-free energy and sports drinks) and caffeine.
// They add no calories, so they're counted separately against a daily limit you choose
// (Settings → Preferences; 2 a day unless you change it), measured in 12 fl oz cans.
import { S, entriesFor, upsertFood } from './store.js';
import { todayKey, fmtInt, hash } from './util.js';

export const CAN_ML = 355;
export const CAFFEINE_LIMIT = 400; // mg a day, FDA guidance for most healthy adults

const DRINK = /\b(cola|coke|pepsi|soda|soft drink|pop|dr\.? ?pepper|sprite|7 ?up|mountain dew|mtn dew|fanta|ginger ale|root beer|cream soda|lemon[- ]lime|tonic|energy drink|monster|red bull|rockstar|bang|reign|ghost energy|squirt|fresca|mug|a&w|canada dry|schweppes|crush|sunkist|barq'?s|big red|cheerwine|vitaminwater|gatorade|powerade|bodyarmor|lemonade|iced tea|ice tea)\b/;
const NO_SUGAR = /\b(diet|zero|sugar[- ]?free|no sugar|zero sugar|light|lite|max|ultra)\b/;
const OFF_CATEGORY = /(diet|light|zero|sugar-free|no-sugar|artificially-sweetened|with-sweeteners).*(soda|soft-drink|cola|beverage|drink)/;

const text = f => `${f.name || ''} ${f.brand || ''}`.toLowerCase();

// Under ~6 kcal per 100 ml, named or categorized as a diet / zero-sugar drink.
export function isZeroDrink(food) {
  if (!food || food.aiItems || food.portionOnly) return false;
  const kcal = food.per100?.kcal;
  if (kcal == null || kcal > 6) return false;
  const t = text(food);
  const cats = (food.categories || []).join(' ').toLowerCase();
  return (NO_SUGAR.test(t) && (DRINK.test(t) || /beverage|drink|soda/.test(cats))) || OFF_CATEGORY.test(cats);
}
const zeroDrinkName = name => {
  const t = String(name || '').toLowerCase();
  return NO_SUGAR.test(t) && DRINK.test(t);
};

// ---------- counting ----------
// How many 12 oz cans' worth an entry adds. AI-logged meals count any zero-sugar soda listed in them.
export function cansIn(e) {
  const f = S.foods.get(e.foodId);
  if (f && !f.aiItems) return isZeroDrink(f) ? (e.grams > 0 ? e.grams / CAN_ML : 1) : 0;
  const items = (e.aiItems || f?.aiItems || []).filter(i => !i.off && zeroDrinkName(i.name));
  return items.reduce((s, i) => s + (i.grams > 0 ? i.grams / CAN_ML : 1), 0) * (e.eaten || 1);
}

export function zeroDrinksOn(date, excludeId) {
  return entriesFor(date).reduce((s, e) => (e.id === excludeId ? s : s + cansIn(e)), 0);
}

export const zeroDrinkLimit = () => (S.settings.zeroDrinkLimit ?? 2);
export const fmtCans = c => String(Math.round(c * 10) / 10);

// ---------- caffeine ----------
// Labels in the US don't list caffeine. For the big sodas, use the brands' published amounts (mg per 12 fl oz).
const KNOWN_CAFFEINE = [
  [/caffeine[- ]free/, 0],
  [/\b(sprite|7 ?up|fanta|ginger ale|fresca|squirt|sunkist|crush)\b/, 0],
  [/coke zero|coca[- ]cola zero/, 34],
  [/diet coke|coca[- ]cola (diet|light)/, 46],
  [/coca[- ]cola|\bcoke\b/, 34],
  [/diet pepsi/, 35],
  [/\bpepsi\b/, null], // Pepsi Zero Sugar's amount isn't published consistently; regular Pepsi is below
  [/dr\.? ?pepper/, 41],
  [/(diet )?(mountain|mtn) dew(?! zero)/, 54],
];
function knownCaffeinePer100(food) {
  const t = text(food);
  if (!DRINK.test(t)) return null;
  if (/\bpepsi\b/.test(t) && !/zero|max|diet/.test(t)) return (38 / CAN_ML) * 100;
  for (const [re, mg] of KNOWN_CAFFEINE) if (re.test(t)) return mg == null ? null : (mg / CAN_ML) * 100;
  return null;
}

// A copy with caffeine filled in from the brand's published amount, when the data didn't include it.
export function withCaffeine(food) {
  if (!food?.per100 || food.per100.caffeine != null) return food;
  const c = knownCaffeinePer100(food);
  return c == null ? food : { ...food, per100: { ...food.per100, caffeine: c } };
}

// Foods saved before caffeine was tracked pick it up once.
export async function backfillCaffeine() {
  for (const f of [...S.foods.values()]) {
    const next = withCaffeine(f);
    if (next !== f) await upsertFood(next);
  }
}

// A day's caffeine, including entries logged before the drink's caffeine was known.
export function caffeineOn(date) {
  let mg = 0;
  for (const e of entriesFor(date)) {
    if (e.n.caffeine > 0) { mg += e.n.caffeine; continue; }
    const f = S.foods.get(e.foodId);
    const per = f && !f.aiItems ? withCaffeine(f).per100.caffeine : null;
    if (per != null && e.grams > 0) mg += (per * e.grams) / 100;
  }
  return mg;
}

// ---------- the note shown while logging one ----------
const REASONS = [
  'Plain sparkling water gives you the same fizz with no sweetener.',
  'Sipping acidic drinks over hours is the hardest pattern on your teeth.',
  'Zero calories isn’t a free pass: sweet drinks can keep cravings going.',
];

export function drinkNote({ food, grams, date, excludeId }) {
  if (!isZeroDrink(food)) return null;
  const limit = zeroDrinkLimit();
  const caf = food.per100.caffeine != null ? (food.per100.caffeine * grams) / 100 : null;
  const late = date === todayKey() && new Date().getHours() >= 15 && caf > 0;
  const lateText = 'It’s late in the day: caffeine now can still be working at bedtime and cut into your sleep.';
  if (!limit) return late ? { tone: 'info', text: `${fmtInt(caf)} mg caffeine. ${lateText}` } : null;
  const after = zeroDrinksOn(date, excludeId) + grams / CAN_ML;
  const caffeine = caf > 0 ? ` (${fmtInt(caf)} mg caffeine)` : caf === 0 ? ' (no caffeine)' : '';
  const count = `Zero-sugar drinks today: ${fmtCans(after)} of ${limit}`;
  if (after > limit + 0.05) {
    const reason = late ? lateText : REASONS[hash(date + Math.round(after * 10)) % REASONS.length];
    return { tone: 'warn', text: `${count}. That’s over your limit. ${reason}` };
  }
  if (after > limit - 0.05) return { tone: 'info', text: `${count}${caffeine}. That’s your last one for today; water or sparkling water from here.` };
  return { tone: 'info', text: `${count}${caffeine}.${late ? ' ' + lateText : ''}` };
}
