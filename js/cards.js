// Insight cards: lots of small, honest observations about your own log, picked so they stay varied.
//
//  • Generators below each look at one thing (protein, calories, weight, logging, foods, drinks, plan…)
//    and return a contract-shaped card with a `score` (how interesting it is right now) — or nothing,
//    when there isn't enough data. Every generator declares its minimum sample (`min`).
//  • pickCards(slot) ranks them with diversity: never the same kind or topic twice in a row, kinds you
//    saw recently rank lower, every card has a cooldown, and the day's pick is remembered so the
//    set doesn't shuffle while you scroll or reopen the app (S.meta.cards).
//  • Wording rotates by date: most cards have two or three phrasings.
//  • pickNudge(date) is the only "notification" in Tally: at most one gentle, dismissible banner on Today.
import { S, entriesFor, sumN, saveMeta } from './store.js';
import * as goals from './goals.js';
import * as week from './week.js';
import * as timing from './timing.js';
import { cansIn, zeroDrinkLimit, fmtCans, CAFFEINE_LIMIT } from './drinks.js';
import { backupOverdue, backupAge } from './ui/backup.js';
import {
  todayKey, dateKey, addDays, daysBetween, parseKey, fmtInt, fmtG, fmtW, wUnit, toDisplayWeight, mean, hash, pct, clamp,
  MEALS, mealLabel,
} from './util.js';

export const SLOTS = { progress: 4, checkin: 3, today: 1 };
const MIN_SCORE = { progress: 0.12, checkin: 0.12, today: 0.62 };
const DOW = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
const DOW3 = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const DOW1 = ['S', 'M', 'T', 'W', 'T', 'F', 'S'];
const PROTEIN_HIT = () => week.PROTEIN_HIT ?? 0.9;
const CAL_BAND = () => week.CAL_BAND ?? 0.1;
const plural = (n, w, ws = w + 's') => `${n} ${n === 1 ? w : ws}`;
const sum = a => a.reduce((s, x) => s + x, 0);

// ---------------------------------------------------------------- context
// Everything the generators need about the log, computed once per date.
export function buildCtx(date = todayKey()) {
  const p = S.profile || {};
  const t = p.targets || { kcal: 2000, protein: 150, carbs: 200, fat: 65 };
  const firstEntry = S.entries.reduce((m, e) => (!m || e.date < m ? e.date : m), null);
  const start = p.startDate || firstEntry || date;
  const units = S.settings?.units || 'imperial';
  const memo = new Map();
  const info = d => {
    let x = memo.get(d);
    if (x) return x;
    const list = entriesFor(d);
    const tot = sumN(list);
    const st = S.meta.dayStatus?.[d];
    let state;
    // The Coach agent's day status when available (explicit marks, else inferred), else our own inference.
    const coach = goals.dayStatus && !(d < start || d > date) ? goals.dayStatus(d, t.kcal) : null;
    if (d < start || d > date) state = 'before';
    else if (coach) state = { complete: list.length ? 'logged' : 'fasted', fasted: 'fasted', partial: 'partial', unlogged: 'empty' }[coach] || 'empty';
    else if (st === 'fasted') state = 'fasted';
    else if (st === 'complete') state = list.length ? 'logged' : 'fasted';
    else if (st === 'partial') state = list.length ? 'partial' : 'empty';
    else state = tot.kcal >= Math.max(800, 0.4 * t.kcal) ? 'logged' : list.length ? 'partial' : 'empty';
    x = { d, list, tot, state, dow: parseKey(d).getDay(), logged: state === 'logged', counted: state === 'logged' || state === 'fasted' };
    memo.set(d, x);
    return x;
  };
  const end = addDays(date, -1); // last complete day
  const win = (n, to = end) => { const out = []; for (let i = n - 1; i >= 0; i--) out.push(info(addDays(to, -i))); return out; };
  return {
    date, end, start, t, p, units, info, win,
    w7: win(7), prev7: win(7, addDays(end, -7)), w14: win(14), w28: win(28),
    wkg: kg => fmtW(kg, units), wu: wUnit(units),
    wdiff: kg => `${(Math.round(toDisplayWeight(Math.abs(kg), units) * 10) / 10).toFixed(1)}`,
    hasProfile: !!S.profile,
  };
}
const L = arr => arr.filter(x => x.logged);
const C = arr => arr.filter(x => x.counted);
const pickV = (ctx, id, arr) => { const v = arr[hash(id + ':' + ctx.date) % arr.length]; return typeof v === 'function' ? v() : v; };
const daysLabel = n => plural(n, 'day');
const proteinHit = (ctx, x) => x.logged && x.tot.p >= ctx.t.protein * PROTEIN_HIT();
const calOn = (ctx, x) => x.logged && Math.abs(x.tot.kcal / ctx.t.kcal - 1) <= CAL_BAND();
// dot state for a day: true = hit, false = logged but missed, null = not logged / before start
const dot = (x, hit) => ({ label: DOW1[x.dow], d: x.d, on: x.state === 'before' ? null : x.logged ? !!hit : x.state === 'fasted' ? 'rest' : null });

// minutes after midnight an entry was eaten (contract `at`, else when it was logged that day)
export function entryMinutes(e) {
  if (e.at != null) return e.at;
  if (!e.createdAt) return null;
  const c = new Date(e.createdAt);
  return dateKey(c) === e.date ? c.getHours() * 60 + c.getMinutes() : null;
}

function streakEnding(ctx, to, test, max = 400) {
  let n = 0;
  for (let i = 0; i < max; i++) {
    const x = ctx.info(addDays(to, -i));
    if (x.state === 'before' || !test(x)) break;
    n++;
  }
  return n;
}
function foodTotals(days) {
  const m = new Map();
  for (const x of days) for (const e of x.list) {
    const k = e.foodId || 'n:' + e.name;
    const r = m.get(k) || { id: e.foodId, name: e.name, kcal: 0, p: 0, c: 0, days: new Set(), meals: {} };
    r.kcal += e.n.kcal || 0; r.p += e.n.p || 0; r.c++;
    r.days.add(x.d); r.meals[e.meal] = (r.meals[e.meal] || 0) + 1;
    m.set(k, r);
  }
  return [...m.values()];
}
const foodRef = r => ({ id: r.id, name: r.name });

// ---------------------------------------------------------------- generators
// { id, kind, topic, min, cool?, today?, week?, run(ctx) → { n, score, ...card } | null }
// `n` is the honest sample the card is based on; it must reach `min` or the card is dropped.
const G = [];
const gen = g => G.push(g);

// ---- protein ----
gen({ id: 'protein-days-week', kind: 'dots', topic: 'protein', min: 4, week: true, run(ctx) {
  const lg = L(ctx.w7);
  const hits = lg.filter(x => proteinHit(ctx, x)).length;
  return {
    n: lg.length, tone: hits >= 5 ? 'good' : 'info', icon: 'egg',
    title: pickV(ctx, this.id, ['Protein days this week', 'Protein, day by day', 'Days you hit protein']),
    value: `${hits}/${lg.length}`,
    sub: hits === lg.length ? `Every logged day reached ${fmtInt(ctx.t.protein)} g. That’s how muscle stays put in a cut.`
      : hits >= lg.length / 2 ? `${plural(hits, 'day')} at your ${fmtInt(ctx.t.protein)} g target. One more would make it a strong week.`
      : `${plural(hits, 'day')} reached ${fmtInt(ctx.t.protein)} g. A protein-first breakfast is the easiest lift.`,
    data: { dots: ctx.w7.map(x => dot(x, proteinHit(ctx, x))) },
    basis: `last ${daysLabel(7)}`,
    score: 0.45 + (hits === lg.length ? 0.25 : 0) + (hits <= 2 ? 0.15 : 0),
  };
} });

