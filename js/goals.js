// Targets, weight trend, day status, and the weekly adaptive check-in.
//
// Start: Mifflin-St Jeor BMR × activity factor (the most accurate common formula).
// Then: every week, compare what you actually ate with how your weight actually moved.
//   burn ≈ average intake − (weight change × 7700 kcal/kg)
// Only complete (and fasted) days feed the intake side, the weight side uses a robust (Theil–Sen) slope with
// far-off weigh-ins set aside, and the first 10 days after you start or change your goal are skipped (early
// drops are mostly water). The estimate is blended in by how much the data can be trusted, and capped per
// check-in so one noisy week can't whipsaw targets.
import { S, emit, entriesFor, sumN, saveProfile, saveMeta } from './store.js';
import { KCAL_PER_KG, addDays, daysBetween, todayKey, clamp, mean, shortDate, fmtInt, fmtW, wUnit } from './util.js';

export const ACTIVITY = [
  { id: 'sedentary', label: 'Mostly sitting', sub: 'Desk job, not much walking', f: 1.2 },
  { id: 'light', label: 'Lightly active', sub: 'On your feet some, or 1–3 workouts a week', f: 1.375 },
  { id: 'moderate', label: 'Active', sub: '3–5 workouts a week, or an active job', f: 1.55 },
  { id: 'very', label: 'Very active', sub: 'Hard training most days, or a physical job', f: 1.725 },
];

// Weekly loss as % of body weight. ~0.5–1%/week is the evidence-based range for keeping muscle.
export const PACES = [
  { id: 'steady', pct: 0.5, label: 'Steady', sub: 'Easiest to stick with, best for keeping strength' },
  { id: 'balanced', pct: 0.75, label: 'Balanced', sub: 'Recommended for most people' },
  { id: 'fast', pct: 1.0, label: 'Fast', sub: 'Harder; best with plenty of weight to lose' },
];
export const paceOf = p => PACES.find(x => x.id === p.pace) || PACES[1];

export const ageFrom = birthYear => new Date().getFullYear() - birthYear;

export function bmr(p, kg) {
  return 10 * kg + 6.25 * p.heightCm - 5 * ageFrom(p.birthYear) + (p.sex === 'male' ? 5 : -161);
}
export function formulaTdee(p, kg) {
  return bmr(p, kg) * (ACTIVITY.find(a => a.id === p.activity)?.f || 1.375);
}

// Protein per kg of goal weight. People who lift get the higher end of the evidence range
// (~1.6–2.4 g/kg in a deficit) to hold on to muscle; profiles from before this setting count as lifting.
export const lifts = p => p.lifts !== false;
export const proteinPerKg = p => (lifts(p) ? 2.0 : 1.6);

// ---------- tuning ----------
export const CAP = 250; // max change to the burn estimate per check-in, kcal/day
export const SETTLE_DAYS = 10; // days skipped after starting or changing the goal
export const GOAL_BAND = 0.3; // at or below goal + 0.3 kg: switch to maintenance
export const RESUME_BAND = 1.0; // once maintaining, only resume a deficit above goal + 1 kg (no flip-flopping)
export const TAPER_KG = 1.0; // the deficit eases off over the last kg
export const OUTLIER_KG = 1.5; // weigh-ins this far from the robust trend are set aside
export const PLATEAU_KG_WK = 0.1; // |trend slope| at or under this per week counts as flat
export const EARLY_DAYS = 2; // a check-in can be run up to 2 days early

const median = a => {
  if (!a.length) return null;
  const s = [...a].sort((x, y) => x - y);
  const m = s.length >> 1;
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
};
const round10 = n => Math.round(n / 10) * 10;

// ---------- phases ----------
// The date the current phase began (start, or the last goal change). Early days after it are skipped.
export function phaseStart(p = S.profile) {
  return [p?.startDate, p?.phaseStart].filter(Boolean).sort().pop() || null;
}
// A maintenance break in progress: S.profile.phase = { type: 'break', start, until } (until is exclusive).
export function onBreak(p = S.profile, today = todayKey()) {
  return p?.phase?.type === 'break' && today < p.phase.until ? p.phase : null;
}
// Call when saving a profile edit: a goal change starts a new phase (stamps phaseStart).
export function notePhaseChange(prev, next, today = todayKey()) {
  if (!prev || prev.goalWeightKg == null) return next;
  return Math.abs(prev.goalWeightKg - next.goalWeightKg) >= 0.5 ? { ...next, phaseStart: today } : next;
}

