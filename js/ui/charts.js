// Tally chart kit. Small SVG charts drawn at real pixel size (ResizeObserver), so text is always 11px and
// lines are always 2.5px, whatever the phone. Colors come from theme tokens (css/progress.css).
//
//   WeightChart({ range })            weigh-in dots + smoothed trend, goal line, press-and-drag to scrub
//   EnergyChart({ days })             daily intake bars vs target (and burn when known), plain-language sum
//   MacroHistory({ days, metric })    calories or protein bars with a 7-day average line
//   Spark({ values }) · MiniBars({ values, target })   tiny pieces for cards
//   GhostChart({ kind, text })        empty state: a faint chart with one line of text
import { html, useState, useEffect, useLayoutEffect, useRef, useMemo } from '../preact.js';
import { S } from '../store.js';
import { dailyTotals, rolling, weeklyRollup, weightWindow, burnOn, niceTicks, rangeStats, PROTEIN_HIT } from '../history.js';
import { toDisplayWeight, wUnit, shortDate, parseKey, fmtInt, round, clamp, todayKey, addDays, daysBetween } from '../util.js';

// ---------- plumbing ----------
let gid = 0;
function useId() {
  const r = useRef(null);
  if (r.current == null) r.current = 'ck' + ++gid;
  return r.current;
}

// How far along the box the pointer is. When Keep upright has turned the page, the screen's axes are swapped.
function localX(e, el) {
  const r = el.getBoundingClientRect();
  const c = document.documentElement.classList;
  if (c.contains('upright-l')) return r.bottom - e.clientY;
  if (c.contains('upright-r')) return e.clientY - r.top;
  return e.clientX - r.left;
}

// Real width of the chart box, kept current as it resizes.
function useWidth() {
  const ref = useRef(null);
  const [w, setW] = useState(0);
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    const read = () => {
      const v = Math.floor(el.clientWidth);
      if (v > 0) setW(p => (p === v ? p : v));
    };
    read();
    if (typeof ResizeObserver === 'undefined') {
      addEventListener('resize', read);
      return () => removeEventListener('resize', read);
    }
    const ro = new ResizeObserver(read);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  return [ref, w];
}

const f1 = n => n.toFixed(1);
const decimals = step => (String(Number(step.toPrecision(6))).split('.')[1] || '').length;
const fmtTick = (v, step) => v.toLocaleString(undefined, { minimumFractionDigits: decimals(step), maximumFractionDigits: decimals(step) });
const gutter = labels => Math.ceil(Math.max(2, ...labels.map(s => s.length)) * 6.6) + 10;
const weekday = k => parseKey(k).toLocaleDateString(undefined, { weekday: 'short' });
const longDay = k => parseKey(k).toLocaleDateString(undefined, { weekday: 'short', month: 'short', day: 'numeric' });
const linear = (d0, d1, r0, r1) => v => r0 + ((v - d0) / (d1 - d0 || 1)) * (r1 - r0);
const tgt = () => S.profile?.targets || { kcal: 2000, protein: 150 };

// Path through points, broken at nulls: [[x, y|null], ...] → 'M…L…M…'
function linePath(pts) {
  let d = '', pen = false;
  for (const [x, y] of pts) {
    if (y == null) { pen = false; continue; }
    d += (pen ? 'L' : 'M') + f1(x) + ',' + f1(y);
    pen = true;
  }
  return d;
}
// Area under each unbroken run, down to `base`.
function areaPath(pts, base) {
  let d = '', run = [];
  const flush = () => {
    if (run.length > 1) d += 'M' + f1(run[0][0]) + ',' + f1(base) + run.map(([x, y]) => 'L' + f1(x) + ',' + f1(y)).join('') + 'L' + f1(run[run.length - 1][0]) + ',' + f1(base) + 'Z';
    run = [];
  };
  for (const p of pts) (p[1] == null ? flush() : run.push(p));
  flush();
  return d;
}