gen({ id: 'protein-best-day', kind: 'record', topic: 'protein', min: 10, cool: 10, today: true, run(ctx) {
  const lg = L(ctx.w28);
  if (!lg.length) return null;
  const best = lg.reduce((a, b) => (b.tot.p > a.tot.p ? b : a));
  const recent = daysBetween(best.d, ctx.end) <= 2;
  return {
    n: lg.length, tone: 'good', icon: 'star',
    title: recent ? 'New protein high' : 'Best protein day',
    value: fmtInt(best.tot.p), unit: 'g',
    sub: pickV(ctx, this.id, [
      `${DOW[best.dow]} topped the last 4 weeks for protein.`,
      `Your best protein day in 28: ${DOW[best.dow]}, ${fmtInt(best.tot.kcal)} kcal all in.`,
    ]),
    basis: `${daysLabel(lg.length)} logged`,
    score: recent ? 0.8 : 0.3,
  };
} });

gen({ id: 'protein-per-meal', kind: 'stat', topic: 'protein', min: 5, run(ctx) {
  const lg = L(ctx.w14);
  const meals = [];
  for (const x of lg) for (const m of MEALS) {
    const es = x.list.filter(e => e.meal === m.id && m.id !== 'snacks');
    if (es.length) meals.push(sum(es.map(e => e.n.p || 0)));
  }
  if (meals.length < 8) return null;
  const avg = mean(meals);
  const good = avg >= 30;
  return {
    n: lg.length, tone: good ? 'good' : 'info', icon: 'barbell',
    title: pickV(ctx, this.id, ['Protein per meal', 'Average protein a meal']),
    value: fmtInt(avg), unit: 'g',
    sub: good ? 'Around 30 g or more a meal is the sweet spot for keeping muscle.'
      : `About 30 g a meal is the sweet spot. ${fmtInt(30 - avg)} g more per meal would get you there.`,
    basis: `${plural(meals.length, 'meal')}, ${daysLabel(lg.length)}`,
    score: good ? 0.35 : 0.5,
  };
} });

gen({ id: 'protein-streak', kind: 'record', topic: 'protein', min: 4, cool: 5, today: true, run(ctx) {
  const n = streakEnding(ctx, ctx.end, x => proteinHit(ctx, x));
  if (n < 4) return null;
  return {
    n, tone: 'good', icon: 'flame',
    title: pickV(ctx, this.id, ['Protein streak', 'On a protein roll']),
    value: String(n), unit: 'days',
    sub: `${plural(n, 'day')} in a row at ${fmtInt(ctx.t.protein)} g or close to it.`,
    basis: 'in a row',
    score: clamp(0.5 + n / 30, 0.5, 0.9),
  };
} });

gen({ id: 'protein-by-meal', kind: 'bars', topic: 'protein', min: 7, run(ctx) {
  const lg = L(ctx.w14);
  const bars = MEALS.map(m => ({ label: m.label, name: m.label, v: mean(lg.map(x => sum(x.list.filter(e => e.meal === m.id).map(e => e.n.p || 0)))) }));
  const lo = bars.slice(0, 3).reduce((a, b) => (b.v < a.v ? b : a));
  const hi = bars.reduce((a, b) => (b.v > a.v ? b : a));
  hi.hi = true;
  if (hi.v - lo.v < 12) return null;
  return {
    n: lg.length, tone: 'info', icon: 'pie',
    title: 'Where your protein comes from',
    sub: pickV(ctx, this.id, [
      `${hi.name === 'Snacks' ? 'Snacks carry' : hi.name + ' carries'} the most (${fmtInt(hi.v)} g). ${lo.name} is the light one at ${fmtInt(lo.v)} g.`,
      `${lo.name} averages ${fmtInt(lo.v)} g of protein. Moving 15 g there evens out the day.`,
    ]),
    data: { bars: bars.map(({ name, ...b }) => ({ ...b, text: fmtInt(b.v) })), unit: 'g' },
    basis: `${daysLabel(lg.length)} average`,
    score: 0.4 + clamp((hi.v - lo.v) / 100, 0, 0.25),
  };
} });

gen({ id: 'protein-share', kind: 'ring', topic: 'protein', min: 5, run(ctx) {
  const lg = L(ctx.w7);
  const kcal = sum(lg.map(x => x.tot.kcal)), p = sum(lg.map(x => x.tot.p));
  if (!kcal) return null;
  const share = (p * 4) / kcal;
  const aim = clamp((ctx.t.protein * 4) / ctx.t.kcal, 0.15, 0.5);
  return {
    n: lg.length, tone: share >= aim * 0.9 ? 'good' : 'info', icon: 'pie',
    title: pickV(ctx, this.id, ['Calories from protein', 'Protein’s share of your plate']),
    value: pct(share),
    sub: `Your targets work out to about ${pct(aim)}. ${share >= aim * 0.9 ? 'Right where it should be.' : 'Leaner protein picks close the gap without extra calories.'}`,
    data: { frac: clamp(share / aim, 0, 1), mark: 1 },
    basis: `last ${daysLabel(lg.length)}`,
    score: share >= aim * 0.9 ? 0.3 : 0.45,
  };
} });

gen({ id: 'protein-week-vs-last', kind: 'compare', topic: 'protein', min: 4, week: true, run(ctx) {
  const a = L(ctx.w7), b = L(ctx.prev7);
  if (b.length < 4) return null;
  const va = mean(a.map(x => x.tot.p)), vb = mean(b.map(x => x.tot.p));
  const diff = va - vb;
  if (Math.abs(diff) < 6) return null;
  return {
    n: Math.min(a.length, b.length), tone: diff > 0 ? 'good' : 'info', icon: diff > 0 ? 'trendUp' : 'trendDown',
    title: 'Protein vs last week',
    sub: diff > 0 ? `Up ${fmtInt(diff)} g a day on average. Nice climb.` : `Down ${fmtInt(-diff)} g a day. Last week’s go-tos might be worth bringing back.`,
    data: { a: { label: 'Last week', v: vb, text: fmtInt(vb) + ' g' }, b: { label: 'This week', v: va, text: fmtInt(va) + ' g' }, target: ctx.t.protein },
    basis: `${a.length} + ${daysLabel(b.length)}`,
    score: 0.35 + clamp(Math.abs(diff) / 60, 0, 0.35),
  };
} });

// ---- calories ----
gen({ id: 'kcal-week-vs-last', kind: 'compare', topic: 'calories', min: 4, week: true, run(ctx) {
  const a = L(ctx.w7), b = L(ctx.prev7);
  if (b.length < 4) return null;
  const va = mean(a.map(x => x.tot.kcal)), vb = mean(b.map(x => x.tot.kcal));
  const diff = va - vb;
  if (Math.abs(diff) < 60) return null;
  const towards = Math.abs(va - ctx.t.kcal) < Math.abs(vb - ctx.t.kcal);
  return {
    n: Math.min(a.length, b.length), tone: towards ? 'good' : 'info', icon: 'flame',
    title: pickV(ctx, this.id, ['Calories vs last week', 'This week, next to last']),
    sub: `${fmtInt(Math.abs(diff))} kcal a day ${diff > 0 ? 'more' : 'less'} than last week${towards ? ', closer to your target.' : '.'}`,
    data: { a: { label: 'Last week', v: vb, text: fmtInt(vb) }, b: { label: 'This week', v: va, text: fmtInt(va) }, target: ctx.t.kcal, unit: 'kcal' },
    basis: `${a.length} + ${daysLabel(b.length)}`,
    score: 0.35 + clamp(Math.abs(diff) / 600, 0, 0.35),
  };
} });

gen({ id: 'kcal-weekday-high', kind: 'bars', topic: 'calories', min: 14, cool: 7, run(ctx) {
  const lg = L(ctx.win(42));
  const by = DOW3.map((l, i) => lg.filter(x => x.dow === i).map(x => x.tot.kcal));
  if (by.some(a => a.length < 1) || lg.length < 14) return null;
  const order = [1, 2, 3, 4, 5, 6, 0];
  const bars = order.map(i => ({ label: DOW1[i], v: mean(by[i]), i }));
  const hi = bars.reduce((a, b) => (b.v > a.v ? b : a));
  const rest = mean(bars.filter(b => b !== hi).map(b => b.v));
  if (hi.v - rest < 120) return null;
  hi.hi = true;
  return {
    n: lg.length, tone: 'info', icon: 'calendar',
    title: pickV(ctx, this.id, [`${DOW[hi.i]}s run highest`, `Your biggest day: ${DOW[hi.i]}`]),
    sub: `About ${fmtInt(hi.v - rest)} kcal above your other days. Pattern, not proof.`,
    data: { bars: bars.map(b => ({ label: b.label, v: b.v, hi: !!b.hi, text: fmtInt(b.v) })), line: ctx.t.kcal, unit: 'kcal' },
    basis: `${daysLabel(lg.length)}, 6 weeks`,
    score: 0.4 + clamp((hi.v - rest) / 1000, 0, 0.35),
  };
} });