export function computeTargets(p, tdee, kg, today = todayKey()) {
  const toGo = kg - p.goalWeightKg;
  // Hysteresis: once at goal (for this same goal), stay in maintenance until the trend is a full kg above it.
  const wasMaint = !!p.targets?.maintenance && p.targets.goalKg != null && Math.abs(p.targets.goalKg - p.goalWeightKg) < 0.05;
  const atGoal = toGo <= (wasMaint ? RESUME_BAND : GOAL_BAND);
  const brk = onBreak(p, today);
  const taper = clamp(toGo / TAPER_KG, 0.35, 1);
  const full = (paceOf(p).pct / 100) * kg * KCAL_PER_KG / 7;
  const deficit = atGoal || brk ? 0 : full * taper;
  const floor = p.sex === 'male' ? 1500 : 1200;
  const raw = tdee - deficit;
  const kcal = round10(Math.max(floor, raw));
  const protein = Math.round((proteinPerKg(p) * p.goalWeightKg) / 5) * 5;
  // Fat: at least 25% of calories, never below 0.6 g/kg goal weight.
  const fat = Math.round(Math.max(0.6 * p.goalWeightKg, (0.25 * kcal) / 9));
  const carbs = Math.max(0, Math.round((kcal - protein * 4 - fat * 9) / 4));
  const t = { kcal, protein, carbs, fat, floored: raw < floor, maintenance: atGoal, goalKg: p.goalWeightKg };
  if (brk) t.break = true;
  if (!atGoal && !brk && taper < 1) t.tapered = true;
  return t;
}

// Daily guides for the other nutrients, from the Dietary Guidelines for Americans / FDA Daily Values,
// scaled to your calorie target where the guideline is calorie-based.
export function nutrientGuides(kcal) {
  return [
    { key: 'fiber', label: 'Fiber', unit: 'g', kind: 'goal', target: Math.round((14 * kcal) / 1000), why: '14 g per 1,000 kcal. Helps you stay full on fewer calories.' },
    { key: 'sugar', label: 'Total sugars', unit: 'g', kind: 'info', why: 'Includes natural sugar in fruit and milk; no daily limit.' },
    { key: 'addedSugar', label: 'Added sugars', unit: 'g', kind: 'limit', target: Math.round((0.1 * kcal) / 4), why: 'Under 10% of calories.' },
    { key: 'satFat', label: 'Saturated fat', unit: 'g', kind: 'limit', target: Math.round((0.1 * kcal) / 9), why: 'Under 10% of calories.' },
    { key: 'sodium', label: 'Sodium', unit: 'mg', kind: 'limit', target: 2300, why: 'Under 2,300 mg. Salty days also show up as water weight on the scale.' },
    { key: 'caffeine', label: 'Caffeine', unit: 'mg', kind: 'limit', target: 400, why: 'Under 400 mg (FDA). Keep it 6+ hours before bed: short sleep makes fat loss harder.' },
  ];
}

// ---------- target history ----------
// Each check-in row (and each target change outside a check-in, in S.meta.targetLog) stores the targets
// before and after. Targets on a past date = the "before" of the first change after that date.
let evFrom = null, evCache = [];
function targetEvents() {
  const a = S.meta?.checkIns, b = S.meta?.targetLog;
  if (!evFrom || evFrom[0] !== a || evFrom[1] !== b) {
    evFrom = [a, b];
    evCache = [...(a || []), ...(b || [])].filter(r => r && r.date && r.prevTargets)
      .sort((x, y) => x.date.localeCompare(y.date) || (x.at || 0) - (y.at || 0));
  }
  return evCache;
}
export function targetsOn(date) {
  for (const r of targetEvents()) if (r.date > date) return r.prevTargets;
  return S.profile?.targets;
}
const sameTargets = (a, b) => a && b && ['kcal', 'protein', 'carbs', 'fat'].every(k => a[k] === b[k]);
// Record a target change made outside a check-in (Settings, plateau choices, breaks) so past days keep theirs.
export async function recordTargetChange(prevTargets, targets, why = 'manual', date = todayKey()) {
  if (!prevTargets || sameTargets(prevTargets, targets)) return;
  const log = [...(S.meta.targetLog || []), { date, at: Date.now(), why, prevTargets, targets }].slice(-120);
  await saveMeta({ targetLog: log });
}

