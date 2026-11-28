// When you eat: "eaten at" times for entries, and honest patterns built only from times we trust.
// Pure logic (no DOM). Times are minutes after local midnight of the entry's `date`; after-midnight
// eating stays on the same day, up to 1680 (4 AM the next morning).
import { S } from './store.js';
import { mealForTime, dateKey, parseKey, addDays, todayKey, hash, fmtInt } from './util.js';

export const MAX_AT = 1680;
export const MIN_DAYS = 7; // qualified days before anything is shown
export const LOOKBACK = 28;
export const LATE_AT = 21 * 60; // 9 PM
export const BITE_KCAL = 25; // smaller items (a coffee, gum) don't open or close the eating window
export const SITTING_MIN = 60;
const CONFIDENT = new Set(['live', 'set', 'backfill']);
const FALLBACK = { breakfast: 8 * 60, lunch: 12 * 60 + 30, dinner: 19 * 60, snacks: 15 * 60 + 30 };

// ---------- small helpers ----------
export const isConfident = e => !!e && Number.isFinite(e.at) && CONFIDENT.has(e.atSrc);
const hasAt = e => !!e && Number.isFinite(e.at);
const kcalOf = e => e?.n?.kcal || 0;
const clampAt = m => Math.max(0, Math.min(MAX_AT, Math.round(m)));
const round5 = m => Math.round(m / 5) * 5;
export function median(a) {
  if (!a.length) return null;
  const s = [...a].sort((x, y) => x - y);
  const m = s.length >> 1;
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
}
const avg = a => (a.length ? a.reduce((s, x) => s + x, 0) / a.length : null);
const mad = a => {
  const m = median(a);
  return m == null ? null : median(a.map(x => Math.abs(x - m)));
};
const isWeekend = date => [0, 6].includes(parseKey(date).getDay());

// Minutes after midnight of `date` for a moment, or null when it's outside that day (+ the after-midnight tail).
export function minutesOn(date, d) {
  const t = d instanceof Date ? d : new Date(d);
  const k = dateKey(t);
  const m = t.getHours() * 60 + t.getMinutes() + t.getSeconds() / 60;
  if (k === date) return m;
  if (k === addDays(date, 1) && m + 1440 < MAX_AT) return m + 1440;
  return null;
}

function groupByDate(entries) {
  const m = new Map();
  for (const e of entries) {
    let l = m.get(e.date);
    if (!l) m.set(e.date, (l = []));
    l.push(e);
  }
  return m;
}

// ---------- formatting ----------
let fmt;
let h12;
function formatter() {
  if (!fmt) {
    fmt = new Intl.DateTimeFormat(undefined, { hour: 'numeric', minute: '2-digit' });
    const hc = fmt.resolvedOptions().hourCycle;
    h12 = hc ? hc === 'h12' || hc === 'h11' : /[AP]M|am|pm/i.test(fmt.format(new Date(2000, 0, 1, 15)));
  }
  return fmt;
}
export const uses12h = () => (formatter(), h12);
// "12:40 PM" (or "12:40" where the phone uses a 24-hour clock).
export function fmtTime(at) {
  if (!Number.isFinite(at)) return '';
  const m = ((Math.round(at) % 1440) + 1440) % 1440;
  return formatter().format(new Date(2000, 0, 1, Math.floor(m / 60), m % 60));
}
// Compact axis label for an hour 0–47: "6a", "12p" — or "06", "18".
export function fmtHour(h) {
  h = ((h % 24) + 24) % 24;
  if (!uses12h()) return String(h).padStart(2, '0');
  return `${h % 12 || 12}${h < 12 ? 'a' : 'p'}`;
}
// "6 PM" style for sentences.
export function fmtHourLong(h) {
  h = ((h % 24) + 24) % 24;
  if (!uses12h()) return `${String(h).padStart(2, '0')}:00`;
  return `${h % 12 || 12} ${h < 12 ? 'AM' : 'PM'}`;
}
// 705 → "11¾ h", 50 → "50 min"
export function fmtDur(mins) {
  if (!Number.isFinite(mins)) return '—';
  mins = Math.abs(mins);
  if (mins < 55) return `${Math.round(mins / 5) * 5} min`;
  const q = Math.round(mins / 15);
  const whole = Math.floor(q / 4), part = ['', '¼', '½', '¾'][q % 4];
  return `${whole || ''}${part || (whole ? '' : '0')} h`;
}
// Span label for a range of hours: "6–8 PM" / "18–20"
export function fmtSpan(h1, h2) {
  if (!uses12h()) return `${fmtHourLong(h1)}–${fmtHourLong(h2)}`;
  const a = ((h1 % 24) + 24) % 24, b = ((h2 % 24) + 24) % 24;
  const sameHalf = (a < 12) === (b < 12) && b !== 0;
  return sameHalf ? `${a % 12 || 12}–${fmtHourLong(b)}` : `${fmtHourLong(a)}–${fmtHourLong(b)}`;
}