gen({ id: 'kcal-weekend-gap', kind: 'compare', topic: 'calories', min: 8, cool: 6, run(ctx) {
  const lg = L(ctx.w28);
  const we = lg.filter(x => x.dow === 0 || x.dow === 6), wd = lg.filter(x => x.dow > 0 && x.dow < 6);
  if (we.length < 2 || wd.length < 5) return null;
  const a = mean(wd.map(x => x.tot.kcal)), b = mean(we.map(x => x.tot.kcal));
  const gap = b - a;
  if (Math.abs(gap) < 150) return null;
  return {
    n: lg.length, tone: gap >= 300 ? 'warn' : 'info', icon: 'calendar',
    title: gap > 0 ? 'Weekends vs weekdays' : 'Weekends run lighter',
    sub: gap > 0 ? pickV(ctx, this.id, [
      `Weekends average ${fmtInt(gap)} kcal more. Over a month that’s about ${fmtInt(gap * 8)} kcal.`,
      `Saturdays and Sundays come in ${fmtInt(gap)} kcal higher. Planning one weekend meal ahead usually covers it.`,
    ]) : `Weekends come in ${fmtInt(-gap)} kcal under weekdays.`,
    data: { a: { label: 'Weekdays', v: a, text: fmtInt(a) }, b: { label: 'Weekends', v: b, text: fmtInt(b) }, target: ctx.t.kcal, unit: 'kcal' },
    basis: `${daysLabel(lg.length)}, 4 weeks`,
    score: 0.35 + clamp(Math.abs(gap) / 900, 0, 0.4),
  };
} });

gen({ id: 'kcal-on-target', kind: 'dots', topic: 'calories', min: 7, run(ctx) {
  const days = ctx.w14, lg = L(days);
  const on = lg.filter(x => calOn(ctx, x)).length;
  return {
    n: lg.length, tone: on / lg.length >= 0.6 ? 'good' : 'info', icon: 'target',
    title: pickV(ctx, this.id, ['Days on target', 'Calories within range']),
    value: `${on}/${lg.length}`,
    sub: `${plural(on, 'day')} within ${pct(CAL_BAND())} of ${fmtInt(ctx.t.kcal)} kcal over two weeks.`,
    data: { dots: days.map(x => dot(x, calOn(ctx, x))), cols: 7 },
    basis: `last ${daysLabel(14)}`,
    score: 0.3 + (on / lg.length >= 0.7 ? 0.2 : 0),
  };
} });

gen({ id: 'kcal-range', kind: 'range', topic: 'calories', min: 7, run(ctx) {
  const lg = L(ctx.w14);
  const v = lg.map(x => x.tot.kcal);
  const lo = Math.min(...v), hi = Math.max(...v);
  const spread = hi - lo;
  return {
    n: lg.length, tone: spread < 600 ? 'good' : 'info', icon: 'sliders',
    title: pickV(ctx, this.id, ['Your calorie range', 'Lowest to highest day']),
    value: `${fmtInt(lo)}–${fmtInt(hi)}`, unit: 'kcal',
    sub: spread < 600 ? 'A tight range. Steady days make your check-ins sharper.'
      : `A ${fmtInt(spread)} kcal spread. Steadier days make the weekly check-in more accurate.`,
    data: { min: lo, max: hi, mark: ctx.t.kcal, lo: Math.min(lo, ctx.t.kcal) * 0.85, hi: Math.max(hi, ctx.t.kcal) * 1.08, pts: v, unit: 'kcal' },
    basis: `${daysLabel(lg.length)}`,
    score: 0.25 + clamp(spread / 4000, 0, 0.25),
  };
} });

gen({ id: 'kcal-avg-target', kind: 'ring', topic: 'calories', min: 4, week: true, run(ctx) {
  const lg = L(ctx.w7);
  const avg = mean(lg.map(x => x.tot.kcal));
  const f = avg / ctx.t.kcal;
  return {
    n: lg.length, tone: Math.abs(f - 1) <= 0.08 ? 'good' : f > 1.1 ? 'warn' : 'info', icon: 'gauge',
    title: 'Average vs target',
    value: pct(f),
    sub: `${fmtInt(avg)} kcal a day against ${fmtInt(ctx.t.kcal)}. ${Math.abs(f - 1) <= 0.08 ? 'Right on plan.' : f > 1 ? `${fmtInt(avg - ctx.t.kcal)} over on average.` : `${fmtInt(ctx.t.kcal - avg)} under on average; very low days can cost energy and muscle.`}`,
    data: { frac: clamp(f, 0, 1.25), over: f > 1.05 },
    basis: `last ${daysLabel(lg.length)}`,
    score: 0.3 + clamp(Math.abs(f - 1), 0, 0.3),
  };
} });

gen({ id: 'kcal-dinner-spread', kind: 'compare', topic: 'calories', min: 7, cool: 6, run(ctx) {
  const lg = L(ctx.w14);
  const dins = lg.map(x => ({ x, k: sum(x.list.filter(e => e.meal === 'dinner').map(e => e.n.kcal || 0)) })).filter(o => o.k > 100);
  if (dins.length < 6) return null;
  const lo = dins.reduce((a, b) => (b.k < a.k ? b : a)), hi = dins.reduce((a, b) => (b.k > a.k ? b : a));
  if (hi.k - lo.k < 400) return null;
  return {
    n: dins.length, tone: 'info', icon: 'moon',
    title: pickV(ctx, this.id, ['Lightest vs heaviest dinner', 'Dinner swings']),
    sub: `${DOW[hi.x.dow]}’s dinner was ${fmtInt(hi.k - lo.k)} kcal more than ${DOW[lo.x.dow]}’s.`,
    data: { a: { label: `Lightest · ${DOW3[lo.x.dow]}`, v: lo.k, text: fmtInt(lo.k) }, b: { label: `Heaviest · ${DOW3[hi.x.dow]}`, v: hi.k, text: fmtInt(hi.k) }, unit: 'kcal' },
    basis: `${plural(dins.length, 'dinner')}`,
    score: 0.3 + clamp((hi.k - lo.k) / 3000, 0, 0.25),
  };
} });

gen({ id: 'kcal-snack-share', kind: 'stat', topic: 'calories', min: 5, week: true, run(ctx) {
  const lg = L(ctx.w7);
  const all = sum(lg.map(x => x.tot.kcal));
  const sn = sum(lg.map(x => sum(x.list.filter(e => e.meal === 'snacks').map(e => e.n.kcal || 0))));
  if (!all) return null;
  const f = sn / all;
  if (f < 0.15) return null;
  return {
    n: lg.length, tone: f >= 0.3 ? 'warn' : 'info', icon: 'cookie',
    title: pickV(ctx, this.id, ['Snacks’ share', 'Calories from snacks']),
    value: pct(f),
    sub: `About ${fmtInt(sn / lg.length)} kcal a day between meals. ${f >= 0.3 ? 'Bigger meals often mean fewer snacks.' : 'A comfortable share.'}`,
    basis: `last ${daysLabel(lg.length)}`,
    score: 0.25 + clamp((f - 0.15) * 1.5, 0, 0.35),
  };
} });

gen({ id: 'kcal-fat-share', kind: 'stat', topic: 'calories', min: 5, run(ctx) {
  const lg = L(ctx.w7);
  const all = sum(lg.map(x => x.tot.kcal)), fat = sum(lg.map(x => x.tot.f * 9));
  if (!all || fat / all < 0.38) return null;
  return {
    n: lg.length, tone: 'info', icon: 'drop',
    title: 'Calories from fat',
    value: pct(fat / all),
    sub: 'Fat is the most calorie-dense macro. Trimming a little frees room for protein.',
    basis: `last ${daysLabel(lg.length)}`,
    score: 0.3 + clamp(fat / all - 0.38, 0, 0.3),
  };
} });