// ---------- day status ----------
// S.meta.dayStatus = { 'YYYY-MM-DD': 'complete'|'partial'|'fasted' }. Unset days are inferred:
// complete at ≥ max(800, 55% of that day's target), partial with some entries below that, else unlogged.
export const DAY_STATUSES = ['complete', 'partial', 'fasted'];
const dayKcal = d => sumN(entriesFor(d)).kcal;
export function inferDayStatus(date, targetKcal) {
  const list = entriesFor(date);
  if (!list.length) return 'unlogged';
  const t = targetKcal ?? targetsOn(date)?.kcal ?? 2000;
  return sumN(list).kcal >= Math.max(800, 0.55 * t) ? 'complete' : 'partial';
}
export function dayStatus(date, targetKcal) {
  const s = S.meta?.dayStatus?.[date];
  return DAY_STATUSES.includes(s) ? s : inferDayStatus(date, targetKcal);
}
export const dayStatusInfo = date => {
  const s = S.meta?.dayStatus?.[date];
  return DAY_STATUSES.includes(s) ? { status: s, explicit: true } : { status: inferDayStatus(date), explicit: false };
};
// status null / 'auto' clears the mark (back to inferred).
export async function setDayStatus(date, status) {
  const map = { ...(S.meta.dayStatus || {}) };
  if (DAY_STATUSES.includes(status)) map[date] = status;
  else delete map[date];
  const saving = saveMeta({ dayStatus: map });
  emit();
  await saving;
}
// Days that teach the burn estimate.
export const countsForBurn = s => s === 'complete' || s === 'fasted';
// Kept for older callers: "a full day of food logged".
export const isLoggedDay = (d, targetKcal) => dayStatus(d, targetKcal) === 'complete';

// ---------- weight trend ----------
// Exponentially smoothed trend (α = 0.1, as in The Hacker's Diet / Happy Scale), seeded from the median
// of the first 3 weigh-ins so one odd first reading doesn't skew weeks of trend.
// Missing days are linearly interpolated so gaps don't distort the line.
export function weightSeries(weights = S.weights) {
  if (!weights.length) return [];
  const alpha = 0.1;
  const out = [];
  let trend = median(weights.slice(0, 3).map(w => w.kg));
  for (let i = 0; i < weights.length; i++) {
    const w = weights[i];
    if (i > 0) {
      const prev = weights[i - 1];
      const gap = daysBetween(prev.date, w.date);
      for (let d = 1; d < gap; d++) {
        const kg = prev.kg + ((w.kg - prev.kg) * d) / gap;
        trend += alpha * (kg - trend);
        out.push({ date: addDays(prev.date, d), kg, trend, real: false });
      }
      trend += alpha * (w.kg - trend);
    }
    out.push({ date: w.date, kg: w.kg, trend, real: true });
  }
  return out;
}

export function latestTrendKg() {
  const s = weightSeries();
  return s.length ? s[s.length - 1].trend : S.profile?.startWeightKg;
}

function theilSen(pts) {
  const slopes = [];
  for (let i = 0; i < pts.length; i++) {
    for (let j = i + 1; j < pts.length; j++) {
      const dx = pts[j].x - pts[i].x;
      if (dx) slopes.push((pts[j].y - pts[i].y) / dx);
    }
  }
  if (!slopes.length) return null;
  const slope = median(slopes);
  return { slope, intercept: median(pts.map(p => p.y - slope * p.x)) };
}

