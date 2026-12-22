// Where you're headed: the finish date with an honest range, how your pace compares with the plan, and milestones.
// Pure reads of S (except noteMilestones). Shown by js/ui/finish.js on Progress.
import { S, saveMeta, entriesFor, sumN } from './store.js';
import { projection, trendFit, latestTrendKg, weightSeries, dayStatus, countsForBurn, onBreak } from './goals.js';
import { KCAL_PER_KG, addDays, daysBetween, todayKey, fromDisplayWeight, toDisplayWeight, round } from './util.js';

// With no weigh-ins since the start, estimate from food: what you ate against what you burn, on fully logged days.
export function intakeEstimate(today = todayKey()) {
  const p = S.profile;
  if (!p || S.weights.some(w => w.date > p.startDate)) return null;
  let kcal = 0, days = 0;
  for (let d = p.startDate; d < today; d = addDays(d, 1)) {
    if (!countsForBurn(dayStatus(d))) continue;
    kcal += p.tdee - sumN(entriesFor(d)).kcal;
    days++;
  }
  if (days < 7) return { ready: false, days };
  return { ready: true, days, kg: p.startWeightKg - kcal / KCAL_PER_KG, perWeekKg: (kcal / days) * 7 / KCAL_PER_KG };
}

// Weight steps worth marking: every 5 lb (or 2 kg) down from the start, halfway, and the goal.
export function milestoneList(units = S.settings.units) {
  const p = S.profile;
  if (!p?.startWeightKg || p.startWeightKg - p.goalWeightKg < 0.5) return [];
  const step = units === 'imperial' ? 5 : 2;
  const start = toDisplayWeight(p.startWeightKg, units), goal = toDisplayWeight(p.goalWeightKg, units);
  const out = [];
  for (let v = Math.ceil(start / step - 1e-6) * step - step; v > goal + 0.5; v -= step) if (v < start - 0.4) out.push({ id: `w${v}`, kg: fromDisplayWeight(v, units), v, kind: 'step' });
  const half = (start + goal) / 2;
  if (!out.some(m => Math.abs(m.v - half) < step * 0.25)) out.push({ id: `half${round(goal, 0)}`, kg: fromDisplayWeight(half, units), v: round(half, 1), kind: 'half' });
  out.push({ id: `goal${round(goal, 0)}`, kg: p.goalWeightKg, v: round(goal, 1), kind: 'goal' });
  return out.sort((a, b) => b.kg - a.kg);
}

// Marks milestones the trend has passed. Returns the newest one passed just now, or null. The first time this runs
// for someone with history it fills in past ones quietly, with the dates their trend crossed them.
export function noteMilestones(today = todayKey()) {
  const list = milestoneList();
  if (!list.length || !S.weights.length) return null;
  const done = S.meta.milestones || {};
  const first = !S.meta.milestones;
  const series = weightSeries().filter(s => s.date >= S.profile.startDate);
  const next = { ...done };
  let fresh = null;
  for (const m of list) {
    if (next[m.id]) continue;
    const hit = series.find(s => s.trend <= m.kg);
    if (!hit) continue;
    next[m.id] = hit.date;
    if (!first && daysBetween(hit.date, today) <= 3) fresh = m;
  }
  if (first || Object.keys(next).length !== Object.keys(done).length) saveMeta({ milestones: next });
  return fresh;
}

export function finishState(today = todayKey()) {
  const p = S.profile;
  const est = intakeEstimate(today);
  const proj = projection(today);
  const kg = est?.ready ? est.kg : latestTrendKg();
  const span = p.startWeightKg - p.goalWeightKg;
  const pct = span > 0.2 ? Math.max(0, Math.min(1, (p.startWeightKg - kg) / span)) : 0;
  const fit = trendFit(addDays(today, -27), today);
  const planPerDay = Math.max(0, p.tdee - p.targets.kcal) / KCAL_PER_KG; // what your calories are set to do
  const out = { kg, pct, reached: proj.reached, toGo: Math.max(0, kg - p.goalWeightKg), date: proj.date, basis: proj.basis, est, fit };

  if (proj.reached) out.status = { text: 'At your goal', tone: 'good' };
  else if (onBreak(p, today)) out.status = { text: 'Maintenance break', tone: 'info' };
  else if (proj.basis === 'plateau') out.status = { text: `Flat for ${proj.plateau.weeks} weeks`, tone: 'warn', sheet: 'plateau' };
  else if (est) {
    const rate = est.ready ? est.perWeekKg / 7 : 0;
    out.status = est.ready ? { text: 'Estimated from your food log', tone: 'info' } : { text: 'Just getting started', tone: 'info' };
    if (est.ready) out.date = rate > 0.01 ? addDays(today, Math.ceil(out.toGo / rate)) : null;
  } else if (!fit) out.status = { text: 'Early estimate', tone: 'info' };
  else if (proj.gaining) { out.status = { text: 'Drifting up', tone: 'warn' }; out.date = null; }
  else {
    const ratio = planPerDay > 0 ? -fit.slope / planPerDay : 1;
    out.status = ratio < 0.7 ? { text: 'Slower than planned', tone: 'warn' } : ratio > 1.4 ? { text: 'Faster than planned', tone: 'info' } : { text: 'On track', tone: 'good' };
  }
  // The range: how far the date moves if the true pace is a bit faster or slower than measured (80%).
  if (out.date && proj.basis === 'trend' && fit && fit.n >= 8 && Number.isFinite(fit.se)) {
    const days = daysBetween(today, out.date), rate = -fit.slope;
    const fast = rate + 1.28 * fit.se, slow = rate - 1.28 * fit.se;
    if (rate > 0 && slow > rate * 0.35) {
      out.from = addDays(today, Math.round((days * rate) / fast));
      out.to = addDays(today, Math.round((days * rate) / slow));
      if (daysBetween(out.from, out.to) < 6) { delete out.from; delete out.to; }
    }
  }
  // How the date moved since the last check-in; a few days either way is noise.
  const before = [...(S.meta.checkIns || [])].reverse().find(r => r.finish && r.goalKg === p.goalWeightKg)?.finish;
  if (before && out.date && !est) {
    const moved = daysBetween(before, out.date);
    if (Math.abs(moved) >= 4) out.moved = moved;
  }
  const done = S.meta.milestones || {};
  out.milestones = milestoneList().map(m => ({ ...m, date: done[m.id] || null, at: span > 0.2 ? (p.startWeightKg - m.kg) / span : 1 }));
  out.next = out.milestones.find(m => !m.date && m.kg < kg);
  if (out.next && out.date && out.toGo > 0.1) out.next.around = addDays(today, Math.max(1, Math.round(daysBetween(today, out.date) * (kg - out.next.kg) / out.toGo)));
  return out;
}