// Box that measures itself and handles scrubbing (press, drag, mouse hover, arrow keys). Tap only: no swipes.
function Frame({ height, label, tone = '', n = 0, indexAt, draw, tip, className = '' }) {
  const [ref, w] = useWidth();
  const [act, setAct] = useState(null);
  const down = useRef(false);
  const timer = useRef(0);
  useEffect(() => () => clearTimeout(timer.current), []);
  const scrub = n > 0 && !!indexAt && !!tip;
  const at = e => clamp(indexAt(localX(e, ref.current), w), 0, n - 1);
  const on = !scrub ? {} : {
    tabIndex: 0,
    onPointerDown: e => {
      if (e.button > 0) return;
      down.current = true;
      clearTimeout(timer.current);
      try { e.currentTarget.setPointerCapture(e.pointerId); } catch {}
      setAct(at(e));
    },
    onPointerMove: e => { if (down.current || e.pointerType === 'mouse') setAct(at(e)); },
    onPointerUp: () => { down.current = false; }, // the reading stays until you tap elsewhere
    onPointerCancel: () => { down.current = false; setAct(null); }, // the page started scrolling
    onPointerLeave: e => { if (e.pointerType === 'mouse' && !down.current) setAct(null); },
    onKeyDown: e => {
      if (e.key === 'ArrowLeft' || e.key === 'ArrowRight') {
        e.preventDefault();
        setAct(a => clamp((a ?? n) + (e.key === 'ArrowLeft' ? -1 : 1), 0, n - 1));
      } else if (e.key === 'Escape') setAct(null);
    },
    onBlur: () => setAct(null),
  };
  const a = act != null && act < n ? act : null;
  const t = w && a != null ? tip(a, w) : null;
  return html`<div ref=${ref} class=${`ck${tone ? ' tone-' + tone : ''}${scrub ? ' scrub' : ''}${a != null ? ' active' : ''} ${className}`}
    style=${{ height: height + 'px' }} role=${scrub ? 'group' : undefined} aria-label=${scrub ? label + '. Use arrow keys to see each day.' : undefined} ...${on}>
    ${w > 0 && html`<svg class="ck-svg" width=${w} height=${height} viewBox=${`0 0 ${w} ${height}`} role="img" aria-label=${label}>
      ${draw(w, a)}
    </svg>`}
    ${t && html`<div class="ck-tip" role="status" style=${{ left: clamp(t.x, 64, Math.max(64, w - 64)) + 'px' }}>${t.body}</div>`}
  </div>`;
}

// Gridlines with labels in a left gutter. Zero is drawn as the baseline without a label.
const Grid = ({ ticks, step, y, x0, x1 }) => ticks.map(v => html`<g key=${'g' + v}>
  <line class=${'ck-grid' + (v === 0 ? ' base' : '')} x1=${x0} x2=${x1} y1=${f1(y(v))} y2=${f1(y(v))} />
  ${v !== 0 && html`<text class="ck-label" x=${x0 - 8} y=${f1(y(v))} dy="0.35em" text-anchor="end">${fmtTick(v, step)}</text>`}
</g>`);

// Labels under the x axis; edge labels anchor inward so they never clip.
function XLabels({ marks, x0, x1, y }) {
  const seen = new Set();
  return marks.filter(m => !seen.has(m.t) && seen.add(m.t)).map(({ x, t }) => {
    const anchor = x - x0 < 22 ? 'start' : x1 - x < 22 ? 'end' : 'middle';
    const xx = anchor === 'start' ? Math.max(x - 4, x0 - 4) : anchor === 'end' ? Math.min(x + 4, x1 + 4) : x;
    return html`<text key=${'x' + t} class="ck-label" x=${f1(xx)} y=${y} text-anchor=${anchor}>${t}</text>`;
  });
}

// Dashed reference line with a small label at its right end.
// align: 'end' (default) or 'start' when the right end is taken by a latest-value label.
const RefLine = ({ y, x0, x1, text, cls = 'target', below, align = 'end' }) => html`<g class=${'ck-ref ' + cls}>
  <line x1=${x0} x2=${x1} y1=${f1(y)} y2=${f1(y)} />
  ${text && html`<text class="ck-label ref" x=${align === 'start' ? x0 + 2 : x1} y=${f1(below ? y + 13 : y - 5)} text-anchor=${align}>${text}</text>`}
</g>`;