// Robust line through [{x, y}]: Theil–Sen, then points more than maxResid off it are set aside and it's refit.
// se = standard error of the slope from the remaining scatter. Null with fewer than 2 distinct x.
export function robustSlope(points, { maxResid = OUTLIER_KG } = {}) {
  let line = theilSen(points);
  if (!line) return null;
  let pts = points;
  const keep = points.filter(p => Math.abs(p.y - (line.intercept + line.slope * p.x)) <= maxResid);
  if (keep.length < points.length && keep.length >= 3) {
    const refit = theilSen(keep);
    if (refit) { pts = keep; line = refit; }
  }
  const n = pts.length;
  const xs = pts.map(p => p.x);
  const mx = mean(xs);
  const sxx = xs.reduce((s, x) => s + (x - mx) ** 2, 0);
  const sse = pts.reduce((s, p) => s + (p.y - (line.intercept + line.slope * p.x)) ** 2, 0);
  const se = n > 2 && sxx > 0 ? Math.sqrt(sse / (n - 2)) / Math.sqrt(sxx) : Infinity;
  return { ...line, se, n, outliers: points.length - n, span: Math.max(...xs) - Math.min(...xs) };
}

// Robust fit of real weigh-ins between two dates (inclusive). Null without ≥4 weigh-ins over ≥7 days.
export function trendFit(start, end, weights = S.weights) {
  const pts = weights.filter(w => w.date >= start && w.date <= end).map(w => ({ x: daysBetween(start, w.date), y: w.kg }));
  if (pts.length < 4) return null;
  const fit = robustSlope(pts);
  return fit && fit.n >= 4 && fit.span >= 7 ? fit : null;
}

// Robust slope of real weigh-ins in a window ending endDate, kg/day. Null if too little data.
export function slopeKgPerDay(endDate = todayKey(), days = 21) {
  return trendFit(addDays(endDate, -(days - 1)), endDate)?.slope ?? null;
}

// ---------- check-in timing ----------
export function checkInDue(today = todayKey()) {
  const p = S.profile;
  if (!p) return false;
  return daysBetween(S.meta.lastCheckIn || p.startDate, today) >= 7;
}
export function daysToCheckIn(today = todayKey()) {
  const p = S.profile;
  return Math.max(0, 7 - daysBetween(S.meta.lastCheckIn || p.startDate, today));
}
export const nextCheckInDate = () => addDays(S.meta.lastCheckIn || S.profile.startDate, 7);
// Up to 2 days before it's due (never twice in a day).
export function canCheckInEarly(today = todayKey()) {
  if (!S.profile || checkInDue(today) || S.meta.lastCheckIn === today) return false;
  return daysToCheckIn(today) <= EARLY_DAYS;
}
export const canCheckIn = (today = todayKey()) => checkInDue(today) || canCheckInEarly(today);

// ---------- the check-in ----------
const plural = (n, w) => `${n} ${w}${n === 1 ? '' : 's'}`;
export const confidenceLabel = c => (c == null ? null : c >= 0.6 ? 'high' : c >= 0.3 ? 'medium' : 'low');