// ---------- typical times ----------
// Median of confident times for a slot over the last 28 days (main meals: the day's first item in that slot).
export function typicalTime(meal, { entries = S.entries, today = todayKey() } = {}) {
  const from = addDays(today, -(LOOKBACK - 1));
  const perDay = new Map();
  const all = [];
  for (const e of entries) {
    if (e.meal !== meal || !isConfident(e) || e.date < from || e.date > today) continue;
    if (meal === 'snacks') all.push(e.at);
    else perDay.set(e.date, Math.min(perDay.get(e.date) ?? Infinity, e.at));
  }
  const xs = meal === 'snacks' ? all : [...perDay.values()];
  if (xs.length < 3) return FALLBACK[meal] ?? FALLBACK.snacks;
  return round5(median(xs));
}

// ---------- defaults for a new entry ----------
// today + this slot (or snacks) → now ('live'), joined to a sitting logged in the last hour;
// today, another slot → that slot's typical time, never later than now ('est'); other days → typical ('est').
export function defaultAt({ date, meal, now = new Date(), entries = S.entries } = {}) {
  const nowMin = minutesOn(date, now);
  const live = nowMin != null && nowMin < MAX_AT && (meal === 'snacks' || mealForTime(now) === meal);
  if (live) {
    const t = now.getTime();
    let best = null;
    for (const e of entries) {
      if (e.date !== date || e.meal !== meal || e.atSrc !== 'live' || !hasAt(e)) continue;
      const fresh = e.createdAt && t - e.createdAt >= 0 && t - e.createdAt <= SITTING_MIN * 60000;
      const near = nowMin - e.at >= 0 && nowMin - e.at <= SITTING_MIN;
      if ((fresh || near) && (!best || (e.createdAt || 0) > (best.createdAt || 0))) best = e;
    }
    return { at: best ? best.at : clampAt(nowMin), atSrc: 'live' };
  }
  const typ = typicalTime(meal, { entries, today: dateKey(now) });
  if (nowMin != null) return { at: clampAt(Math.min(typ, nowMin)), atSrc: 'est' };
  return { at: clampAt(typ), atSrc: 'est' };
}

// ---------- backfill for entries logged before 4.0 ----------
// Bulk inserts (copy yesterday, saved meals, AI meals) get consecutive createdAt ms; 3+ in a row only count
// when the slot itself matches the clock.
export function backfillTimes(entries = S.entries) {
  const bulk = new Set();
  const byTime = entries.filter(e => Number.isFinite(e.createdAt)).sort((a, b) => a.createdAt - b.createdAt);
  for (let i = 0; i < byTime.length;) {
    let j = i + 1;
    while (j < byTime.length && byTime[j].createdAt - byTime[j - 1].createdAt <= 1) j++;
    if (j - i >= 3) for (let k = i; k < j; k++) bulk.add(byTime[k].id);
    i = j;
  }
  const out = [];
  for (const e of entries) {
    if (hasAt(e) || !Number.isFinite(e.createdAt) || !e.date) continue;
    const c = new Date(e.createdAt);
    const m = minutesOn(e.date, c);
    if (m == null || m >= MAX_AT) continue;
    const slot = mealForTime(c);
    let ok;
    if (bulk.has(e.id)) ok = slot === e.meal;
    else {
      // People log a little after eating: allow an hour back and half an hour forward.
      ok = e.meal === 'snacks' || slot === e.meal
        || mealForTime(new Date(e.createdAt - 60 * 60000)) === e.meal
        || mealForTime(new Date(e.createdAt + 30 * 60000)) === e.meal;
    }
    // Snacks are often caught up later in the evening, so their old times are only a guess.
    if (ok) out.push({ id: e.id, at: clampAt(m), atSrc: e.meal === 'snacks' ? 'est' : 'backfill' });
  }
  return out;
}

