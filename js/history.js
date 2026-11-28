// Daily history for the Progress charts: per-day totals (empty days included), rolling averages,
// weekly rollups, range stats, and "nice" axis ticks. Pure reads of S; no rendering.
import { S, entriesFor, sumN } from './store.js';
import { weightSeries, dayStatus } from './goals.js';
import { PROTEIN_HIT } from './week.js';
import { todayKey, addDays, daysBetween, mean } from './util.js';

const targets = () => S.profile?.targets || { kcal: 2000, protein: 150, carbs: 200, fat: 65 };
export { PROTEIN_HIT }; // same bar as the week score

// Does a day count toward averages? Marked days follow the mark (Coach: S.meta.dayStatus);
// unmarked days count once they're past and look complete (same rule as the weekly check-in).
export function dayCounts(date, kcal, today = todayKey()) {
  const st = S.meta?.dayStatus?.[date];
  if (st === 'complete' || st === 'fasted') return true;
  if (st === 'partial') return false;
  if (date >= today) return false;
  const inferred = dayStatus(date);
  return inferred === 'complete' || inferred === 'fasted';
}

// One row per calendar day, oldest first, ending at `end` (default today). Days with nothing logged are included.
export function dailyTotals(days, end = todayKey()) {
  const today = todayKey();
  const out = [];
  for (let i = days - 1; i >= 0; i--) {
    const date = addDays(end, -i);
    const list = entriesFor(date);
    const t = sumN(list);
    out.push({
      date,
      kcal: t.kcal, p: t.p, c: t.c, f: t.f,
      items: list.length,
      logged: list.length > 0,
      counts: dayCounts(date, t.kcal, today),
      today: date === today,
      status: S.meta?.dayStatus?.[date] || null,
    });
  }
  return out;
}

// Trailing average over `window` slots. null/undefined values are skipped (empty days don't drag the average down);
// a slot needs at least `min` real values in its window or it's null.
export function rolling(values, window = 7, min = 3) {
  return values.map((_, i) => {
    let s = 0, n = 0;
    for (let j = Math.max(0, i - window + 1); j <= i; j++) {
      const v = values[j];
      if (v != null && Number.isFinite(v)) { s += v; n++; }
    }
    return n >= Math.min(min, window) ? s / n : null;
  });
}

// 7-day average of a key over the last `days` days. Uses the 6 days before the range too, so the line starts on day one.
export function rollingAvg(days, key = 'kcal', end = todayKey(), window = 7, min = 3) {
  const rows = dailyTotals(days + window - 1, end);
  const vals = rows.map(r => (r.counts ? r[key] : null));
  return rolling(vals, window, min).slice(window - 1);
}

// Weeks of 7 days ending at `end` (oldest first). Averages use counted days only.
export function weeklyRollup(rows) {
  const out = [];
  for (let i = rows.length; i > 0; i -= 7) {
    const wk = rows.slice(Math.max(0, i - 7), i);
    const c = wk.filter(r => r.counts);
    const avg = k => (c.length ? mean(c.map(r => r[k])) : null);
    out.unshift({
      start: wk[0].date, end: wk[wk.length - 1].date, size: wk.length,
      counted: c.length, logged: wk.filter(r => r.logged).length,
      kcal: avg('kcal'), p: avg('p'), c: avg('c'), f: avg('f'),
      proteinHits: c.filter(r => r.p >= targets().protein * PROTEIN_HIT).length,
    });
  }
  return out;
}
export const weeklyTotals = (weeks, end = todayKey()) => weeklyRollup(dailyTotals(weeks * 7, end));

// Weight trend points inside a window (from goals.weightSeries, so smoothing uses all history).
export function weightWindow(days, end = todayKey()) {
  const all = weightSeries();
  if (days === 'all' || days == null) return all.filter(s => s.date <= end);
  const start = addDays(end, -(days - 1));
  return all.filter(s => s.date >= start && s.date <= end);
}

// Burn estimate on a date: the TDEE in force after the last check-in on or before it, else today's estimate
// when there's no check-in history at all.
export function burnOn(date) {
  const log = (S.meta?.checkIns || []).filter(c => c.tdee);
  if (!log.length) return S.profile?.tdee || null;
  let v = null;
  for (const c of log) if (c.date <= date) v = c.tdee;
  return v;
}

// Summary numbers for the last `days` days.
export function rangeStats(days, end = todayKey()) {
  const rows = dailyTotals(days, end);
  const c = rows.filter(r => r.counts);
  const t = targets();
  const avg = k => (c.length ? mean(c.map(r => r[k])) : null);
  const avgKcal = avg('kcal');
  const burns = c.map(r => burnOn(r.date)).filter(Boolean);
  const w = weightWindow(days, end);
  const real = w.filter(s => s.real);
  return {
    days, counted: c.length, logged: rows.filter(r => r.logged).length,
    avgKcal, avgP: avg('p'), avgC: avg('c'), avgF: avg('f'),
    targetKcal: t.kcal, targetP: t.protein,
    kcalVsTarget: avgKcal == null ? null : avgKcal - t.kcal,
    avgBurn: burns.length ? mean(burns) : null,
    proteinHits: c.filter(r => r.p >= t.protein * PROTEIN_HIT).length,
    weighIns: real.length,
    trendStart: w.length ? w[0].trend : null,
    trendEnd: w.length ? w[w.length - 1].trend : null,
    trendChange: w.length > 1 ? w[w.length - 1].trend - w[0].trend : null,
    trendDays: w.length > 1 ? daysBetween(w[0].date, w[w.length - 1].date) : 0,
  };
}

// Round axis values: 1, 2, 2.5 or 5 × 10^k steps covering [lo, hi] with about `count` ticks.
export function niceStep(span, count = 4) {
  if (!(span > 0)) return 1;
  const raw = span / Math.max(1, count - 1);
  const mag = 10 ** Math.floor(Math.log10(raw));
  const f = raw / mag;
  // 2.5 only from 2.5 up, so labels never need an extra decimal (0.25).
  const nice = f <= 1 ? 1 : f <= 2 ? 2 : f <= 2.5 && mag >= 1 ? 2.5 : f <= 5 ? 5 : 10;
  return nice * mag;
}
export function niceTicks(lo, hi, count = 4) {
  if (!Number.isFinite(lo) || !Number.isFinite(hi)) return { lo: 0, hi: 1, step: 1, ticks: [0, 1] };
  if (hi < lo) [lo, hi] = [hi, lo];
  if (hi === lo) { const d = Math.abs(lo) * 0.05 || 1; lo -= d; hi += d; }
  let step = niceStep(hi - lo, count);
  let a = Math.floor(lo / step + 1e-9) * step, b = Math.ceil(hi / step - 1e-9) * step;
  // Too many ticks (up to count + 1 is fine)? Take the next nice step.
  while (Math.round((b - a) / step) + 1 > count + 1) {
    step = niceStep(step * 1.01 * (count - 1), count);
    a = Math.floor(lo / step + 1e-9) * step;
    b = Math.ceil(hi / step - 1e-9) * step;
  }
  const dec = (String(Number(step.toPrecision(6))).split('.')[1] || '').length;
  const fix = v => Number(v.toFixed(dec)) || 0; // || 0 turns -0 into 0
  const ticks = [];
  for (let v = a; v <= b + step / 2; v += step) ticks.push(fix(v));
  return { lo: fix(a), hi: fix(b), step, ticks };
}