export function checkInPreview(today = todayKey()) {
  const p = S.profile;
  const end = addDays(today, -1);
  const from = addDays(end, -20);
  const ps = phaseStart(p);
  const settled = ps ? addDays(ps, SETTLE_DAYS) : from;
  const start = settled > from ? settled : from;

  const days = [];
  for (let d = from; d <= end; d = addDays(d, 1)) {
    const t = targetsOn(d);
    const tot = sumN(entriesFor(d));
    const status = p.startDate && d < p.startDate ? 'before' : dayStatus(d, t?.kcal);
    days.push({ date: d, kcal: tot.kcal, p: tot.p, status, target: t?.kcal ?? null, protein: t?.protein ?? null,
      early: d < start && status !== 'before', used: d >= start && countsForBurn(status) });
  }
  const live = days.filter(d => d.date >= start);
  const used = days.filter(d => d.used);
  const n = s => live.filter(d => d.status === s).length;
  const completeDays = n('complete'), fastedDays = n('fasted'), partialDays = n('partial'), unloggedDays = n('unlogged');
  const excludedEarly = days.filter(d => d.early).length;

  const fit = start <= end ? trendFit(start, end) : null;
  const weighIns = start <= end ? S.weights.filter(w => w.date >= start && w.date <= end).length : 0;
  const kg = latestTrendKg();
  const formula = formulaTdee(p, kg);
  const current = p.tdee;
  const base = p.tdeeSource === 'adaptive' ? current : formula;
  const avgIntake = used.length ? mean(used.map(d => d.kcal)) : null;

  let next, mode, observed = null, confidence = null, weight = 0, seKcal = null, capped = false;
  if (used.length >= 7 && fit) {
    observed = clamp(avgIntake - fit.slope * KCAL_PER_KG, 1000, 6000);
    seKcal = fit.se * KCAL_PER_KG;
    confidence = Math.min(1, used.length / 14) * Math.min(1, fit.n / 8) / (1 + (seKcal / 300) ** 2);
    weight = 0.6 * confidence;
    const raw = base + weight * (observed - base);
    next = clamp(raw, current - CAP, current + CAP);
    capped = Math.abs(raw - next) > 1;
    mode = 'adaptive';
  } else if (p.tdeeSource === 'adaptive') {
    next = current;
    mode = 'hold';
  } else {
    next = formula;
    mode = 'formula';
  }
  next = round10(next);

  const why = [];
  if (mode === 'adaptive') {
    why.push(`Used ${plural(used.length, 'full day')} of food${fastedDays ? ` (${fastedDays} fasted)` : ''} and ${plural(fit.n, 'weigh-in')}, ${shortDate(start)} – ${shortDate(end)}.`);
  } else {
    why.push(`A personal estimate needs 7+ complete days and 4+ weigh-ins over a week or more. This stretch had ${plural(used.length, 'complete day')} and ${plural(weighIns, 'weigh-in')}.`);
  }
  if (partialDays) why.push(`${plural(partialDays, 'partly logged day')} left out, so a missed meal can’t make your burn look low.`);
  if (fit?.outliers) why.push(`${plural(fit.outliers, 'weigh-in')} far off your trend set aside (often water or a different scale).`);
  if (excludedEarly) why.push(`The first ${SETTLE_DAYS} days after you ${p.phaseStart && p.phaseStart > (p.startDate || '') ? 'changed your goal' : 'started'} are skipped: early drops are mostly water.`);
  if (mode === 'adaptive') why.push(`Confidence ${confidenceLabel(confidence)}, so the estimate moved ${Math.round(weight * 100)}% of the way toward what your data shows.`);
  if (capped) why.push(`Change held to ${CAP} kcal per check-in so one odd week can’t throw things off.`);

  const out = {
    mode, prior: current, base: round10(base), next, observed, kg, formula: round10(formula),
    avgIntake, avgTarget: used.length ? mean(used.map(d => d.target ?? p.targets.kcal)) : null,
    avgProtein: used.filter(d => d.status === 'complete').length ? mean(used.filter(d => d.status === 'complete').map(d => d.p)) : null,
    loggedDays: used.length, completeDays, fastedDays, partialDays, unloggedDays, excludedEarly,
    weighIns, usedWeighIns: fit?.n ?? 0, outliers: fit?.outliers ?? 0,
    slopeKgPerWeek: fit ? fit.slope * 7 : null, seKcal, confidence, weight, capped,
    window: { from, start, end }, days, why,
    early: !checkInDue(today),
    prevTargets: p.targets,
    targets: p.manualTargets ? p.targets : computeTargets(p, next, kg, today),
  };
  out.plateau = plateauState(today, { kcal: out.targets.kcal, tdee: next });
  return out;
}

export async function applyCheckIn(pre, accept) {
  const p = S.profile;
  const today = todayKey();
  const prev = p.targets;
  if (accept) {
    await saveProfile({
      ...p,
      tdee: pre.next,
      tdeeSource: pre.mode === 'adaptive' ? 'adaptive' : p.tdeeSource,
      targets: pre.targets,
    });
  }
  const after = accept ? pre.targets : prev;
  const log = [...(S.meta.checkIns || []), {
    date: today, at: Date.now(), tdee: accept ? pre.next : p.tdee, mode: pre.mode,
    avgIntake: pre.avgIntake, slopeKgPerWeek: pre.slopeKgPerWeek, accepted: accept,
    observed: pre.observed, confidence: pre.confidence, completeDays: pre.completeDays, fastedDays: pre.fastedDays,
    partialDays: pre.partialDays, weighIns: pre.usedWeighIns, early: !!pre.early,
    prevTargets: prev, targets: after, goalKg: p.goalWeightKg,
    phase: onBreak(p, today) ? 'break' : after?.maintenance ? 'maintenance' : 'cut',
  }].slice(-60);
  await saveMeta({ lastCheckIn: today, checkIns: log });
  emit();
}