// ---------- the 28-day picture ----------
function latestWeightKg() {
  const w = S.weights?.[S.weights.length - 1]?.kg;
  return w || S.profile?.startWeightKg || null;
}

// One day's timing record.
function dayRecord(date, list) {
  const total = list.reduce((s, e) => s + kcalOf(e), 0);
  const timed = list.filter(isConfident).sort((a, b) => a.at - b.at);
  const timedKcal = timed.reduce((s, e) => s + kcalOf(e), 0);
  const bites = timed.filter(e => kcalOf(e) >= BITE_KCAL);
  const first = bites.length ? bites[0].at : null;
  const last = bites.length ? bites[bites.length - 1].at : null;
  return { date, list, total, timed, timedKcal, bites, first, last, weekend: isWeekend(date) };
}

// Group a day's timed entries into eating occasions (everything within an hour of the occasion's start).
export function occasions(timed) {
  const out = [];
  for (const e of timed) {
    const o = out[out.length - 1];
    if (o && e.at - o.start <= SITTING_MIN) {
      o.items.push(e);
      o.p += e.n?.p || 0;
      o.kcal += kcalOf(e);
      o.end = e.at;
    } else out.push({ start: e.at, end: e.at, items: [e], p: e.n?.p || 0, kcal: kcalOf(e) });
  }
  return out;
}

