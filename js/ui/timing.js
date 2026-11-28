// "When you eat": the time chip on entries, the time picker sheet, and the Progress card.
import { html, useState, useMemo, useRef, useLayoutEffect } from '../preact.js';
import { S, updateEntry } from '../store.js';
import { Sheet, Seg, once } from './common.js';
import { Icon } from './icons.js';
import { openSheet, closeSheet } from './nav.js';
import { todayKey, mealLabel, fmtInt, parseKey } from '../util.js';
import {
  defaultAt, typicalTime, fmtTime, fmtHour, fmtHourLong, fmtDur, minutesOn, timingStats, timingCards, MAX_AT, MIN_DAYS,
} from '../timing.js';

// ---------- shared bits ----------
function useWidth(fallback = 320) {
  const ref = useRef(null);
  const [w, setW] = useState(fallback);
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    const set = () => { const x = Math.round(el.clientWidth); if (x > 0) setW(x); };
    set();
    if (typeof ResizeObserver === 'undefined') return;
    const ro = new ResizeObserver(set);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  return [ref, w];
}
// Round gridline values: 3–4 lines from zero.
function niceTicks(v) {
  const step = [25, 50, 100, 200, 250, 500, 1000].find(s => v / s <= 3) || 2000;
  const top = Math.max(step, Math.ceil(v / step) * step);
  return Array.from({ length: top / step + 1 }, (_, i) => i * step);
}
const MEAL_ICON = { breakfast: 'sunrise', lunch: 'sun', dinner: 'moon', snacks: 'cookie' };

// ---------- time chip & opener ----------
// openTime(entry | [entries] | id | [ids]) edits saved entries; openTime(draft, onPick) picks a time for an unsaved one.
export function openTime(x, onPick) {
  if (onPick) return openSheet('time', { at: x?.at, date: x?.date, meal: x?.meal, onPick });
  const ids = (Array.isArray(x) ? x : [x]).map(e => (typeof e === 'string' ? e : e?.id)).filter(Boolean);
  if (ids.length) openSheet('time', { ids });
}

// A small pill with the time eaten. Works inside an entry row (it's a span, so it can sit in a <button>).
export function TimeChip({ entry, onChange }) {
  if (!entry) return null;
  const has = Number.isFinite(entry.at);
  const est = entry.atSrc === 'est';
  const t = has ? fmtTime(entry.at) : '';
  const open = ev => {
    ev.stopPropagation();
    ev.preventDefault();
    openTime(entry, onChange);
  };
  const key = ev => { if (ev.key === 'Enter' || ev.key === ' ') open(ev); };
  return html`<span role="button" tabIndex="0" class=${'time-chip' + (est ? ' est' : '') + (has ? '' : ' empty')}
    onClick=${open} onKeyDown=${key}
    aria-label=${has ? `Eaten at ${t}${est ? ', estimated' : ''}. Change time` : 'Set the time you ate this'}>
    <${Icon} n="clock" size=${12} />
    <span class="num">${has ? (est ? '~' : '') + t : 'Time'}</span>
  </span>`;
}

// ---------- time sheet ----------
const HOURS = Array.from({ length: 24 }, (_, i) => i + 4); // 4 AM → 3 AM the next morning
const clampAt = m => Math.max(0, Math.min(MAX_AT - 1, Math.round(m)));