// ---- weight ----
const realWeighIns = (from, to) => S.weights.filter(w => w.date >= from && w.date <= to);

gen({ id: 'weight-month', kind: 'spark', topic: 'weight', min: 4, run(ctx) {
  const from = addDays(ctx.date, -30);
  const real = realWeighIns(from, ctx.date);
  if (real.length < 4 || daysBetween(real[0].date, real[real.length - 1].date) < 14) return null;
  const series = goals.weightSeries().filter(s => s.date >= from && s.date <= ctx.date);
  const a = series[0].trend, b = series[series.length - 1].trend;
  const diff = b - a;
  const down = diff < 0;
  return {
    n: real.length, tone: down ? 'good' : 'info', icon: down ? 'trendDown' : 'trendUp',
    title: pickV(ctx, this.id, ['Trend this month', 'Your 30-day trend']),
    value: `${down ? '−' : '+'}${ctx.wdiff(diff)}`, unit: ctx.wu,
    sub: Math.abs(diff) < 0.2 ? 'Holding steady. Day-to-day swings are mostly water.'
      : down ? `Trend weight is down ${ctx.wdiff(diff)} ${ctx.wu} in 30 days.` : `Trend is up ${ctx.wdiff(diff)} ${ctx.wu}. Salt, carbs and training all move water; give it a week.`,
    data: { pts: series.map(s => toDisplayWeight(s.trend, ctx.units)), raw: series.filter(s => s.real).map(s => ({ i: series.indexOf(s), v: toDisplayWeight(s.kg, ctx.units) })), last: ctx.wkg(b) },
    basis: `${plural(real.length, 'weigh-in')}`,
    score: 0.45 + clamp(Math.abs(diff) / 4, 0, 0.3),
  };
} });

gen({ id: 'weight-goal-progress', kind: 'ring', topic: 'weight', min: 2, run(ctx) {
  const p = ctx.p;
  if (!p.goalWeightKg || !p.startWeightKg || p.startWeightKg - p.goalWeightKg < 1 || S.weights.length < 2) return null;
  const now = goals.latestTrendKg();
  const f = clamp((p.startWeightKg - now) / (p.startWeightKg - p.goalWeightKg), 0, 1);
  if (f < 0.03) return null;
  const toGo = now - p.goalWeightKg;
  return {
    n: S.weights.length, tone: 'good', icon: 'target',
    title: pickV(ctx, this.id, ['Toward your goal', 'How far you’ve come']),
    value: pct(f),
    sub: toGo <= 0.3 ? 'You’ve reached your goal weight.' : `${ctx.wdiff(p.startWeightKg - now)} ${ctx.wu} down, ${ctx.wdiff(toGo)} ${ctx.wu} to go.`,
    data: { frac: f },
    basis: 'trend weight',
    score: 0.35 + (f >= 0.5 ? 0.15 : 0) + ([0.25, 0.5, 0.75].some(m => Math.abs(f - m) < 0.03) ? 0.3 : 0),
  };
} });

gen({ id: 'weight-pace', kind: 'stat', topic: 'weight', min: 4, run(ctx) {
  const slope = goals.slopeKgPerDay(ctx.date, 21);
  if (slope == null || !ctx.p.pace || ctx.t.maintenance) return null;
  const per = slope * 7;
  const plan = ((goals.paceOf(ctx.p).pct / 100) * goals.latestTrendKg());
  const real = realWeighIns(addDays(ctx.date, -20), ctx.date).length;
  const ratio = plan > 0 ? -per / plan : 0;
  return {
    n: real, tone: ratio >= 0.7 && ratio <= 1.4 ? 'good' : 'info', icon: 'timer',
    title: 'Weekly pace',
    value: `${per < 0 ? '−' : '+'}${ctx.wdiff(per)}`, unit: `${ctx.wu}/wk`,
    sub: ratio >= 0.7 && ratio <= 1.4 ? `Right around your planned ${ctx.wdiff(plan)} ${ctx.wu} a week.`
      : ratio > 1.4 ? `Faster than the ${ctx.wdiff(plan)} ${ctx.wu} you planned. Keep protein high to protect muscle.`
      : per >= 0 ? `Drifting up about ${ctx.wdiff(per)} ${ctx.wu} a week. Water moves the scale too; the weekly check-in adjusts if it holds.`
      : `Slower than the ${ctx.wdiff(plan)} ${ctx.wu} planned. The weekly check-in will adjust if it holds.`,
    basis: `${plural(real, 'weigh-in')}, 3 weeks`,
    score: 0.35 + (ratio > 1.4 || ratio < 0.4 ? 0.2 : 0),
  };
} });

gen({ id: 'weight-weighins', kind: 'dots', topic: 'weight', min: 3, run(ctx) {
  const days = ctx.win(14, ctx.date);
  const set = new Set(S.weights.map(w => w.date));
  const n = days.filter(x => set.has(x.d)).length;
  if (n < 3) return null;
  return {
    n, tone: n >= 8 ? 'good' : 'info', icon: 'scale',
    title: pickV(ctx, this.id, ['Weigh-ins', 'Scale check-ins']),
    value: `${n}/14`,
    sub: n >= 8 ? 'Frequent weigh-ins make the trend line smooth and trustworthy.' : 'More weigh-ins smooth the trend. Same time, after the bathroom, works best.',
    data: { dots: days.map(x => ({ label: DOW1[x.dow], d: x.d, on: x.state === 'before' ? null : set.has(x.d) })), cols: 7 },
    basis: `last ${daysLabel(14)}`,
    score: 0.25,
  };
} });

gen({ id: 'weight-new-low', kind: 'record', topic: 'weight', min: 7, cool: 7, today: true, run(ctx) {
  const s = goals.weightSeries().filter(x => x.date <= ctx.date);
  const real = s.filter(x => x.real).length;
  if (s.length < 14) return null;
  const last = s[s.length - 1];
  if (daysBetween(last.date, ctx.date) > 2) return null;
  const prevMin = Math.min(...s.slice(0, -3).map(x => x.trend));
  if (last.trend > prevMin - 0.05) return null;
  return {
    n: real, tone: 'good', icon: 'star',
    title: pickV(ctx, this.id, ['New low on your trend', 'Lowest trend yet']),
    value: ctx.wkg(last.trend), unit: ctx.wu,
    sub: 'Your smoothed weight is the lowest it’s been since you started.',
    basis: `${plural(real, 'weigh-in')}`,
    score: 0.82,
  };
} });

gen({ id: 'weight-swing', kind: 'range', topic: 'weight', min: 5, run(ctx) {
  const real = realWeighIns(addDays(ctx.date, -13), ctx.date);
  if (real.length < 5) return null;
  const v = real.map(w => toDisplayWeight(w.kg, ctx.units));
  const lo = Math.min(...v), hi = Math.max(...v);
  if (hi - lo < (ctx.units === 'imperial' ? 1.5 : 0.7)) return null;
  const trend = toDisplayWeight(goals.latestTrendKg(), ctx.units);
  return {
    n: real.length, tone: 'info', icon: 'drop',
    title: pickV(ctx, this.id, ['Scale swings', 'Normal water noise']),
    value: (hi - lo).toFixed(1), unit: ctx.wu,
    sub: `Two weeks of weigh-ins ranged ${lo.toFixed(1)}–${hi.toFixed(1)}. That’s water and food weight; the trend is what counts.`,
    data: { min: lo, max: hi, mark: trend, lo: lo - (hi - lo) * 0.3, hi: hi + (hi - lo) * 0.3, pts: v, unit: ctx.wu, markLabel: 'trend' },
    basis: `${plural(real.length, 'weigh-in')}`,
    score: 0.3 + clamp((hi - lo) / 12, 0, 0.2),
  };
} });

// ---- consistency ----
gen({ id: 'logged-streak', kind: 'stat', topic: 'consistency', min: 3, cool: 3, today: true, run(ctx) {
  const n = streakEnding(ctx, ctx.end, x => x.counted);
  if (n < 3) return null;
  const milestone = [7, 14, 21, 30, 50, 75, 100, 150, 200, 365].includes(n);
  return {
    n, tone: 'good', icon: 'flame',
    title: pickV(ctx, this.id, ['Logging streak', 'Days in a row']),
    value: String(n), unit: n === 1 ? 'day' : 'days',
    sub: pickV(ctx, this.id + 's', [
      `${plural(n, 'full day')} logged in a row.`,
      'Every complete day makes your weekly check-in more accurate.',
      `${plural(n, 'day')} straight. That’s the habit doing the work.`,
    ]),
    basis: 'in a row',
    score: milestone ? 0.85 : 0.3 + clamp(n / 60, 0, 0.3),
  };
} });