export function timingStats({
  entries = S.entries, today = todayKey(), weightKg = latestWeightKg(),
  targetKcal = S.profile?.targets?.kcal, dayStatus = S.meta?.dayStatus || {},
} = {}) {
  const byDate = groupByDate(entries);
  const dates = [];
  for (let i = LOOKBACK; i >= 1; i--) dates.push(addDays(today, -i)); // 28 full days before today
  const records = dates.map(d => dayRecord(d, byDate.get(d) || []));
  const qualified = records.filter(r => dayStatus[r.date] !== 'partial' && r.timed.length >= 2 && r.total > 0
    && r.timedKcal >= 0.7 * r.total && r.bites.length >= 1);
  const qset = new Set(qualified.map(r => r.date));
  const n = qualified.length;

  // Strip: the last 28 days including today, so today's bar can be highlighted.
  const stripDates = [];
  for (let i = LOOKBACK - 1; i >= 0; i--) stripDates.push(addDays(today, -i));
  const strip = stripDates.map(d => {
    const r = d === today ? dayRecord(d, byDate.get(d) || []) : records.find(x => x.date === d);
    return { date: d, first: r.first, last: r.last, today: d === today, qualified: qset.has(d) };
  });

  const base = { ok: n >= MIN_DAYS, days: n, need: MIN_DAYS, lookback: LOOKBACK, strip, today };
  if (!n) return base;

  // Eating window
  const windows = qualified.map(r => ({ date: r.date, mins: r.last - r.first, first: r.first, last: r.last }));
  const wm = windows.map(w => w.mins);
  const window = {
    n, median: round5(median(wm)), min: Math.min(...wm), max: Math.max(...wm),
    first: round5(median(windows.map(w => w.first))), last: round5(median(windows.map(w => w.last))), days: windows,
  };

  // Typical time per slot ± spread (main meals: first item in the slot that day)
  const slots = {};
  for (const meal of ['breakfast', 'lunch', 'dinner', 'snacks']) {
    const xs = [];
    for (const r of qualified) {
      const ts = r.timed.filter(e => e.meal === meal && kcalOf(e) >= BITE_KCAL).map(e => e.at);
      if (!ts.length) continue;
      if (meal === 'snacks') xs.push(...ts);
      else xs.push(Math.min(...ts));
    }
    slots[meal] = { n: xs.length, at: xs.length ? round5(median(xs)) : null, spread: xs.length >= 3 ? round5(mad(xs)) : null };
  }

  // Calories by hour (24) and by 2-hour bins (12), average per qualified day, split weekday/weekend
  const hourly = Array(24).fill(0), bins = { all: Array(12).fill(0), weekday: Array(12).fill(0), weekend: Array(12).fill(0) };
  let nWd = 0, nWe = 0, lateKcal = 0, timedKcal = 0;
  for (const r of qualified) {
    r.weekend ? nWe++ : nWd++;
    for (const e of r.timed) {
      const h = Math.floor((e.at % 1440) / 60), k = kcalOf(e);
      hourly[h] += k;
      bins.all[h >> 1] += k;
      bins[r.weekend ? 'weekend' : 'weekday'][h >> 1] += k;
      timedKcal += k;
      if (e.at >= LATE_AT) lateKcal += k;
    }
  }
  for (let i = 0; i < 24; i++) hourly[i] /= n;
  for (let i = 0; i < 12; i++) {
    bins.all[i] /= n;
    bins.weekday[i] = nWd ? bins.weekday[i] / nWd : 0;
    bins.weekend[i] = nWe ? bins.weekend[i] / nWe : 0;
  }
  bins.nWeekday = nWd;
  bins.nWeekend = nWe;
  // Busiest 2-hour stretch (any start hour)
  let peak = { start: 0, share: 0, kcal: 0 };
  const dayKcal = hourly.reduce((s, x) => s + x, 0);
  for (let h = 0; h < 24; h++) {
    const k = hourly[h] + hourly[(h + 1) % 24];
    if (k > peak.kcal) peak = { start: h, kcal: k, share: dayKcal ? k / dayKcal : 0 };
  }
  const late = { share: timedKcal ? lateKcal / timedKcal : 0, kcalPerDay: lateKcal / n, n };

  // Overnight fast: last bite of a qualified day → first bite of the next qualified day
  const fasts = [];
  for (const r of qualified) {
    const next = qualified.find(x => x.date === addDays(r.date, 1));
    if (next) fasts.push({ date: r.date, mins: 1440 + next.first - r.last });
  }
  const fast = fasts.length
    ? { n: fasts.length, avg: avg(fasts.map(f => f.mins)), longest: fasts.reduce((a, b) => (b.mins > a.mins ? b : a)) }
    : { n: 0, avg: null, longest: null };

  // Weekend shift
  const wd = qualified.filter(r => !r.weekend), we = qualified.filter(r => r.weekend);
  const weekend = { nWeekday: wd.length, nWeekend: we.length, ok: wd.length >= 3 && we.length >= 2 };
  if (weekend.ok) {
    weekend.firstWeekday = median(wd.map(r => r.first));
    weekend.firstWeekend = median(we.map(r => r.first));
    weekend.lastWeekday = median(wd.map(r => r.last));
    weekend.lastWeekend = median(we.map(r => r.last));
    weekend.firstShift = weekend.firstWeekend - weekend.firstWeekday;
    weekend.lastShift = weekend.lastWeekend - weekend.lastWeekday;
  }

  // Protein feedings
  const threshold = weightKg ? Math.max(15, Math.round((0.4 * weightKg) / 5) * 5) : 30;
  const pdays = qualified.map(r => {
    const occ = occasions(r.timed);
    const lastO = occ[occ.length - 1];
    return { date: r.date, count: occ.filter(o => o.p >= threshold).length, occasions: occ.length, lastP: lastO ? lastO.p : 0, lastAt: lastO?.start ?? null };
  });
  const protein = {
    n, threshold, avg: avg(pdays.map(d => d.count)), days: pdays,
    lastAvg: avg(pdays.map(d => d.lastP)), lastHit: pdays.filter(d => d.lastP >= threshold).length,
  };

  // Late caffeine (any confident time in the window, not just full days)
  const from = dates[0];
  const caf = new Map();
  const cafDays = new Set();
  for (const e of entries) {
    // Only times recorded as eaten (not reconstructed): a late catch-up log mustn't read as late caffeine.
    if (e.date < from || e.date >= today || !(e.atSrc === 'live' || e.atSrc === 'set') || !(e.n?.caffeine > 0)) continue;
    cafDays.add(e.date);
    if (e.at < 14 * 60) continue;
    const d = caf.get(e.date) || { date: e.date, mg: 0, latest: 0 };
    d.mg += e.n.caffeine;
    d.latest = Math.max(d.latest, e.at);
    caf.set(e.date, d);
  }
  const cdays = [...caf.values()];
  const caffeine = {
    nDays: cafDays.size, lateDays: cdays.length,
    avgMg: cdays.length ? avg(cdays.map(d => d.mg)) : 0,
    latest: cdays.length ? round5(median(cdays.map(d => d.latest))) : null,
  };

  // Timing vs outcomes (pattern, not proof)
  const lateDays = qualified.filter(r => r.timed.filter(e => e.at >= LATE_AT).reduce((s, e) => s + kcalOf(e), 0) >= 150);
  const lateSet = new Set(lateDays.map(r => r.date));
  const otherDays = qualified.filter(r => !lateSet.has(r.date));
  const lateVs = { nLate: lateDays.length, nOther: otherDays.length, ok: lateDays.length >= 5 && otherDays.length >= 5 };
  if (lateVs.ok) {
    lateVs.lateAvg = avg(lateDays.map(r => r.total));
    lateVs.otherAvg = avg(otherDays.map(r => r.total));
    lateVs.diff = lateVs.lateAvg - lateVs.otherAvg;
  }
  const excess = { ok: false, nOver: 0, nOn: 0 };
  if (targetKcal > 0) {
    const over = qualified.filter(r => r.total > targetKcal * 1.1);
    const on = qualified.filter(r => Math.abs(r.total - targetKcal) <= targetKcal * 0.1);
    excess.nOver = over.length;
    excess.nOn = on.length;
    if (over.length >= 3 && on.length >= 3) {
      const blocks = rs => {
        const b = Array(8).fill(0);
        for (const r of rs) for (const e of r.timed) b[Math.floor((e.at % 1440) / 180)] += kcalOf(e);
        return b.map(x => x / rs.length);
      };
      const bo = blocks(over), bn = blocks(on);
      const diffs = bo.map((x, i) => x - bn[i]);
      const i = diffs.indexOf(Math.max(...diffs));
      const totalExtra = diffs.filter(x => x > 0).reduce((s, x) => s + x, 0);
      excess.ok = diffs[i] > 0;
      Object.assign(excess, { block: [i * 180, i * 180 + 180], extra: diffs[i], share: totalExtra ? diffs[i] / totalExtra : 0, overBlocks: bo, onBlocks: bn });
    }
  }

  return { ...base, window, slots, hourly, bins, peak, late, fast, weekend, protein, caffeine, outcomes: { late: lateVs, excess } };
}