export function TimeSheet({ ids = [], at: at0, date: date0, meal: meal0, onPick }) {
  const list = ids.map(id => S.entries.find(e => e.id === id)).filter(Boolean);
  const first = list[0];
  const date = first?.date ?? date0 ?? todayKey();
  const meal = first?.meal ?? meal0 ?? 'snacks';
  const typical = useMemo(() => typicalTime(meal), [meal]);
  const startAt = Number.isFinite(first?.at) ? first.at : Number.isFinite(at0) ? at0 : defaultAt({ date, meal }).at;
  const [at, setAt] = useState(startAt);
  const nowMin = minutesOn(date, new Date());
  const canNow = nowMin != null && nowMin < MAX_AT;
  const set = m => setAt(clampAt(m));
  const hour = Math.floor(at / 60), minute = at % 60;
  const nextDay = at >= 1440;

  const save = () => once(async () => {
    if (onPick) onPick({ at, atSrc: 'set' });
    else for (const e of list) await updateEntry({ ...e, at, atSrc: 'set' });
    closeSheet({ saved: true });
  });

  const title = list.length > 1 ? `${mealLabel(meal)} time` : 'Time eaten';
  const what = list.length > 1 ? `Sets ${list.length === 2 ? "both" : `all ${list.length}`} items in ${mealLabel(meal).toLowerCase()}` : first?.name || mealLabel(meal);

  return html`<${Sheet} title=${title} className="time-sheet"
    footer=${html`<button class="btn primary block big" onClick=${save}>Save ${fmtTime(at)}</button>`}>
    <p class="tm-what muted small">${what}</p>

    <div class="tm-dial">
      <button type="button" class="tm-step" onClick=${() => set(at - 15)} aria-label="15 minutes earlier">
        <${Icon} n="minus" size=${20} /><span>15</span></button>
      <div class="tm-big" aria-live="polite">
        <span class="num">${fmtTime(at)}</span>
        <small>${nextDay ? 'after midnight' : at < 240 ? 'early morning' : ' '}</small>
      </div>
      <button type="button" class="tm-step" onClick=${() => set(at + 15)} aria-label="15 minutes later">
        <${Icon} n="plus" size=${20} /><span>15</span></button>
    </div>

    <div class="tm-quick">
      ${canNow && html`<button type="button" class="tm-q" onClick=${() => set(nowMin)}><b>Now</b></button>`}
      ${canNow && html`<button type="button" class="tm-q" onClick=${() => set(nowMin - 30)} aria-label="30 minutes ago"><b>−30 min</b></button>`}
      <button type="button" class="tm-q" onClick=${() => set(typical)}><b>Typical</b><small class="num">${fmtTime(typical)}</small></button>
    </div>

    <span class="field-label">Hour</span>
    <div class="tm-hours" role="group" aria-label="Hour">
      ${HOURS.map(h => html`<button type="button" class=${'tm-h' + (h === hour ? ' on' : '') + (h >= 24 ? ' next' : '')}
        aria-pressed=${h === hour} aria-label=${fmtHourLong(h) + (h >= 24 ? ', after midnight' : '')}
        onClick=${() => set(h * 60 + minute)}><span class="num">${fmtHour(h)}</span></button>`)}
    </div>

    <span class="field-label">Minute</span>
    <div class="tm-mins" role="group" aria-label="Minute">
      <button type="button" class="tm-h" onClick=${() => set(at - 5)} aria-label="5 minutes earlier"><span class="num">−5</span></button>
      ${[0, 15, 30, 45].map(m => html`<button type="button" class=${'tm-h' + (minute === m ? ' on' : '')} aria-pressed=${minute === m}
        onClick=${() => set(hour * 60 + m)}><span class="num">:${String(m).padStart(2, '0')}</span></button>`)}
      <button type="button" class="tm-h" onClick=${() => set(at + 5)} aria-label="5 minutes later"><span class="num">+5</span></button>
    </div>
  <//>`;
}

// ---------- chart renderers (also usable by the card renderer) ----------
const AX0 = 240, AX1 = MAX_AT; // 4 AM → 4 AM
const AXIS_HOURS = [6, 12, 18, 24];

// 28 thin bars on a 24-hour axis, one per day, today highlighted.
export function WindowStrip({ days = [], compact }) {
  const [ref, W] = useWidth();
  const rowH = compact ? 4 : 5, gap = compact ? 2 : 2.5, B = 18;
  const H = days.length * (rowH + gap) + B;
  const x = m => ((Math.max(AX0, Math.min(AX1, m)) - AX0) / (AX1 - AX0)) * W;
  return html`<div class="tm-chart" ref=${ref}>
    <svg width=${W} height=${H} viewBox="0 0 ${W} ${H}" role="img" aria-label="Eating window for each of the last ${days.length} days">
      ${AXIS_HOURS.map(h => html`<line x1=${x(h * 60)} x2=${x(h * 60)} y1="0" y2=${H - B + 2} class="tm-grid" />`)}
      ${days.map((d, i) => {
        const y = i * (rowH + gap);
        const has = Number.isFinite(d.first) && Number.isFinite(d.last);
        return html`<g key=${d.date}>
          <rect x="0" y=${y} width=${W} height=${rowH} rx=${rowH / 2} class="tm-track" />
          ${has && html`<rect x=${x(d.first)} y=${y} width=${Math.max(rowH, x(d.last) - x(d.first))} height=${rowH} rx=${rowH / 2}
            class=${'tm-bar' + (d.today ? ' today' : '') + (d.qualified || d.today ? '' : ' faint')}
            style=${{ animationDelay: `${i * 14}ms` }}><title>${`${parseKey(d.date).toLocaleDateString(undefined, { month: 'short', day: 'numeric' })}: ${fmtTime(d.first)}–${fmtTime(d.last)}`}</title></rect>`}
        </g>`;
      })}
      ${AXIS_HOURS.map(h => html`<text x=${x(h * 60)} y=${H - 4} class="tm-axis" text-anchor="middle">${fmtHour(h)}</text>`)}
    </svg>
  </div>`;
}