gen({ id: 'logged-forgiving', kind: 'dots', topic: 'consistency', min: 5, week: true, run(ctx) {
  const days = ctx.w7.filter(x => x.state !== 'before');
  const n = C(days).length;
  if (n < 5 || n === days.length) return null; // the streak card covers a perfect week
  return {
    n, tone: 'good', icon: 'checkCircle',
    title: pickV(ctx, this.id, [`${n} of the last ${days.length}`, 'A solid week of logging']),
    sub: pickV(ctx, this.id + 's', [
      `You logged ${n} of the last ${days.length} days. Missing one doesn’t break anything.`,
      `${n} complete days out of ${days.length}. Consistency beats perfection.`,
    ]),
    data: { dots: ctx.w7.map(x => ({ label: DOW1[x.dow], d: x.d, on: x.state === 'before' ? null : x.counted })) },
    basis: `last ${daysLabel(7)}`,
    score: 0.4,
  };
} });

gen({ id: 'longest-streak', kind: 'record', topic: 'consistency', min: 7, cool: 14, run(ctx) {
  let best = 0, run = 0, bestEnd = null;
  for (let d = ctx.start; d <= ctx.end; d = addDays(d, 1)) {
    if (ctx.info(d).counted) { run++; if (run > best) { best = run; bestEnd = d; } } else run = 0;
  }
  if (best < 7) return null;
  const current = streakEnding(ctx, ctx.end, x => x.counted);
  const isNow = bestEnd === ctx.end;
  return {
    n: best, tone: 'good', icon: 'star',
    title: isNow ? 'Your longest streak, right now' : 'Longest logging streak',
    value: String(best), unit: 'days',
    sub: isNow ? 'You’re on your best run ever. Every day from here sets a new record.'
      : current >= 2 ? `You’re ${plural(best - current, 'day')} away from matching it.` : `Set ending ${DOW[parseKey(bestEnd).getDay()]}, ${daysBetween(bestEnd, ctx.end)} days ago.`,
    basis: 'since you started',
    score: isNow ? 0.7 : 0.3,
  };
} });

const MILESTONES = [14, 30, 50, 75, 100, 150, 200, 250, 300, 365, 500];
gen({ id: 'days-milestone', kind: 'record', topic: 'consistency', min: 14, cool: 20, today: true, run(ctx) {
  let n = 0;
  for (let d = ctx.start; d <= ctx.end; d = addDays(d, 1)) if (ctx.info(d).counted) n++;
  const m = [...MILESTONES].reverse().find(x => n >= x);
  if (!m || n - m > 4) return null;
  return {
    id: 'days-milestone-' + m, n, tone: 'good', icon: 'star',
    title: pickV(ctx, this.id, [`${m} days of logging`, `${m} logged days`]),
    value: String(m), unit: 'days',
    sub: `That’s ${m} full days of real data behind every number Tally shows you.`,
    basis: `since ${parseKey(ctx.start).toLocaleDateString(undefined, { month: 'short', day: 'numeric' })}`,
    score: 0.9,
  };
} });

gen({ id: 'logging-month', kind: 'dots', topic: 'consistency', min: 14, run(ctx) {
  const days = ctx.w28;
  const live = days.filter(x => x.state !== 'before');
  const n = C(live).length;
  if (live.length < 21) return null;
  return {
    n, tone: n / live.length >= 0.8 ? 'good' : 'info', icon: 'calendar',
    title: pickV(ctx, this.id, ['Four weeks at a glance', 'Your month of logging']),
    value: `${n}/${live.length}`,
    sub: n / live.length >= 0.8 ? 'Most days logged. Your targets are based on solid data.' : 'Full days are the ones the check-in learns from.',
    data: { dots: days.map(x => ({ label: DOW1[x.dow], d: x.d, on: x.state === 'before' ? null : x.counted ? true : x.state === 'partial' ? 'part' : false })), cols: 7 },
    basis: `last ${daysLabel(28)}`,
    score: 0.3,
  };
} });

// ---- foods ----
gen({ id: 'food-top-kcal', kind: 'food', topic: 'foods', min: 7, cool: 6, run(ctx) {
  const lg = L(ctx.w14);
  const all = sum(lg.map(x => x.tot.kcal));
  const top = foodTotals(lg).sort((a, b) => b.kcal - a.kcal)[0];
  if (!top || !all || top.kcal / all < 0.07) return null;
  return {
    n: lg.length, tone: 'info', icon: 'flame',
    title: pickV(ctx, this.id, ['Your biggest calorie source', 'Top food by calories']),
    value: pct(top.kcal / all), unit: 'of calories',
    sub: `${top.name}: ${fmtInt(top.kcal)} kcal over ${plural(top.days.size, 'day')}.`,
    data: { foods: [{ ...foodRef(top), stat: `${fmtInt(top.kcal)} kcal` }] },
    basis: `${daysLabel(lg.length)}`,
    score: 0.3 + clamp(top.kcal / all, 0, 0.35),
  };
} });

gen({ id: 'food-top-protein', kind: 'food', topic: 'protein', min: 7, cool: 6, run(ctx) {
  const lg = L(ctx.w14);
  const all = sum(lg.map(x => x.tot.p));
  const top = foodTotals(lg).sort((a, b) => b.p - a.p)[0];
  if (!top || !all || top.p / all < 0.08) return null;
  return {
    n: lg.length, tone: 'good', icon: 'barbell',
    title: pickV(ctx, this.id, ['Your protein MVP', 'Top protein source']),
    value: pct(top.p / all), unit: 'of protein',
    sub: `${top.name} gave you ${fmtInt(top.p)} g of protein in two weeks.`,
    data: { foods: [{ ...foodRef(top), stat: `${fmtInt(top.p)} g protein` }] },
    basis: `${daysLabel(lg.length)}`,
    score: 0.4,
  };
} });

gen({ id: 'food-new-month', kind: 'stat', topic: 'foods', min: 10, cool: 7, run(ctx) {
  const from = addDays(ctx.date, -29);
  const first = new Map();
  for (const e of S.entries) {
    const k = e.foodId || e.name;
    if (!first.has(k) || e.date < first.get(k)) first.set(k, e.date);
  }
  const lg = L(ctx.win(30)).length;
  if (ctx.start > addDays(from, -14)) return null; // everything is new in the first weeks
  const n = [...first.values()].filter(d => d >= from && d <= ctx.date).length;
  if (n < 3) return null;
  return {
    n: lg, tone: 'info', icon: 'spark',
    title: pickV(ctx, this.id, ['New foods this month', 'Trying new things']),
    value: String(n),
    sub: n >= 10 ? 'Plenty of variety. Saving the keepers as meals makes them one tap next time.' : `${plural(n, 'food')} you hadn’t logged before.`,
    basis: 'last 30 days',
    score: 0.3 + clamp(n / 40, 0, 0.2),
  };
} });

gen({ id: 'food-staples', kind: 'food', topic: 'foods', min: 10, cool: 8, run(ctx) {
  const lg = L(ctx.w28);
  const top = foodTotals(lg).filter(r => r.days.size >= 4).sort((a, b) => b.days.size - a.days.size).slice(0, 3);
  if (top.length < 2) return null;
  return {
    n: lg.length, tone: 'info', icon: 'list',
    title: pickV(ctx, this.id, ['Foods you rely on', 'Your regulars']),
    sub: 'The foods that show up again and again. Tap any of them on the Add screen to log in one go.',
    data: { foods: top.map(r => ({ ...foodRef(r), stat: `${r.days.size} days` })) },
    basis: `${daysLabel(lg.length)}`,
    score: 0.35,
  };
} });