// ---------- plateaus ----------
// Flat trend (|slope| ≤ 0.1 kg/week) for 3+ weeks while logging well and eating near target.
// Null while maintaining, on a break, within 14 days after a choice was made, or soon after a phase change.
// `basis` ({ kcal, tdee }) words the options against proposed targets instead of the current ones.
export function plateauState(today = todayKey(), basis = null) {
  const p = S.profile;
  if (!p || !p.targets || p.targets.maintenance || onBreak(p, today)) return null;
  const ack = S.meta?.plateauAck;
  if (ack?.date && daysBetween(ack.date, today) < 14) return null;
  const end = addDays(today, -1);
  const ps = phaseStart(p);
  const settled = ps ? addDays(ps, SETTLE_DAYS) : null;
  let best = null;
  for (const wks of [3, 4, 5, 6, 8]) {
    const start = addDays(end, -(wks * 7 - 1));
    if (settled && start < settled) break;
    if (p.lastBreakUntil && start < p.lastBreakUntil) break;
    const fit = trendFit(start, end);
    if (!fit || fit.n < 2 * wks || fit.span < (wks - 1) * 7) break;
    if (Math.abs(fit.slope * 7) > PLATEAU_KG_WK) break;
    const kc = [], tg = [];
    for (let d = start; d <= end; d = addDays(d, 1)) {
      const t = targetsOn(d)?.kcal;
      if (countsForBurn(dayStatus(d, t))) { kc.push(dayKcal(d)); tg.push(t); }
    }
    if (kc.length < 0.7 * wks * 7) break;
    if (mean(kc) > mean(tg) * 1.07) break; // eating over target explains a flat trend; that's not a plateau
    best = { wks, fit, start, end, full: kc.length, avg: mean(kc), target: mean(tg) };
  }
  if (!best) return null;
  const units = S.settings?.units || 'metric';
  const kcalNow = basis?.kcal ?? p.targets.kcal, tdeeNow = basis?.tdee ?? p.tdee;
  const trim = clamp(round10(0.05 * kcalNow), 100, 150);
  const change = best.fit.slope * 7 * best.wks;
  const shown = fmtW(Math.abs(change), units);
  const sign = Number(shown) === 0 ? '' : change < 0 ? '−' : '+';
  const options = [
    { id: 'trim', label: `Trim ${trim} kcal a day`, sub: `Calories go to ${fmtInt(kcalNow - trim)}. Small enough to barely notice.`, kcal: trim },
    { id: 'break', label: 'Take a 2-week maintenance break', sub: `Eat about ${fmtInt(round10(tdeeNow))} kcal a day, then pick back up. Can help energy and training.`, weeks: 2 },
    { id: 'audit', label: 'Audit logging for a week', sub: 'Weigh oils, sauces and drinks, and log bites and tastes. Targets stay the same.' },
  ];
  // A check-in that already cuts calories by at least a trim makes the trim redundant.
  const covered = basis && p.targets.kcal - basis.kcal >= trim;
  return {
    weeks: best.wks, slope: best.fit.slope, slopeKgPerWeek: best.fit.slope * 7,
    start: best.start, end: best.end, fullDays: best.full, days: best.wks * 7,
    avgIntake: best.avg, avgTarget: best.target,
    message: `Your trend has moved ${sign}${shown} ${wUnit(units)} in ${best.wks} weeks, while you logged ${best.full} of ${best.wks * 7} days at about ${fmtInt(best.avg)} kcal. Plateaus are normal, and there are simple ways through.`,
    note: covered ? `This check-in already lowers calories by ${fmtInt(p.targets.kcal - basis.kcal)}, which does the job of a trim.` : null,
    options: covered ? options.filter(o => o.id !== 'trim') : options,
  };
}