// Average calories per 2-hour block, from 4 AM; capsule bars that rise on mount.
const BIN_ORDER = [2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 0, 1];
export function HourBars({ bins = [], peak }) {
  const [ref, W] = useWidth();
  const H = 132, L = 30, T = 14, B = 20;
  const vals = BIN_ORDER.map(i => bins[i] || 0);
  const ticks = niceTicks(Math.max(...vals, 1));
  const top = ticks[ticks.length - 1];
  const slot = (W - L) / 12, bw = Math.max(6, Math.min(18, slot * 0.56));
  const y = v => T + (1 - v / top) * (H - T - B);
  const hi = vals.indexOf(Math.max(...vals));
  return html`<div class="tm-chart" ref=${ref}>
    <svg width=${W} height=${H} viewBox="0 0 ${W} ${H}" role="img" aria-label="Average calories in each two-hour block of the day">
      ${ticks.map(v => html`<g>
        <line x1=${L} x2=${W} y1=${y(v)} y2=${y(v)} class="tm-grid" />
        <text x=${L - 6} y=${y(v) + 4} class="tm-axis" text-anchor="end">${fmtInt(v)}</text>
      </g>`)}
      ${vals.map((v, i) => {
        const h = Math.max(bw, y(0) - y(v)); // tiny amounts still show as a dot on the baseline
        const cx = L + slot * i + slot / 2;
        return v > 0 && html`<rect x=${cx - bw / 2} y=${y(0) - h} width=${bw} height=${h} rx=${bw / 2}
          class=${'tm-col' + (i === hi ? ' peak' : v < top * 0.04 ? ' tiny' : '')} style=${{ animationDelay: `${i * 30}ms` }} />`;
      })}
      ${hi >= 0 && vals[hi] > 0 && html`<text x=${L + slot * hi + slot / 2} y=${y(vals[hi]) - 4} class="tm-axis strong" text-anchor="middle">${fmtInt(vals[hi])}</text>`}
      ${[1, 4, 7, 10].map(i => html`<text x=${L + slot * i} y=${H - 4} class="tm-axis" text-anchor="middle">${fmtHour(BIN_ORDER[i] * 2)}</text>`)}
    </svg>
  </div>`;
}

// 24-hour radial of calories by hour, midnight at the top.
export function ClockChart({ hourly = [], peak, size = 168 }) {
  const c = size / 2, r0 = size * 0.24, r1 = size * 0.44;
  const max = Math.max(...hourly, 1);
  const pt = (h, r) => {
    const a = (h / 24) * Math.PI * 2 - Math.PI / 2;
    return [c + Math.cos(a) * r, c + Math.sin(a) * r];
  };
  const sw = Math.max(3, ((2 * Math.PI * r0) / 24) * 0.62);
  const inPeak = h => peak && ((h - peak[0] + 24) % 24) < (peak[1] - peak[0]);
  return html`<svg class="tm-clock" width=${size} height=${size} viewBox="0 0 ${size} ${size}" role="img" aria-label="Calories by hour of the day">
    <circle cx=${c} cy=${c} r=${r0 - sw} class="tm-ring" />
    <circle cx=${c} cy=${c} r=${r1} class="tm-ring" />
    ${hourly.map((v, h) => {
      const [x1, y1] = pt(h + 0.5, r0);
      const [x2, y2] = pt(h + 0.5, r0 + Math.max(0.02, v / max) * (r1 - r0));
      return html`<line x1=${x1} y1=${y1} x2=${x2} y2=${y2} stroke-width=${sw}
        class=${'tm-spoke' + (v <= 0 ? ' zero' : inPeak(h) ? ' peak' : '')} style=${{ animationDelay: `${h * 18}ms` }} />`;
    })}
    ${[0, 6, 12, 18].map(h => {
      const [x, y] = pt(h, r1 + 9);
      return html`<text x=${x} y=${y + 4} class="tm-axis" text-anchor="middle">${fmtHour(h)}</text>`;
    })}
    ${peak && html`<text x=${c} y=${c - 2} class="tm-axis" text-anchor="middle">peak</text>
      <text x=${c} y=${c + 13} class="tm-clock-v num" text-anchor="middle">${fmtHour(peak[0])}–${fmtHour(peak[1])}</text>`}
  </svg>`;
}

// Protein-rich meals per day as stacked dots.
export function FeedingDots({ days = [], goal = 3 }) {
  return html`<div class="tm-dots" role="img" aria-label=${`Protein-rich meals per day over ${days.length} days`}>
    ${days.map((d, i) => html`<span class="tm-dcol" key=${d.date}>
      ${Array.from({ length: Math.max(goal, Math.min(5, d.count)) }, (_, k) => html`<i class=${k < d.count ? 'on' : ''}
        style=${{ animationDelay: `${i * 20 + k * 40}ms` }}></i>`).reverse()}
    </span>`)}
  </div>`;
}