gen({ id: 'food-meal-habit', kind: 'food', topic: 'foods', min: 7, cool: 7, run(ctx) {
  const lg = L(ctx.w14);
  let best = null;
  for (const m of MEALS.slice(0, 3)) {
    const withMeal = lg.filter(x => x.list.some(e => e.meal === m.id));
    if (withMeal.length < 5) continue;
    for (const r of foodTotals(withMeal)) {
      const c = withMeal.filter(x => x.list.some(e => e.meal === m.id && (e.foodId ? e.foodId === r.id : e.name === r.name))).length;
      const f = c / withMeal.length;
      if (f >= 0.5 && (!best || f > best.f)) best = { r, f, c, m, of: withMeal.length };
    }
  }
  if (!best) return null;
  return {
    n: best.of, tone: 'info', icon: 'sunrise',
    title: pickV(ctx, this.id, [`Your ${best.m.label.toLowerCase()} go-to`, `Most consistent ${best.m.label.toLowerCase()}`]),
    sub: `${best.r.name} at ${best.m.label.toLowerCase()} on ${best.c} of ${best.of} days.`,
    data: { foods: [{ ...foodRef(best.r), stat: `${best.c} of ${best.of} days` }] },
    basis: `${daysLabel(best.of)}`,
    score: 0.3 + best.f * 0.2,
  };
} });

gen({ id: 'food-variety', kind: 'stat', topic: 'foods', min: 5, week: true, run(ctx) {
  const lg = L(ctx.w7);
  const n = foodTotals(lg).length;
  if (n < 6) return null;
  return {
    n: lg.length, tone: 'info', icon: 'foods',
    title: pickV(ctx, this.id, ['Different foods this week', 'Variety check']),
    value: String(n),
    sub: n >= 25 ? 'Lots of variety this week.' : n <= 10 ? 'A short, repeatable list. That makes logging fast and calories predictable.' : 'A good mix of regulars and new things.',
    basis: `last ${daysLabel(lg.length)}`,
    score: 0.2,
  };
} });

gen({ id: 'fiber-days', kind: 'dots', topic: 'foods', min: 5, run(ctx) {
  const target = Math.round((14 * ctx.t.kcal) / 1000);
  const lg = L(ctx.w7);
  const hit = x => x.tot.fiber >= target;
  const n = lg.filter(hit).length;
  if (!lg.some(x => x.tot.fiber > 0)) return null;
  return {
    n: lg.length, tone: n >= 4 ? 'good' : 'info', icon: 'heart',
    title: pickV(ctx, this.id, ['Fiber days', 'Days with enough fiber']),
    value: `${n}/${lg.length}`,
    sub: n >= 4 ? `${plural(n, 'day')} at ${target} g or more. Fiber keeps hunger quieter in a deficit.`
      : `${target} g a day helps you stay full. Berries, beans and oats are the easy wins.`,
    data: { dots: ctx.w7.map(x => dot(x, hit(x))) },
    basis: `last ${daysLabel(7)}`,
    score: 0.3 + (n <= 1 ? 0.1 : 0),
  };
} });

gen({ id: 'sodium-days', kind: 'bars', topic: 'foods', min: 5, run(ctx) {
  const lg = L(ctx.w7);
  const heavy = lg.filter(x => x.tot.sodium > 2300);
  if (heavy.length < 2 || !lg.every(x => x.list.length)) return null;
  return {
    n: lg.length, tone: 'info', icon: 'drop',
    title: pickV(ctx, this.id, ['Salty days', 'Sodium this week']),
    sub: `${plural(heavy.length, 'day')} over 2,300 mg. If the scale jumps the next morning, that’s water, not fat.`,
    data: { bars: ctx.w7.map(x => ({ label: DOW1[x.dow], v: x.logged ? x.tot.sodium : 0, hi: x.logged && x.tot.sodium > 2300, text: x.logged ? fmtInt(x.tot.sodium) : '' })), line: 2300, unit: 'mg' },
    basis: `last ${daysLabel(lg.length)}`,
    score: 0.3 + heavy.length * 0.05,
  };
} });

gen({ id: 'added-sugar-range', kind: 'range', topic: 'foods', min: 5, run(ctx) {
  const lg = L(ctx.w7).filter(x => x.list.some(e => e.n.addedSugar > 0));
  if (lg.length < 5) return null;
  const lim = Math.round((0.1 * ctx.t.kcal) / 4);
  const v = lg.map(x => x.tot.addedSugar);
  const lo = Math.min(...v), hi = Math.max(...v);
  const over = v.filter(g => g > lim).length;
  return {
    n: lg.length, tone: over >= 3 ? 'warn' : 'good', icon: 'cookie',
    title: 'Added sugar',
    value: `${fmtInt(lo)}–${fmtInt(hi)}`, unit: 'g',
    sub: over ? `${plural(over, 'day')} above about ${lim} g, the 10%-of-calories guide.` : `Every day under about ${lim} g, the 10%-of-calories guide.`,
    data: { min: lo, max: hi, mark: lim, lo: 0, hi: Math.max(hi, lim) * 1.15, pts: v, unit: 'g', markLabel: 'limit' },
    basis: `${daysLabel(lg.length)}`,
    score: over >= 3 ? 0.45 : 0.2,
  };
} });

// ---- drinks ----
gen({ id: 'zero-drinks-days', kind: 'dots', topic: 'drinks', min: 4, week: true, run(ctx) {
  const limit = zeroDrinkLimit();
  if (!limit) return null;
  const days = ctx.w7;
  const cans = days.map(x => sum(x.list.map(cansIn)));
  if (!cans.some(c => c > 0)) return null;
  const lg = days.filter(x => x.list.length);
  const within = days.filter((x, i) => x.list.length && cans[i] <= limit + 0.05).length;
  return {
    n: lg.length, tone: within === lg.length ? 'good' : 'info', icon: 'can',
    title: pickV(ctx, this.id, ['Zero-sugar drinks vs your limit', 'Within your drink limit']),
    value: `${within}/${lg.length}`,
    sub: within === lg.length ? `Every day at ${limit} or fewer. About ${fmtCans(mean(cans))} a day.` : `${plural(lg.length - within, 'day')} over ${limit}. About ${fmtCans(mean(cans))} a day overall.`,
    data: { dots: days.map((x, i) => ({ label: DOW1[x.dow], d: x.d, on: !x.list.length ? null : cans[i] <= limit + 0.05 })) },
    basis: `last ${daysLabel(7)}`,
    score: 0.35 + (within < lg.length - 1 ? 0.2 : 0),
  };
} });

const caffeineOf = e => e.n?.caffeine || 0;
gen({ id: 'caffeine-late', kind: 'tip', topic: 'drinks', min: 5, cool: 6, today: true, run(ctx) {
  const days = C(ctx.w14);
  let late = 0, mg = 0;
  for (const x of days) {
    const lateMg = sum(x.list.filter(e => caffeineOf(e) > 0 && (entryMinutes(e) ?? 0) >= 14 * 60).map(caffeineOf));
    if (lateMg >= 40) { late++; mg += lateMg; }
  }
  if (late < 3) return null;
  return {
    n: days.length, tone: 'info', icon: 'coffee',
    title: pickV(ctx, this.id, ['Caffeine after 2 pm', 'Afternoon caffeine']),
    sub: pickV(ctx, this.id + 's', [
      `${plural(late, 'day')} in two weeks had caffeine after 2 pm (about ${fmtInt(mg / late)} mg). It can still be working at bedtime.`,
      `Caffeine after 2 pm on ${plural(late, 'day')}. Short sleep makes hunger louder the next day.`,
    ]),
    basis: `${daysLabel(days.length)}`,
    score: 0.35 + clamp(late / 20, 0, 0.3),
  };
} });

gen({ id: 'caffeine-avg', kind: 'bars', topic: 'drinks', min: 5, run(ctx) {
  const days = ctx.w7;
  const mg = days.map(x => sum(x.list.map(caffeineOf)));
  const lg = days.filter(x => x.list.length);
  if (lg.length < 5 || sum(mg) < 200) return null;
  const avg = sum(mg) / lg.length;
  const over = mg.filter(v => v > CAFFEINE_LIMIT).length;
  return {
    n: lg.length, tone: over ? 'warn' : 'info', icon: 'coffee',
    title: pickV(ctx, this.id, ['Caffeine this week', 'Your caffeine']),
    sub: over ? `${plural(over, 'day')} above ${CAFFEINE_LIMIT} mg. About ${fmtInt(avg)} mg on an average day.` : `About ${fmtInt(avg)} mg a day, under the ${CAFFEINE_LIMIT} mg guide.`,
    data: { bars: days.map((x, i) => ({ label: DOW1[x.dow], v: mg[i], hi: mg[i] > CAFFEINE_LIMIT, text: mg[i] ? fmtInt(mg[i]) : '' })), line: CAFFEINE_LIMIT, unit: 'mg' },
    basis: `last ${daysLabel(lg.length)}`,
    score: 0.25 + (over ? 0.25 : 0),
  };
} });