// Latest point: dot r4 with a 2px surface ring, and its value, set just clear of the line on whichever side is nearer.
function LastDot({ x, y, text, top, bottom, pts = [] }) {
  const near = [y, ...pts.filter(p => p[1] != null && p[0] > x - 52).map(p => p[1])];
  const above = Math.min(...near) - 10, below = Math.max(...near) + 18;
  const ty = above < top + 8 || (below < bottom - 2 && below - y < y - above + 4) ? below : above;
  return html`<g class="ck-last">
    <circle cx=${f1(x)} cy=${f1(y)} r="6" class="ring" />
    <circle cx=${f1(x)} cy=${f1(y)} r="4" class="dot" />
    ${text && html`<text class="ck-label strong" x=${f1(x - 8)} y=${f1(ty)} text-anchor="end">${text}</text>`}
  </g>`;
}

const Gradient = ({ id }) => html`<defs><linearGradient id=${id} x1="0" y1="0" x2="0" y2="1">
  <stop offset="0" class="ck-stop-a" /><stop offset="1" class="ck-stop-b" />
</linearGradient></defs>`;

// Capsule bar (fully rounded ends), rising from the baseline on mount.
function Bar({ x, w, y0, y1, cls, i }) {
  const h = Math.max(0, y0 - y1);
  const r = Math.min(w / 2, h / 2);
  return html`<rect class=${'ck-bar ' + cls} x=${f1(x - w / 2)} y=${f1(y1)} width=${f1(w)} height=${f1(h)} rx=${f1(r)}
    style=${{ animationDelay: Math.min(i * 14, 280) + 'ms' }} />`;
}