// Act on a plateau choice ('trim' | 'break' | 'audit'). `weeks` for a break (1–2).
export async function applyPlateauOption(id, { weeks = 2, kcal } = {}, today = todayKey()) {
  const p = S.profile;
  const prev = p.targets;
  const kg = latestTrendKg();
  if (id === 'trim') {
    const amt = kcal ?? clamp(round10(0.05 * prev.kcal), 100, 150);
    let next;
    if (p.manualTargets) {
      next = { ...p, targets: { ...prev, kcal: prev.kcal - amt, carbs: Math.max(0, prev.carbs - Math.round(amt / 4)) } };
    } else {
      // A flat trend on target says the burn is lower than estimated; take it down by the trim.
      const tdee = round10(p.tdee - amt);
      next = { ...p, tdee, tdeeSource: 'adaptive' };
      next.targets = computeTargets(next, tdee, kg, today);
    }
    await saveProfile(next);
    await recordTargetChange(prev, next.targets, 'plateau-trim', today);
  } else if (id === 'break') {
    const phase = { type: 'break', start: today, until: addDays(today, 7 * clamp(weeks, 1, 2)) };
    const next = { ...p, phase };
    if (p.manualTargets) {
      const kc = round10(p.tdee);
      phase.resumeTargets = prev;
      next.targets = { ...prev, kcal: kc, carbs: Math.max(0, prev.carbs + Math.round((kc - prev.kcal) / 4)), break: true };
    } else next.targets = computeTargets(next, p.tdee, kg, today);
    await saveProfile(next);
    await recordTargetChange(prev, next.targets, 'break', today);
  }
  const patch = { plateauAck: { date: today, choice: id } };
  if (id === 'audit') patch.audit = { start: today, until: addDays(today, 7) };
  await saveMeta(patch);
  emit();
}

// End a maintenance break (early, or because it's over). Returns true if one ended.
export async function endBreak(today = todayKey()) {
  const p = S.profile;
  if (p?.phase?.type !== 'break') return false;
  const prev = p.targets;
  const next = { ...p, phase: null, lastBreakUntil: today < p.phase.until ? today : p.phase.until };
  next.targets = p.manualTargets ? (p.phase.resumeTargets || prev) : computeTargets(next, p.tdee, latestTrendKg(), today);
  await saveProfile(next);
  await recordTargetChange(prev, next.targets, 'break-end', today);
  return true;
}
// Call on launch / new day: ends a break whose last day has passed.
export async function endExpiredBreak(today = todayKey()) {
  const p = S.profile;
  return p?.phase?.type === 'break' && today >= p.phase.until ? endBreak(today) : false;
}

// When will the goal be reached? Uses the robust trend once there's enough data.
// No ETA during a plateau (date: null, basis: 'plateau'); a break pushes the date back by its remaining days.
export function projection(today = todayKey()) {
  const p = S.profile;
  const kg = latestTrendKg();
  const toGo = kg - p.goalWeightKg;
  const holding = !!p.targets?.maintenance && p.targets.goalKg != null && Math.abs(p.targets.goalKg - p.goalWeightKg) < 0.05;
  if (toGo <= (holding ? RESUME_BAND : GOAL_BAND)) return { reached: true, toGo: 0 };
  const slope = slopeKgPerDay(today, 28);
  const gaining = slope != null && slope > 0.01;
  const plateau = plateauState(today);
  if (plateau) return { reached: false, toGo, days: null, date: null, basis: 'plateau', perWeekKg: 0, gaining: false, plateau };
  const trendRate = slope != null && slope < -0.01 ? -slope : null;
  const planRate = ((paceOf(p).pct / 100) * kg) / 7;
  const rate = trendRate ?? planRate;
  // The last kg goes slower because the deficit tapers (about 65% pace on average).
  const tail = Math.min(toGo, TAPER_KG);
  let days = Math.ceil((toGo - tail) / rate + tail / (rate * 0.65));
  const brk = onBreak(p, today);
  if (brk) days += daysBetween(today, brk.until);
  return {
    reached: false, toGo, days, date: addDays(today, days), basis: trendRate ? 'trend' : 'plan', perWeekKg: rate * 7, gaining,
    onBreak: !!brk, breakUntil: brk?.until ?? null,
  };
}