// ---- plan ----
gen({ id: 'plan-deficit-week', kind: 'stat', topic: 'plan', min: 5, week: true, run(ctx) {
  const tdee = ctx.p.tdee;
  const lg = L(ctx.w7);
  if (!tdee) return null;
  const def = sum(lg.map(x => tdee - x.tot.kcal));
  if (def < 700) return null;
  const kg = def / 7700;
  return {
    n: lg.length, tone: 'good', icon: 'trendDown',
    title: pickV(ctx, this.id, ['This week’s deficit', 'Energy banked this week']),
    value: fmtInt(def), unit: 'kcal',
    sub: `Below your estimated burn of ${fmtInt(tdee)} a day, worth about ${ctx.wdiff(kg)} ${ctx.wu} of fat in theory. The scale catches up in its own time.`,
    basis: `${daysLabel(lg.length)} logged`,
    score: 0.4,
  };
} });

gen({ id: 'plan-projection', kind: 'stat', topic: 'plan', min: 4, cool: 7, run(ctx) {
  if (!ctx.p.goalWeightKg || S.weights.length < 4) return null;
  const pr = goals.projection(ctx.date);
  if (pr.reached || !pr.date || pr.days > 730 || pr.basis !== 'trend') return null;
  const real = realWeighIns(addDays(ctx.date, -27), ctx.date).length;
  return {
    n: real, tone: 'info', icon: 'calendar',
    title: pickV(ctx, this.id, ['At this pace', 'Goal date, if this holds']),
    value: parseKey(pr.date).toLocaleDateString(undefined, { month: 'short', year: 'numeric' }),
    sub: `${ctx.wdiff(pr.toGo)} ${ctx.wu} to go at about ${ctx.wdiff(pr.perWeekKg)} ${ctx.wu} a week, based on your real trend.`,
    basis: `${plural(real, 'weigh-in')}, 4 weeks`,
    score: 0.35,
  };
} });

gen({ id: 'plan-burn', kind: 'compare', topic: 'plan', min: 2, cool: 10, run(ctx) {
  const ci = (S.meta.checkIns || []).filter(c => c.tdee);
  if (ci.length < 2) return null;
  const a = ci[0].tdee, b = ci[ci.length - 1].tdee;
  if (Math.abs(b - a) < 50) return null;
  return {
    n: ci.length, tone: 'info', icon: 'gauge',
    title: 'Your burn, learned',
    sub: `Check-ins moved your estimated daily burn from ${fmtInt(a)} to ${fmtInt(b)} kcal, based on what you ate and how your weight moved.`,
    data: { a: { label: 'First estimate', v: a, text: fmtInt(a) }, b: { label: 'Now', v: b, text: fmtInt(b) }, unit: 'kcal' },
    basis: `${plural(ci.length, 'check-in')}`,
    score: 0.3,
  };
} });

// ---- extra sources: Timing agent, Coach agent ----
const KINDS = new Set(['stat', 'compare', 'bars', 'spark', 'ring', 'dots', 'clock', 'range', 'tip', 'record', 'food']);
const valid = c => c && typeof c.id === 'string' && KINDS.has(c.kind) && c.topic && c.title && typeof c.score === 'number';

// Timing cards use { value } in compare/bars data; the renderer reads { v, text }.
function normalize(c) {
  const d = c.data;
  if (!d) return c;
  const fix = o => (o && o.v == null && typeof o.value === 'number' ? { ...o, v: o.value, text: o.text ?? fmtInt(o.value) } : o);
  if (c.kind === 'compare' && d.a && d.b) return { ...c, data: { ...d, a: fix(d.a), b: fix(d.b) } };
  if (c.kind === 'bars' && Array.isArray(d.bars)) return { ...c, data: { ...d, bars: d.bars.map(fix) } };
  return c;
}

function externalCards(ctx) {
  const out = [];
  try {
    const tc = timing.timingCards?.({ today: ctx.date }) || [];
    for (const c of Array.isArray(tc) ? tc : []) if (valid(c)) out.push(normalize({ cool: 5, tone: 'info', ...c, topic: c.topic || 'timing', source: 'timing' }));
  } catch (e) { console.warn('timing cards', e); }
  try {
    const pl = goals.plateauState?.(ctx.date);
    if (pl?.card && valid(pl.card)) out.push(pl.card);
    else if (pl && (pl.message || pl.text)) {
      const msg = pl.message || pl.text;
      const first = msg.match(/^[^.]+\./)?.[0] || msg;
      out.push({
        id: 'plan-plateau', kind: 'tip', topic: 'plan', tone: 'info', icon: 'hourglass', source: 'coach',
        title: pickV(ctx, 'plan-plateau', ['A flat stretch', 'Your trend has paused']),
        sub: first, detail: [msg.slice(first.length).trim(), ...(pl.options || []).map(o => `${o.label}: ${o.sub}`)].filter(Boolean).join(' '),
        basis: pl.weeks ? `${pl.weeks} weeks` : undefined, score: 0.75, cool: 7, today: false,
        action: { label: 'See options', sheet: 'plateau', props: {} },
      });
    }
  } catch (e) { console.warn('plateau', e); }
  return out;
}

// ---------------------------------------------------------------- candidates
export const GENERATORS = G.map(g => ({ id: g.id, kind: g.kind, topic: g.topic, min: g.min }));

// Our card → the Timing agent's card that says the same thing better (it knows real eating times).
const SUPERSEDED = [['caffeine-late', 'timing-late-caffeine']];

// Every card that has enough data right now, best first.
export function allCandidates(date = todayKey(), { ctx = buildCtx(date), external = true } = {}) {
  const out = [];
  if (!S.entries.length && !S.weights.length) return out;
  for (const g of G) {
    let c;
    try { c = g.run.call(g, ctx); } catch (e) { console.warn('card', g.id, e); continue; }
    if (!c || !(c.n >= g.min)) continue;
    out.push({ id: g.id, kind: g.kind, topic: g.topic, cool: g.cool ?? (g.kind === 'record' ? 10 : 4), today: !!g.today, week: !!g.week, ...c, score: clamp(c.score, 0, 1) });
  }
  if (external) {
    const ext = externalCards(ctx);
    const ids = new Set(ext.map(c => c.id));
    for (const [mine, theirs] of SUPERSEDED) if (ids.has(theirs)) { const i = out.findIndex(c => c.id === mine); if (i >= 0) out.splice(i, 1); }
    out.push(...ext);
  }
  return out.sort((a, b) => b.score - a.score);
}

// ---------------------------------------------------------------- selection
const jitter = (id, date) => (hash(id + '|' + date) % 1000) / 1000;