// Picks the right visual for one of the timing card kinds (null when the generic renderer should draw it).
export function TimingVisual({ card }) {
  if (!card?.data) return null;
  if (card.kind === 'range' && card.data.days) return html`<${WindowStrip} days=${card.data.days} compact />`;
  if (card.kind === 'clock' && card.data.hourly) return html`<${ClockChart} hourly=${card.data.hourly} peak=${card.data.peak} size=${140} />`;
  if (card.kind === 'dots' && card.data.days) return html`<${FeedingDots} days=${card.data.days} goal=${card.data.goal} />`;
  return null;
}

// ---------- Progress card ----------
// Snacks have no single time, so say how often instead ("2 a day", "3 a week") rather than a raw count.
const snackRate = (n, days) => {
  if (!(days > 0)) return `${n}×`;
  const perDay = n / days;
  return perDay >= 0.95 ? `${Math.round(perDay * 10) / 10} a day` : `${Math.max(1, Math.round(perDay * 7))} a week`;
};
function MealTimes({ slots, days }) {
  return html`<div class="tm-meals">
    ${['breakfast', 'lunch', 'dinner', 'snacks'].map(m => {
      const s = slots?.[m];
      const ok = s && s.n >= 3 && s.at != null;
      return html`<div class=${'tm-meal' + (ok ? '' : ' none')}>
        <span class="tm-mi"><${Icon} n=${MEAL_ICON[m]} size=${16} /></span>
        <span class="tm-ml">${mealLabel(m)}</span>
        <b class="num">${ok ? fmtTime(s.at) : '—'}</b>
        <small class="num">${ok && s.spread != null && m !== 'snacks' ? `± ${Math.max(5, s.spread)} min` : ok ? snackRate(s.n, days) : ''}</small>
      </div>`;
    })}
  </div>`;
}

function Ghost() {
  const rows = [[0.18, 0.62], [0.2, 0.7], [0.14, 0.6], [0.22, 0.74], [0.17, 0.66], [0.3, 0.8], [0.19, 0.64]];
  return html`<svg class="tm-ghost" viewBox="0 0 240 92" aria-hidden="true">
    ${rows.map(([a, b], i) => html`<rect x=${a * 240} y=${i * 12 + 4} width=${(b - a) * 240} height="6" rx="3" style=${{ animationDelay: `${i * 90}ms` }} />`)}
  </svg>`;
}

export function WhenYouEatCard() {
  const st = useMemo(() => timingStats(), [S.entries, S.weights, S.profile, S.meta?.dayStatus]);
  const [view, setView] = useState('all');

  if (!st.ok) {
    return html`<section class="card tm-card">
      <header class="card-head"><h2>When you eat</h2><${Icon} n="clock" size=${20} className="tm-head-ic" /></header>
      <div class="tm-empty">
        <${Ghost} />
        <b>Log a week with times and this fills in</b>
        <p class="muted small">Times are saved as you log, and you can tap any time to fix it.
          ${' '}<span class="num">${st.days}</span> of ${MIN_DAYS} days so far.</p>
      </div>
    </section>`;
  }

  const cards = timingCards({ stats: st });
  const key = cards.find(c => c.kind !== 'range') || cards[0];
  const w = st.window;
  const split = st.bins.nWeekend >= 2 && st.bins.nWeekday >= 3;
  const bins = st.bins[split ? view : 'all'];

  return html`<section class="card tm-card">
    <header class="card-head">
      <h2>When you eat</h2>
      <span class="tm-basis">based on <span class="num">${st.days}</span> days</span>
    </header>

    <div class="tm-hero">
      <div>
        <span class="tm-hero-v num">${fmtDur(w.median)}</span>
        <span class="tm-hero-l">typical eating window</span>
      </div>
      <div class="tm-hero-r">
        <span class="num">${fmtTime(w.first)} – ${fmtTime(w.last)}</span>
        <small class="num">range ${fmtDur(w.min)} – ${fmtDur(w.max)}</small>
      </div>
    </div>

    <${WindowStrip} days=${st.strip} />
    <div class="tm-legend"><span><i class="tm-lg today"></i>today</span><span><i class="tm-lg"></i>last ${st.lookback} days</span></div>

    <div class="tm-sub-head">
      <span class="field-label">Calories by time of day</span>
      ${split && html`<${Seg} small label="Days" value=${view} onChange=${setView}
        options=${[{ value: 'all', label: 'All' }, { value: 'weekday', label: 'Weekdays' }, { value: 'weekend', label: 'Weekends' }]} />`}
    </div>
    <${HourBars} bins=${bins} />

    <${MealTimes} slots=${st.slots} days=${st.days} />

    ${key && html`<div class=${'tm-insight ' + key.tone}>
      <${Icon} n=${key.tone === 'good' ? 'spark' : key.tone === 'warn' ? 'alert' : 'bulb'} size=${18} />
      <p><b>${key.title}.</b> ${key.sub} <span class="tm-basis">${key.basis}</span></p>
    </div>`}
  </section>`;
}