// ---------- WeightChart ----------
// range: 7 | 30 | 90 | 'all' (days). `series`, `goalKg` and `units` are optional overrides (3.x callers passed them).
// `until`: a finish date; the chart then runs on to it with a dashed line down to the goal.
export function WeightChart({ range = 30, series: given, goalKg, units, height = 200, until }) {
  const id = useId();
  units = units || S.settings.units;
  goalKg = goalKg ?? S.profile?.goalWeightKg;
  const u = wUnit(units);
  const days = range === 'all' ? 'all' : Number(range) || 30;
  const series = useMemo(() => given || weightWindow(days), [given, days, S.weights]);
  if (series.length < 2) {
    return html`<${GhostChart} kind="line" height=${height} text=${S.weights.length
      ? `No weigh-ins in the last ${days} days. Your trend picks up with the next one.`
      : 'Weigh in a few mornings a week and your trend line appears here.'} />`;
  }
  const dv = kg => toDisplayWeight(kg, units);
  const start = series[0].date;
  const seen = given || days === 'all' ? series[series.length - 1].date : todayKey();
  const ahead = until && until > seen && goalKg != null ? until : null;
  const end = ahead || seen;
  const span = Math.max(1, daysBetween(start, end));
  const vals = series.flatMap(s => (s.real ? [dv(s.kg), dv(s.trend)] : [dv(s.trend)]));
  let lo = Math.min(...vals), hi = Math.max(...vals);
  const goal = goalKg != null ? dv(goalKg) : null;
  const showGoal = goal != null && (ahead || goal >= lo - Math.max(hi - lo, 1) * 0.6 && goal <= hi + Math.max(hi - lo, 1));
  if (showGoal) { lo = Math.min(lo, goal); hi = Math.max(hi, goal); }
  const ticks = niceTicks(lo, hi, 4);
  const last = series[series.length - 1];
  const change = dv(last.trend) - dv(series[0].trend);
  const label = `Weight trend: ${round(dv(last.trend), 1)} ${u}, ${change <= 0 ? 'down' : 'up'} ${round(Math.abs(change), 1)} ${u} over ${daysBetween(start, seen)} days`;

  const T = 14, B = 24, R = 10;
  const L = gutter(ticks.ticks.map(v => fmtTick(v, ticks.step)));
  const geo = w => {
    const x = date => L + (daysBetween(start, date) / span) * (w - L - R);
    const y = linear(ticks.lo, ticks.hi, height - B, T);
    return { x, y };
  };
  const indexAt = (px, w) => Math.min(series.length - 1, Math.round(((px - L) / (w - L - R)) * span)); // series is one point per day from `start`

  const draw = (w, act) => {
    const { x, y } = geo(w);
    const pts = series.map(s => [x(s.date), y(dv(s.trend))]);
    const marks = [0, 0.5, 1].map(f => addDays(start, Math.round(f * span))).map(d => ({ x: x(d), t: shortDate(d) }));
    const a = act != null ? series[act] : null;
    return html`
      <${Gradient} id=${id} />
      <${Grid} ticks=${ticks.ticks} step=${ticks.step} y=${y} x0=${L} x1=${w - R} />
      ${showGoal && html`<${RefLine} cls="goal" y=${y(goal)} x0=${L} x1=${w - R} text=${`Goal ${goal.toFixed(1)}`}
        below=${y(goal) - 18 < T} />`}
      <path class="ck-area" d=${areaPath(pts, height - B)} fill=${`url(#${id})`} />
      ${series.map(s => s.real && html`<circle key=${s.date} class="ck-raw" cx=${f1(x(s.date))} cy=${f1(y(dv(s.kg)))} r="2.5" />`)}
      <path class="ck-line draw" d=${linePath(pts)} pathLength="1" />
      ${ahead && html`<line class="ck-ahead" x1=${f1(x(last.date))} y1=${f1(y(dv(last.trend)))} x2=${f1(x(ahead))} y2=${f1(y(goal))} />`}
      ${a && html`<g class="ck-cursor">
        <line x1=${f1(x(a.date))} x2=${f1(x(a.date))} y1=${T} y2=${height - B} />
        ${a.real && html`<circle class="ck-raw on" cx=${f1(x(a.date))} cy=${f1(y(dv(a.kg)))} r="3.5" />`}
        <circle class="ck-hit" cx=${f1(x(a.date))} cy=${f1(y(dv(a.trend)))} r="4.5" />
      </g>`}
      ${!a && html`<${LastDot} x=${x(last.date)} y=${y(dv(last.trend))} top=${T} bottom=${height - B} pts=${pts} text=${round(dv(last.trend), 1).toFixed(1)} />`}
      <${XLabels} marks=${marks} x0=${L} x1=${w - R} y=${height - 6} />`;
  };
  const tip = (i, w) => {
    const s = series[i];
    return {
      x: geo(w).x(s.date),
      body: html`<b>${longDay(s.date)}</b>
        <span>${s.real ? html`Weigh-in <b class="num">${dv(s.kg).toFixed(1)}</b> ${u}` : html`<span class="ck-tip-dim">No weigh-in</span>`}</span>
        <span class="ck-tip-trend">Trend <b class="num">${dv(s.trend).toFixed(1)}</b> ${u}</span>`,
    };
  };
  return html`<${Frame} height=${height} label=${label} n=${series.length} indexAt=${indexAt} draw=${draw} tip=${tip} className="ck-weight" />`;
}

// ---------- bar charts ----------
// Daily items for ≤ 45 days, weekly averages beyond that (90 thin bars read as noise on a phone).
function barItems(days, key, end = todayKey()) {
  const rows = dailyTotals(days, end);
  if (days <= 45) {
    return { weekly: false, rows, items: rows.map(r => ({ date: r.date, v: r.logged || r.status === 'fasted' ? r[key] : null, counted: r.counts, row: r })) };
  }
  return {
    weekly: true, rows,
    items: weeklyRollup(rows).map(wk => ({ date: wk.start, end: wk.end, v: wk[key], counted: wk.counted > 0, week: wk })),
  };
}

function barMarks(items, weekly, cx) {
  const n = items.length;
  if (!weekly && n <= 7) return items.map((it, i) => ({ x: cx(i), t: weekday(it.date) }));
  const step = weekly ? 4 : n <= 14 ? 3 : 7;
  const out = [];
  for (let i = n - 1; i >= 0; i -= step) out.unshift({ x: cx(i), t: shortDate(items[i].date) });
  return out;
}

// Shared bar layout: returns geometry for `items` with values up to `top`.
function barGeo(w, n, height, L, R, T, B, ticks) {
  const plot = w - L - R;
  const slot = plot / n;
  const bw = clamp(slot * 0.62, 2, 18);
  return { slot, bw, cx: i => L + slot * (i + 0.5), y: linear(ticks.lo, ticks.hi, height - B, T), base: height - B };
}

function barTip(it, weekly, fmt) {
  if (weekly) {
    const wk = it.week;
    return html`<b>${shortDate(wk.start)} – ${shortDate(wk.end)}</b>
      <span>${it.v != null ? html`Avg <b class="num">${fmt(it.v)}</b>` : html`<span class="ck-tip-dim">No full days</span>`}</span>
      <span class="ck-tip-trend">${wk.counted} full day${wk.counted === 1 ? '' : 's'}</span>`;
  }
  const r = it.row;
  const note = r.status === 'fasted' ? 'Fasted' : r.today ? 'Today so far' : !r.logged ? 'Nothing logged' : !r.counts ? 'Partial day' : '';
  return html`<b>${longDay(it.date)}</b>
    ${it.v != null && html`<span><b class="num">${fmt(it.v)}</b></span>`}
    ${note && html`<span class="ck-tip-dim">${note}</span>`}`;
}
const fmtK = v => fmtInt(v) + ' kcal';
const fmtP = v => Math.round(v) + ' g';

// Daily intake vs target, with your estimated burn (from check-ins) when Tally has one.
export function EnergyChart({ days = 30, height = 180, summary = true }) {
  const { weekly, items } = useMemo(() => barItems(days, 'kcal'), [days, S.entries, S.meta.dayStatus, S.profile]);
  const st = useMemo(() => rangeStats(days), [days, S.entries, S.meta.dayStatus, S.profile, S.meta.checkIns]);
  const target = tgt().kcal;
  if (!items.some(it => it.v)) {
    return html`<${GhostChart} kind="bars" height=${height} text="Log your meals for a day or two and your calories chart fills in here." />`;
  }
  const burns = items.map(it => burnOn(weekly ? it.end : it.date));
  const hasBurn = burns.some(Boolean);
  const maxV = Math.max(target, ...items.map(it => it.v || 0), ...burns.filter(Boolean));
  const ticks = niceTicks(0, maxV * 1.04, 4);
  const T = 14, B = 24, R = 10;
  const L = gutter(ticks.ticks.map(v => fmtTick(v, ticks.step)));
  const n = items.length;
  const label = st.avgKcal == null ? 'Calories chart' : `Calories: averaged ${fmtInt(st.avgKcal)} a day against a ${fmtInt(target)} target`;
  const draw = (w, act) => {
    const g = barGeo(w, n, height, L, R, T, B, ticks);
    const ty = g.y(target);
    const burnPts = [];
    burns.forEach((b, i) => {
      const yb = b ? g.y(b) : null;
      burnPts.push([L + g.slot * i, yb], [L + g.slot * (i + 1), yb]);
    });
    const lastBurn = burns[n - 1];
    const close = lastBurn && Math.abs(g.y(lastBurn) - ty) < 14;
    return html`
      <${Grid} ticks=${ticks.ticks} step=${ticks.step} y=${g.y} x0=${L} x1=${w - R} />
      ${items.map((it, i) => it.v ? html`<${Bar} key=${it.date} i=${i} x=${g.cx(i)} w=${g.bw} y0=${g.base} y1=${g.y(it.v)}
          cls=${(it.counted ? '' : 'soft') + (act === i ? ' on' : '')} />`
        : html`<rect key=${it.date} class="ck-empty" x=${f1(g.cx(i) - g.bw / 2)} y=${f1(g.base - Math.min(g.bw, 4))} width=${f1(g.bw)} height=${f1(Math.min(g.bw, 4))} rx=${f1(Math.min(g.bw, 4) / 2)} />`)}
      ${hasBurn && html`<path class="ck-burn draw" d=${linePath(burnPts)} pathLength="1" />`}
      ${hasBurn && lastBurn && html`<text class="ck-label burn" x=${w - R} y=${f1(close && g.y(lastBurn) > ty ? g.y(lastBurn) + 13 : g.y(lastBurn) - 5)} text-anchor="end">Burn</text>`}
      <${RefLine} y=${ty} x0=${L} x1=${w - R} text=${`Target ${fmtInt(target)}`} below=${close && g.y(lastBurn) < ty} />
      <${XLabels} marks=${barMarks(items, weekly, g.cx)} x0=${L} x1=${w - R} y=${height - 6} />`;
  };
  const indexAt = (px, w) => Math.floor((px - L) / ((w - L - R) / n));
  const tip = (i, w) => ({ x: barGeo(w, n, height, L, R, T, B, ticks).cx(i), body: barTip(items[i], weekly, fmtK) });
  return html`<div class="ck-block">
    <${Frame} height=${height} label=${label} n=${n} indexAt=${indexAt} draw=${draw} tip=${tip} className="ck-energy" />
    ${summary && html`<${EnergySum} st=${st} weekly=${weekly} />`}
  </div>`;
}

export function EnergySum({ st, weekly }) {
  if (!st.counted) return html`<p class="ck-sum">Your average shows up after your first full day.</p>`;
  const diff = Math.round(st.kcalVsTarget);
  const vs = Math.abs(diff) < 25 ? 'right on target' : `${fmtInt(Math.abs(diff))} ${diff < 0 ? 'under' : 'over'} target`;
  const gap = st.avgBurn ? Math.round((st.avgBurn - st.avgKcal) / 10) * 10 : null;
  return html`<p class="ck-sum">
    You averaged <b class="num">${fmtInt(st.avgKcal)}</b> kcal, ${vs}.
    ${gap != null && Math.abs(gap) >= 50 && html` That’s about <b class="num">${fmtInt(Math.abs(gap))}</b> ${gap > 0 ? 'below' : 'above'} your estimated burn.`}
    <span class="ck-basis">Based on ${st.counted} full day${st.counted === 1 ? '' : 's'}${weekly ? ' · bars are weekly averages' : ''}</span>
  </p>`;
}

// Calories or protein per day, with a 7-day average line. Protein bars light up on days you hit target.
export function MacroHistory({ days = 30, metric = 'protein', height = 180, summary = true }) {
  const key = metric === 'protein' ? 'p' : 'kcal';
  const id = useId();
  const { weekly, items } = useMemo(() => barItems(days, key), [days, key, S.entries, S.meta.dayStatus, S.profile]);
  const avg = useMemo(() => {
    if (weekly) return null;
    const ext = dailyTotals(days + 6);
    return rolling(ext.map(r => (r.counts ? r[key] : null)), 7, 3).slice(6);
  }, [weekly, days, key, S.entries, S.meta.dayStatus, S.profile]);
  const st = useMemo(() => rangeStats(days), [days, S.entries, S.meta.dayStatus, S.profile]);
  const target = key === 'p' ? tgt().protein : tgt().kcal;
  const fmt = key === 'p' ? fmtP : fmtK;
  if (!items.some(it => it.v)) {
    return html`<${GhostChart} kind="bars" height=${height} text=${key === 'p'
      ? 'Log a day or two and your protein history fills in here.'
      : 'Log a day or two and your calories history fills in here.'} />`;
  }
  const hit = v => v != null && v >= target * PROTEIN_HIT;
  const maxV = Math.max(target, ...items.map(it => it.v || 0));
  const ticks = niceTicks(0, maxV * 1.04, 4);
  const T = 14, B = 24, R = 10;
  const L = gutter(ticks.ticks.map(v => fmtTick(v, ticks.step)));
  const n = items.length;
  const label = key === 'p'
    ? `Protein: hit target on ${st.proteinHits} of ${st.counted} full days`
    : `Calories: averaged ${fmtInt(st.avgKcal || 0)} a day`;
  const draw = (w, act) => {
    const g = barGeo(w, n, height, L, R, T, B, ticks);
    const pts = avg ? avg.map((v, i) => [g.cx(i), v == null ? null : g.y(v)]) : [];
    let li = -1;
    for (let i = pts.length - 1; i >= 0; i--) if (pts[i][1] != null) { li = i; break; }
    const cls = it => !it.counted ? 'soft' : key === 'p' ? (hit(it.v) ? 'hit' : 'miss') : '';
    return html`
      <${Gradient} id=${id} />
      <${Grid} ticks=${ticks.ticks} step=${ticks.step} y=${g.y} x0=${L} x1=${w - R} />
      ${items.map((it, i) => it.v ? html`<${Bar} key=${it.date} i=${i} x=${g.cx(i)} w=${g.bw} y0=${g.base} y1=${g.y(it.v)} cls=${cls(it) + (act === i ? ' on' : '')} />`
        : html`<rect key=${it.date} class="ck-empty" x=${f1(g.cx(i) - g.bw / 2)} y=${f1(g.base - Math.min(g.bw, 4))} width=${f1(g.bw)} height=${f1(Math.min(g.bw, 4))} rx=${f1(Math.min(g.bw, 4) / 2)} />`)}
      <${RefLine} y=${g.y(target)} x0=${L} x1=${w - R} text=${`Target ${key === 'p' ? target + ' g' : fmtInt(target)}`} below=${g.y(target) - 18 < T} align=${avg ? 'start' : 'end'} />
      ${avg && html`<path class="ck-line avg draw" d=${linePath(pts)} pathLength="1" />`}
      ${avg && li >= 0 && act == null && html`<${LastDot} x=${pts[li][0]} y=${pts[li][1]} top=${T} bottom=${height - B} pts=${pts} text=${key === 'p' ? Math.round(avg[li]) + ' g' : fmtInt(avg[li])} />`}
      <${XLabels} marks=${barMarks(items, weekly, g.cx)} x0=${L} x1=${w - R} y=${height - 6} />`;
  };
  const indexAt = (px, w) => Math.floor((px - L) / ((w - L - R) / n));
  const tip = (i, w) => {
    const it = items[i];
    const body = weekly ? barTip(it, true, fmt) : html`${barTip(it, false, fmt)}
      ${avg?.[i] != null && html`<span class="ck-tip-trend">7-day avg <b class="num">${fmt(avg[i])}</b></span>`}`;
    return { x: barGeo(w, n, height, L, R, T, B, ticks).cx(i), body };
  };
  return html`<div class="ck-block">
    <${Frame} height=${height} label=${label} tone=${key === 'p' ? 'protein' : ''} n=${n} indexAt=${indexAt} draw=${draw} tip=${tip} className="ck-macro" />
    ${summary && (key === 'p' ? html`<${ProteinSum} st=${st} weekly=${weekly} />` : html`<${EnergySum} st=${{ ...st, avgBurn: null }} weekly=${weekly} />`)}
  </div>`;
}

export function ProteinSum({ st, weekly }) {
  if (!st.counted) return html`<p class="ck-sum">Your protein average shows up after your first full day.</p>`;
  return html`<p class="ck-sum">
    You hit protein on <b class="num">${st.proteinHits}</b> of ${st.counted} days, averaging <b class="num">${Math.round(st.avgP)}</b> g
    (target ${st.targetP} g).
    <span class="ck-basis">Based on ${st.counted} full day${st.counted === 1 ? '' : 's'}${weekly ? ' · bars are weekly averages' : ''}</span>
  </p>`;
}

// ---------- small pieces for cards ----------
// Sparkline: line + soft fill + latest dot. values: numbers (null = gap). tone: '' (accent) | 'protein' | 'carbs' | 'fat' | 'good' | 'warn'.
export function Spark({ values = [], height = 36, tone = '', label = 'Trend', dot = true }) {
  const id = useId();
  const vs = values.filter(v => v != null && Number.isFinite(v));
  const draw = w => {
    if (vs.length < 2) return html`<line class="ck-grid" x1="0" x2=${w} y1=${height - 2} y2=${height - 2} />`;
    let lo = Math.min(...vs), hi = Math.max(...vs);
    if (hi === lo) { lo -= 1; hi += 1; }
    const pad = dot ? 7 : 2;
    const x = i => pad + (i / (values.length - 1)) * (w - pad * 2);
    const y = linear(lo, hi, height - pad, pad);
    const pts = values.map((v, i) => [x(i), v == null ? null : y(v)]);
    let li = pts.length - 1;
    while (li > 0 && pts[li][1] == null) li--;
    return html`<${Gradient} id=${id} />
      <path class="ck-area" d=${areaPath(pts, height)} fill=${`url(#${id})`} />
      <path class="ck-line draw" d=${linePath(pts)} pathLength="1" />
      ${dot && html`<${LastDot} x=${pts[li][0]} y=${pts[li][1]} top=${0} />`}`;
  };
  return html`<${Frame} height=${height} label=${label} tone=${tone} draw=${draw} className="ck-spark" />`;
}

// Mini capsule bars with an optional dashed target. values: numbers (null = nothing logged).
// highlight(v, i) → true marks a bar as a "hit"; labels: optional strings under the bars (e.g. weekday letters).
export function MiniBars({ values = [], target, height = 44, tone = '', labels, highlight, label = 'Bars' }) {
  const lab = labels?.length ? 16 : 0;
  const draw = w => {
    const n = Math.max(1, values.length);
    const top = Math.max(target || 0, ...values.map(v => v || 0)) * 1.08 || 1;
    const slot = w / n;
    const bw = clamp(slot * 0.58, 3, 16);
    const base = height - lab;
    const y = linear(0, top, base, 2);
    return html`
      ${values.map((v, i) => {
        const cx = slot * (i + 0.5);
        return v ? html`<${Bar} key=${i} i=${i} x=${cx} w=${bw} y0=${base} y1=${Math.min(y(v), base - bw)} cls=${highlight ? (highlight(v, i) ? 'hit' : 'miss') : ''} />`
          : html`<rect key=${i} class="ck-empty" x=${f1(cx - bw / 2)} y=${f1(base - Math.min(bw, 4))} width=${f1(bw)} height=${f1(Math.min(bw, 4))} rx=${f1(Math.min(bw, 4) / 2)} />`;
      })}
      ${target > 0 && html`<${RefLine} y=${y(target)} x0=${0} x1=${w} />`}
      ${lab > 0 && labels.map((t, i) => html`<text key=${'l' + i} class="ck-label" x=${f1(slot * (i + 0.5))} y=${height - 2} text-anchor="middle">${t}</text>`)}`;
  };
  return html`<${Frame} height=${height} label=${label} tone=${tone} draw=${draw} className="ck-minibars" />`;
}

// Empty state: a faint, still chart behind one line of text.
export function GhostChart({ kind = 'line', height = 180, text }) {
  const draw = w => {
    const lines = [0.2, 0.45, 0.7, 0.95].map(f => html`<line class="ck-grid" x1="0" x2=${w} y1=${f1(height * f - 8)} y2=${f1(height * f - 8)} />`);
    if (kind === 'bars') {
      const hs = [0.5, 0.62, 0.4, 0.7, 0.55, 0.66, 0.48, 0.6, 0.72, 0.52, 0.64, 0.58, 0.68, 0.45];
      const slot = w / hs.length;
      return html`${lines}${hs.map((f, i) => html`<rect class="ck-ghost" x=${f1(slot * (i + 0.5) - 5)} y=${f1(height * 0.95 - 8 - f * height * 0.6)} width="10" height=${f1(f * height * 0.6)} rx="5" />`)}`;
    }
    const pts = Array.from({ length: 12 }, (_, i) => [8 + (i / 11) * (w - 16), height * (0.35 + 0.25 * (i / 11) + 0.06 * Math.sin(i * 1.7)) - 8]);
    return html`${lines}<path class="ck-ghost-line" d=${linePath(pts)} />`;
  };
  return html`<div class="ck-ghost-wrap">
    <${Frame} height=${height} label=${text} draw=${draw} className="ck-ghostchart" />
    <p class="ck-ghost-text">${text}</p>
  </div>`;
}