export function rank(cands, { slot = 'progress', want = SLOTS[slot] ?? 3, date = todayKey(), meta = S.meta.cards || {} } = {}) {
  const seen = meta.seen || {};
  const kinds = meta.kinds || {};
  const takenElsewhere = new Set(Object.entries(meta.picks || {}).filter(([s, p]) => s !== slot && p.d === date).flatMap(([, p]) => p.ids));
  const floor = MIN_SCORE[slot] ?? 0.12;
  let pool = cands.filter(c => !takenElsewhere.has(c.id) && c.score >= floor && (slot !== 'today' || c.today));
  const cooling = c => seen[c.id] && seen[c.id] < date && daysBetween(seen[c.id], date) < (c.cool ?? 4);
  const fresh = pool.filter(c => !cooling(c));
  // Not enough fresh cards: let the longest-rested ones back in.
  if (fresh.length < want) {
    const rested = pool.filter(cooling).sort((a, b) => seen[a.id].localeCompare(seen[b.id]));
    pool = [...fresh, ...rested.slice(0, want - fresh.length)];
  } else pool = fresh;
  const adj = c => {
    let s = c.score + jitter(c.id, date) * 0.18;
    const k = kinds[c.kind];
    if (k && k < date && daysBetween(k, date) <= 1) s -= 0.12; // this kind was on screen yesterday
    if (slot === 'checkin' && c.week) s += 0.12;
    if (cooling(c)) s -= 0.3;
    return s;
  };
  const scored = pool.map(c => ({ c, s: adj(c) }));
  const out = [];
  const usedK = new Set(), usedT = new Set();
  while (out.length < want) {
    const last = out[out.length - 1];
    let best = null, bs = -Infinity;
    for (const o of scored) {
      if (out.includes(o.c)) continue;
      if (last && (o.c.kind === last.kind || o.c.topic === last.topic)) continue;
      const s = o.s - (usedK.has(o.c.kind) ? 0.3 : 0) - (usedT.has(o.c.topic) ? 0.2 : 0);
      if (s > bs) { bs = s; best = o.c; }
    }
    if (!best) break;
    out.push(best);
    usedK.add(best.kind); usedT.add(best.topic);
  }
  return out;
}

// The day's cards for a slot. Stable for the whole day once picked; remembered in S.meta.cards.
export function pickCards(slot = 'progress', { max, date = todayKey(), cands, persist = true } = {}) {
  if (S.settings?.tips === false && slot === 'today') return [];
  const want = Math.max(0, max ?? SLOTS[slot] ?? 3);
  if (!want) return [];
  const all = cands || allCandidates(date);
  const meta = S.meta.cards || {};
  const prev = meta.picks?.[slot];
  const byId = new Map(all.map(c => [c.id, c]));
  if (prev && prev.d === date && prev.max === want && prev.ids.length > 0) {
    const kept = prev.ids.map(id => byId.get(id)).filter(Boolean);
    if (kept.length === prev.ids.length) return kept; // fresh numbers, same cards
  }
  // The check-in already shows the plan, so plan cards stay out of it; and only one streak-type card per set
  // ("protein roll" and "logging streak" side by side read as the same thing).
  const pool = slot === 'checkin' ? all.filter(c => !c.id.startsWith('plan-')) : all;
  const family = id => (/streak/.test(id) ? 'streak' : id);
  const seenFam = new Set();
  const out = [];
  for (const c of rank(pool, { slot, want: want + 3, date, meta })) {
    if (seenFam.has(family(c.id))) continue;
    seenFam.add(family(c.id));
    out.push(c);
    if (out.length === want) break;
  }
  if (persist) remember(slot, out, date, want, meta);
  return out;
}

function remember(slot, out, date, want, meta) {
  const seen = Object.fromEntries(Object.entries(meta.seen || {}).filter(([, d]) => daysBetween(d, date) < 60));
  const kinds = { ...(meta.kinds || {}) };
  for (const c of out) { seen[c.id] = date; kinds[c.kind] = date; }
  saveMeta({ cards: { ...meta, seen, kinds, picks: { ...(meta.picks || {}), [slot]: { d: date, ids: out.map(c => c.id), max: want } } } });
}

// Plain sentences for places that show text, not cards (the Your week card).
export const cardSentence = c => {
  const v = c.value ? `${c.value}${c.unit ? ' ' + c.unit : ''}` : '';
  return v ? `${c.title}: ${v}. ${c.sub || ''}`.trim() : `${c.sub || c.title}`;
};

// ---------------------------------------------------------------- nudges (Today, in-app only)
// At most one at a time, only when it's genuinely useful. Dismissing hides it for the day and rests that
// type for a few days. Protein late in the day is left to the Fill the gap card.
const NUDGE_REST = { yesterday: 1, weigh: 3, checkin: 1, backup: 7, dinner: 3 };

export function nudgeCandidates(date = todayKey(), now = new Date()) {
  if (!S.profile || date !== dateKey(now)) return [];
  const ctx = buildCtx(date);
  const h = now.getHours() + now.getMinutes() / 60;
  const out = [];
  // Yesterday unlogged or half-logged, while it's still fresh in memory.
  const y = ctx.info(addDays(date, -1));
  if (h >= 6 && h < 15 && y.state !== 'before' && (y.state === 'partial' || y.state === 'empty')) {
    const before = C(ctx.win(7, addDays(date, -2))).length;
    if (before >= 3 || y.state === 'partial') {
      out.push({ type: 'yesterday', icon: 'calendar', tone: 'info', pri: 0.7,
        text: y.state === 'partial' ? `Yesterday has ${fmtInt(y.tot.kcal)} kcal logged. Finish it so this week’s numbers stay accurate?` : 'Nothing logged yesterday. Add it now, or mark it so it doesn’t count against you?',
        action: { label: 'Finish yesterday', date: addDays(date, -1) } });
    }
  }
  // Weekly check-in ready.
  if (goals.checkInDue?.(date)) {
    out.push({ type: 'checkin', icon: 'spark', tone: 'good', pri: 0.8, text: 'Your weekly check-in is ready. Two minutes to see the week and fine-tune targets.', action: { label: 'Open', sheet: 'checkin' } });
  }
  // A morning with no weigh-in for a week.
  const last = S.weights[S.weights.length - 1];
  const today = S.weights.some(w => w.date === date);
  const since = last ? daysBetween(last.date, date) : daysBetween(ctx.start, date);
  if (!today && h >= 5 && h < 11 && since >= 7 && entriesFor(date).length <= 1) {
    out.push({ type: 'weigh', icon: 'scale', tone: 'info', pri: 0.55,
      text: last ? `No weigh-in for ${since} days. A quick one this morning keeps your trend honest.` : 'A morning weigh-in now and then lets Tally learn your real trend.',
      action: { label: 'Weigh in', sheet: 'weight', props: { date } } });
  }
  // Evening, lunch logged, no dinner yet and most of the day's calories still open.
  const list = entriesFor(date);
  if (h >= 20.5 && h < 23.5 && list.some(e => e.meal === 'lunch') && !list.some(e => e.meal === 'dinner') && dayTotalsKcal(list) < 0.65 * ctx.t.kcal && C(ctx.w14).length >= 5) {
    out.push({ type: 'dinner', icon: 'moon', tone: 'info', pri: 0.45, text: 'Dinner isn’t logged yet. Add it while you remember?', action: { label: 'Add dinner', sheet: 'add', props: { meal: 'dinner', date } } });
  }
  // Backup (replaces the separate backup card).
  try {
    if (backupOverdue() && (S.meta.backupSnooze || 0) <= now.getTime()) {
      const age = backupAge();
      out.push({ type: 'backup', icon: 'download', tone: 'info', pri: 0.4,
        text: age == null ? 'Your log lives only on this phone. A backup file keeps it safe.' : `Last backup was ${age} days ago. It takes a few seconds.`,
        action: { label: 'Back up', backup: true } });
    }
  } catch {}
  return out;
}
const dayTotalsKcal = list => sum(list.map(e => e.n?.kcal || 0));

export function pickNudge(date = todayKey(), now = new Date()) {
  const st = S.meta.nudge || {};
  if (st.d === date && st.dismissed) return null; // one dismissal quiets Today for the day
  const rest = S.meta.nudgeRest || {};
  const list = nudgeCandidates(date, now).filter(n => !(rest[n.type] && daysBetween(rest[n.type], date) < (NUDGE_REST[n.type] ?? 2)));
  if (!list.length) return null;
  // Keep showing today's nudge if it still applies, so it doesn't flip between types.
  const same = st.d === date && list.find(n => n.type === st.type);
  return same || list.sort((a, b) => b.pri - a.pri)[0];
}

export async function dismissNudge(type, date = todayKey()) {
  await saveMeta({ nudge: { d: date, type, dismissed: true }, nudgeRest: { ...(S.meta.nudgeRest || {}), [type]: date } });
}
// Remember which nudge is on screen today (keeps it stable).
export function noteNudge(n, date = todayKey()) {
  const st = S.meta.nudge || {};
  if (n && (st.d !== date || st.type !== n.type)) saveMeta({ nudge: { d: date, type: n.type, dismissed: false } });
}