// ---------- insight-card candidates ----------
const plural = (k, w) => `${k} ${w}${k === 1 ? '' : 's'}`;
const pick = (seed, id, options) => options[hash(seed + ':' + id) % options.length];
const signed = m => `${m >= 0 ? '+' : '−'}${fmtDur(Math.abs(m))}`;

export function timingCards(opts = {}) {
  const st = opts.stats || timingStats(opts);
  if (!st.ok) return [];
  const seed = opts.today || st.today;
  const basis = `based on ${st.days} days`;
  const out = [];
  const say = (id, list) => pick(seed, id, list);
  const card = c => out.push({ topic: 'timing', tone: 'info', basis, ...c, score: Math.max(0, Math.min(1, c.score)) });

  // 1. Eating window strip
  const w = st.window;
  const spreadW = w.max - w.min;
  card({
    id: 'timing-window', kind: 'range',
    title: say('window-t', ['Your eating window', 'First bite to last', 'Your eating day']),
    value: fmtDur(w.median),
    sub: say('window-s', [
      `Usually ${fmtTime(w.first)} to ${fmtTime(w.last)}.`,
      `Most days run from about ${fmtTime(w.first)} to ${fmtTime(w.last)}.`,
      `Typical day: first bite ${fmtTime(w.first)}, last ${fmtTime(w.last)}. Range ${fmtDur(w.min)}–${fmtDur(w.max)}.`,
    ]),
    data: { days: st.strip, median: w.median, first: w.first, last: w.last, axis: [240, MAX_AT] },
    score: 0.42 + (spreadW > 240 ? 0.08 : 0),
  });

  // 2. Calories around the clock
  const pk = st.peak;
  if (pk.kcal > 0) {
    card({
      id: 'timing-clock', kind: 'clock',
      title: say('clock-t', ['When your calories land', 'Your busiest hours', 'Calories by the clock']),
      value: fmtSpan(pk.start, pk.start + 2),
      sub: say('clock-s', [
        `About ${Math.round(pk.share * 100)}% of your calories land between ${fmtHourLong(pk.start)} and ${fmtHourLong(pk.start + 2)}.`,
        `${fmtSpan(pk.start, pk.start + 2)} is your biggest stretch: about ${fmtInt(pk.kcal)} kcal on a typical day.`,
        `Your heaviest two hours: ${fmtSpan(pk.start, pk.start + 2)}, roughly ${Math.round(pk.share * 100)}% of the day.`,
      ]),
      data: { hourly: st.hourly.map(Math.round), peak: [pk.start, pk.start + 2] },
      score: 0.35 + Math.min(0.2, Math.max(0, pk.share - 0.25)),
    });
  }

  // 3. Late eating vs totals
  const lv = st.outcomes.late;
  if (lv.ok) {
    const d = Math.round(lv.diff / 10) * 10;
    const big = d >= 150;
    card({
      id: 'timing-late-compare', kind: 'compare', topic: 'calories', tone: big ? 'info' : d <= -100 ? 'info' : 'good',
      title: say('late-t', ['Late-eating days', 'After 9 PM and your totals', 'Evenings and your totals']),
      value: `${d >= 0 ? '+' : '−'}${fmtInt(Math.abs(d))} kcal`,
      sub: big ? say('late-s1', [
        `Days with 150+ kcal after 9 PM averaged ${fmtInt(lv.lateAvg)} kcal, vs ${fmtInt(lv.otherAvg)} on other days. Pattern, not proof.`,
        `When you eat after 9 PM, the day tends to land ${fmtInt(d)} kcal higher. Pattern, not proof.`,
      ]) : say('late-s2', [
        `Late days (${fmtInt(lv.lateAvg)} kcal) and other days (${fmtInt(lv.otherAvg)}) end up close. Pattern, not proof.`,
        `Eating after 9 PM doesn't seem to push your totals up much. Pattern, not proof.`,
      ]),
      data: { a: { label: '150+ kcal after 9 PM', value: Math.round(lv.lateAvg), n: lv.nLate }, b: { label: 'Other days', value: Math.round(lv.otherAvg), n: lv.nOther }, unit: 'kcal' },
      basis: `${lv.nLate} vs ${lv.nOther} days`,
      score: 0.4 + Math.min(0.4, Math.abs(d) / 1000),
    });
  }

  // 4. Where the extra lands on over-target days
  const ex = st.outcomes.excess;
  if (ex.ok && ex.extra >= 100) {
    const [a, b] = ex.block.map(m => m / 60);
    card({
      id: 'timing-excess', kind: 'compare', topic: 'calories', tone: 'info',
      title: say('ex-t', ['Where the extra lands', 'On over-target days', 'The over-target stretch']),
      value: fmtSpan(a, b),
      sub: say('ex-s', [
        `On days over target, ${fmtSpan(a, b)} carries about ${fmtInt(ex.extra)} kcal more than on on-target days. Pattern, not proof.`,
        `Most of the difference on over-target days comes ${fmtSpan(a, b)} (+${fmtInt(ex.extra)} kcal). Pattern, not proof.`,
      ]),
      data: { a: { label: 'Over-target days', value: Math.round(ex.overBlocks[ex.block[0] / 180]), n: ex.nOver }, b: { label: 'On-target days', value: Math.round(ex.onBlocks[ex.block[0] / 180]), n: ex.nOn }, unit: 'kcal', block: ex.block },
      basis: `${ex.nOver} vs ${ex.nOn} days`,
      score: 0.5 + Math.min(0.3, ex.extra / 1500),
    });
  }

  // 5. Protein feedings
  const pr = st.protein;
  const recent = pr.days.slice(-14);
  card({
    id: 'timing-protein', kind: 'dots', topic: 'protein', tone: pr.avg >= 3 ? 'good' : 'info',
    title: say('p-t', ['Protein feedings', 'Protein through the day', 'Protein-rich meals']),
    value: `${(Math.round(pr.avg * 10) / 10).toFixed(1)} a day`,
    unit: '',
    sub: pr.avg >= 3 ? say('p-s1', [
      `Meals with ${pr.threshold} g+ protein. Spread like this, each one counts toward muscle.`,
      `You hit ${pr.threshold} g+ protein about ${Math.round(pr.avg)} times a day. Nicely spread.`,
    ]) : say('p-s2', [
      `Meals with ${pr.threshold} g+ protein. Three or four spread through the day suits lifting well.`,
      `${pr.threshold} g+ protein lands about ${(Math.round(pr.avg * 10) / 10).toFixed(1)} times a day. One more protein-rich meal or snack would spread it out.`,
    ]),
    data: { days: recent.map(d => ({ date: d.date, count: d.count })), threshold: pr.threshold, goal: 3 },
    score: 0.45 + (pr.avg < 2 ? 0.2 : 0),
  });

  // 6. Protein late in the day (a protein snack before bed is a good thing)
  if (pr.lastAvg != null) {
    const good = pr.lastHit >= Math.ceil(pr.n / 2);
    card({
      id: 'timing-bedtime-protein', kind: good ? 'stat' : 'tip', topic: 'protein', tone: good ? 'good' : 'info',
      title: say('bp-t', good ? ['Protein to close the day', 'Your last meal'] : ['A protein snack before bed', 'Ending the day with protein']),
      value: `${Math.round(pr.lastAvg)} g`,
      sub: good ? say('bp-s1', [
        `Your last meal or snack brings about ${Math.round(pr.lastAvg)} g protein, ${pr.threshold} g+ on ${pr.lastHit} of ${pr.n} days. Good fuel for overnight recovery.`,
        `On ${pr.lastHit} of ${pr.n} days you finish with ${pr.threshold} g+ protein. That helps muscle repair while you sleep.`,
      ]) : say('bp-s2', [
        `Your last bite averages ${Math.round(pr.lastAvg)} g protein. Greek yogurt, cottage cheese or a shake before bed is an easy add.`,
        `Ending with ${pr.threshold} g+ protein (yogurt, cottage cheese, a shake) supports recovery overnight. You're at about ${Math.round(pr.lastAvg)} g now.`,
      ]),
      score: good ? 0.3 : 0.42,
    });
  }

  // 7. Overnight break (neutral; never praised or pushed)
  const f = st.fast;
  if (f.n >= 3) {
    card({
      id: 'timing-overnight', kind: 'stat',
      title: say('f-t', ['Overnight break', 'Last bite to first', 'Between dinner and breakfast']),
      value: fmtDur(f.avg),
      sub: say('f-s', [
        `Average from your last bite to the next day's first. Longest: ${fmtDur(f.longest.mins)}.`,
        `That's your usual overnight gap, from ${fmtTime(st.window.last)} to about ${fmtTime(st.window.first)}.`,
      ]),
      data: { avg: Math.round(f.avg), longest: f.longest },
      basis: `${f.n} nights`,
      score: 0.22,
    });
  }

  // 8. Weekend vs weekday
  const wk = st.weekend;
  if (wk.ok && (Math.abs(wk.firstShift) >= 30 || Math.abs(wk.lastShift) >= 30)) {
    const lab = i => fmtHour(i * 2);
    card({
      id: 'timing-weekend', kind: 'bars',
      title: say('wk-t', ['Weekends shift your day', 'Weekday vs weekend', 'Your weekend rhythm']),
      value: Math.abs(wk.firstShift) >= Math.abs(wk.lastShift) ? `${signed(wk.firstShift)} first bite` : `${signed(wk.lastShift)} last bite`,
      sub: say('wk-s', [
        `Weekends: first bite ~${fmtTime(wk.firstWeekend)} (weekdays ${fmtTime(wk.firstWeekday)}), last ~${fmtTime(wk.lastWeekend)} (weekdays ${fmtTime(wk.lastWeekday)}).`,
        `On weekends you start ${fmtDur(Math.abs(wk.firstShift))} ${wk.firstShift >= 0 ? 'later' : 'earlier'} and finish ${fmtDur(Math.abs(wk.lastShift))} ${wk.lastShift >= 0 ? 'later' : 'earlier'}.`,
      ]),
      data: {
        bars: st.bins.weekday.map((v, i) => ({ label: lab(i), value: Math.round(v), value2: Math.round(st.bins.weekend[i]) })),
        legend: ['Weekdays', 'Weekends'], shift: { first: wk.firstShift, last: wk.lastShift },
      },
      basis: `${wk.nWeekday} weekdays, ${wk.nWeekend} weekend days`,
      score: 0.3 + Math.min(0.25, Math.max(Math.abs(wk.firstShift), Math.abs(wk.lastShift)) / 480),
    });
  }

  // 9. Share after 9 PM
  if (st.late.share >= 0.1) {
    card({
      id: 'timing-late-share', kind: 'ring', topic: 'timing',
      title: say('ls-t', ['After 9 PM', 'Late calories', 'The late stretch']),
      value: `${Math.round(st.late.share * 100)}%`,
      sub: say('ls-s', [
        `About ${fmtInt(st.late.kcalPerDay)} kcal a day lands after 9 PM.`,
        `${Math.round(st.late.share * 100)}% of your calories come after 9 PM, about ${fmtInt(st.late.kcalPerDay)} kcal a day.`,
      ]),
      data: { value: st.late.share },
      score: 0.25 + Math.min(0.3, st.late.share),
    });
  }

  // 10. Late caffeine
  const cf = st.caffeine;
  if (cf.lateDays >= 3) {
    card({
      id: 'timing-late-caffeine', kind: 'tip', topic: 'sleep',
      title: say('c-t', ['Afternoon caffeine', 'Caffeine after 2 PM', 'Late coffee check']),
      value: plural(cf.lateDays, 'day'),
      sub: say('c-s', [
        `Caffeine after 2 PM on ${cf.lateDays} days, latest around ${fmtTime(cf.latest)}. It can linger 5–6 hours, so an earlier cutoff is an easy sleep experiment.`,
        `About ${fmtInt(cf.avgMg)} mg after 2 PM on ${cf.lateDays} days. If sleep feels light, try moving the last one earlier.`,
      ]),
      data: { days: cf.lateDays, mg: Math.round(cf.avgMg), latest: cf.latest },
      basis: `${cf.nDays} days with caffeine`,
      score: 0.3 + Math.min(0.3, cf.lateDays / 40) + (cf.latest >= 16 * 60 ? 0.1 : 0),
    });
  }

  // 11. Most regular meal
  const regular = ['breakfast', 'lunch', 'dinner']
    .map(m => ({ m, ...st.slots[m] }))
    .filter(s => s.n >= 5 && s.spread != null)
    .sort((a, b) => a.spread - b.spread)[0];
  if (regular) {
    const label = { breakfast: 'Breakfast', lunch: 'Lunch', dinner: 'Dinner' }[regular.m];
    card({
      id: 'timing-rhythm', kind: 'record', tone: 'good',
      title: say('r-t', ['Your steadiest meal', 'Like clockwork', 'Your meal rhythm']),
      value: fmtTime(regular.at),
      sub: say('r-s', [
        `${label} usually lands within ${regular.spread || 5} min of ${fmtTime(regular.at)}.`,
        `${label} is your most regular meal: about ${fmtTime(regular.at)}, give or take ${regular.spread || 5} min.`,
      ]),
      data: { slots: st.slots, meal: regular.m },
      basis: `${regular.n} days`,
      score: 0.2 + (regular.spread <= 20 ? 0.1 : 0),
    });
  }

  return out.sort((a, b) => b.score - a.score);
}
