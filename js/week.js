// "Your week": a consistency score and day-by-day summary over 7 complete days.
//
// The score (0–100) rewards the three habits that drive results:
//   logging 40 · protein 35 · calories on target 25
// Weigh-ins are optional and never affect the score.
// Windows end yesterday, so a half-eaten today never drags the score down, and
// days before you started using Tally don't count against you.
// Each day is scored against the targets in effect that day (targetsOn). Day status decides what counts:
// complete, partial and fasted days all count as logged; fasted days are left out of protein and calories
// (never punished, never rewarded). Calories score the weekly average (within ±7%) plus days within ±10%,
// so calorie cycling that averages out on target still scores.
import { S, entriesFor, sumN } from './store.js';
import { dayStatus, targetsOn, weightSeries } from './goals.js';
import { todayKey, addDays, mean, clamp } from './util.js';

export const MIN_DAYS = 3;
export const PROTEIN_HIT = 0.9; // 90% of target counts as a hit
export const CAL_BAND = 0.1; // within ±10% of the calorie target
export const AVG_BAND = 0.07; // weekly average within ±7% of the average target
const AVG_SHARE = 0.6; // share of the calorie points from the weekly average (the rest from steady days)

export const SCORE_PARTS = [
  { key: 'logged', label: 'Logging', short: 'Logged', pts: 40,
    what: 'Days with your meals logged.', why: 'Complete logs are what the weekly check-in learns your real burn from.' },
  { key: 'protein', label: 'Protein', short: 'Protein', pts: 35,
    what: `Days at ${Math.round(PROTEIN_HIT * 100)}% or more of your protein target.`, why: 'Protects muscle while you lose fat.' },
  { key: 'calories', label: 'Calories', short: 'Calories', pts: 25,
    what: `Your weekly average within ${Math.round(AVG_BAND * 100)}% of target, plus days within ${Math.round(CAL_BAND * 100)}%.`, why: 'Steady days make progress, and your check-ins, predictable. Higher and lower days that average out still count.' },
];

export function scoreBand(score) {
  if (score == null) return { label: 'Building your first week', tone: 'new' };
  if (score >= 90) return { label: 'Excellent', tone: 'top' };
  if (score >= 75) return { label: 'Great', tone: 'good' };
  if (score >= 60) return { label: 'Good', tone: 'good' };
  if (score >= 40) return { label: 'Building', tone: 'mid' };
  return { label: 'Getting started', tone: 'low' };
}

export function weekWindow(offset = 0) {
  const end = addDays(todayKey(), -1 - 7 * offset);
  return { start: addDays(end, -6), end };
}

// Trend weight on (or most recently before) a date.
function trendOn(series, d) {
  let hit = null;
  for (const s of series) {
    if (s.date > d) break;
    hit = s;
  }
  return hit;
}

export function weekSummary(offset = 0) {
  const p = S.profile;
  const { start, end } = weekWindow(offset);
  const days = [];
  for (let d = start; d <= end; d = addDays(d, 1)) {
    const t = targetsOn(d) || p.targets;
    const tot = sumN(entriesFor(d));
    const eligible = d >= p.startDate;
    const status = eligible ? dayStatus(d, t.kcal) : 'before';
    const logged = status === 'complete';
    const ratio = t.kcal > 0 ? tot.kcal / t.kcal : 0;
    days.push({
      date: d, eligible, logged, status, fasted: status === 'fasted', counted: eligible && status !== 'unlogged',
      kcal: tot.kcal, p: tot.p, ratio, target: t.kcal, proteinTarget: t.protein,
      proteinHit: eligible && status !== 'fasted' && status !== 'unlogged' && tot.p >= t.protein * PROTEIN_HIT,
      cal: !logged ? null : ratio > 1 + CAL_BAND ? 'over' : ratio < 1 - CAL_BAND ? 'under' : 'on',
    });
  }

  const el = days.filter(d => d.eligible);
  const n = el.length;
  const complete = el.filter(d => d.logged);
  const count = {
    logged: el.filter(d => d.counted).length,
    protein: el.filter(d => d.proteinHit).length,
    calories: el.filter(d => d.cal === 'on').length,
    over: el.filter(d => d.cal === 'over').length,
    under: el.filter(d => d.cal === 'under').length,
    complete: complete.length,
    partial: el.filter(d => d.status === 'partial').length,
    fasted: el.filter(d => d.fasted).length,
    unlogged: el.filter(d => d.status === 'unlogged').length,
  };
  // Fasted days are neutral for protein and calories.
  const fed = n - count.fasted;
  // Weekly calorie average over complete days, against the average of their targets.
  const avgCal = complete.length ? (() => {
    const kcal = mean(complete.map(d => d.kcal)), target = mean(complete.map(d => d.target));
    const ratio = target > 0 ? kcal / target : 0;
    const off = Math.abs(ratio - 1);
    // Full credit within ±7%, fading to none at ±20%.
    const credit = off <= AVG_BAND ? 1 : clamp(1 - (off - AVG_BAND) / (0.2 - AVG_BAND), 0, 1);
    return { kcal, target, ratio, on: off <= AVG_BAND, credit };
  })() : null;
  const coverage = fed > 0 ? complete.length / fed : 0;
  const frac = n ? {
    logged: count.logged / n,
    protein: fed > 0 ? count.protein / fed : 1,
    calories: fed > 0 ? AVG_SHARE * (avgCal ? avgCal.credit : 0) * coverage + (1 - AVG_SHARE) * (count.calories / fed) : 1,
  } : { logged: 0, protein: 0, calories: 0 };
  const score = n >= MIN_DAYS ? Math.round(SCORE_PARTS.reduce((s, part) => s + part.pts * frac[part.key], 0)) : null;

  const avg = complete.length ? { kcal: mean(complete.map(d => d.kcal)), p: mean(complete.map(d => d.p)) } : null;

  const series = weightSeries();
  const a = trendOn(series, addDays(start, -1)) || series.find(s => s.date >= start && s.date <= end);
  const b = trendOn(series, end);
  const trendChange = a && b && a.date < b.date && b.date >= start ? b.trend - a.trend : null;

  return { offset, start, end, days, n, fed, count, frac, score, avg, avgCal, trendChange, targets: targetsOn(end) || p.targets };
}

// The habit costing the most points: where the next week's easiest gains are.
export function biggestOpportunity(w) {
  return [...SCORE_PARTS]
    .map(part => ({ ...part, lost: part.pts * (1 - w.frac[part.key]) }))
    .sort((x, y) => y.lost - x.lost)[0];
}

export function strongest(w) {
  return [...SCORE_PARTS].sort((x, y) => w.frac[y.key] - w.frac[x.key] || y.pts - x.pts)[0];
}

// The earliest window that still overlaps your start date (for paging back).
export function oldestOffset() {
  const start = S.profile.startDate;
  let o = 0;
  while (o < 520 && weekWindow(o + 1).end >= start) o++;
  return o;
}
