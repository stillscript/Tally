// Insight cards: one visual form per kind, so a set of four never looks like four copies of the same card.
// Shared tokens (radius, spacing, type) keep them a family; layout, accent use and icon change per kind.
import { html, useState, useEffect, useMemo } from '../preact.js';
import { S, emit } from '../store.js';
import { Icon } from './icons.js';
import { FoodTile } from './common.js';
import { openSheet } from './nav.js';
import { exportBackup } from './backup.js';
import { Spark, MiniBars } from './charts.js';
import { TimingVisual } from './timing.js';
import { pickCards, pickNudge, dismissNudge, noteNudge } from '../cards.js';
import { todayKey, clamp } from '../util.js';

const KIND_ICON = { stat: 'spark', compare: 'swap', bars: 'bars', spark: 'trendDown', ring: 'target', dots: 'calendar', clock: 'clock', range: 'sliders', tip: 'bulb', record: 'star', food: 'foods' };


// ---------- per-kind visuals ----------
function StatV({ c }) {
  return html`<div class="ic-num"><span class="ic-big num">${c.value}</span>${c.unit && html`<span class="ic-unit">${c.unit}</span>`}</div>`;
}

function CompareV({ c }) {
  const { a, b, target, unit } = c.data || {};
  if (!a || !b) return html`<${StatV} c=${c} />`;
  const max = Math.max(a.v, b.v, target || 0) * 1.08 || 1;
  const row = (o, cls) => html`<div class=${'ic-cmp-row ' + cls}>
    <span class="ic-cmp-label">${o.label}</span>
    <div class="ic-cmp-track"><div class="ic-cmp-fill" style=${{ width: (clamp(o.v / max, 0.02, 1) * 100) + '%' }}></div>
      ${target ? html`<i class="ic-cmp-target" style=${{ left: (target / max) * 100 + '%' }}></i>` : null}</div>
    <span class="ic-cmp-val num">${o.text}${unit && cls === 'b' ? html`<small> ${unit}</small>` : ''}</span>
  </div>`;
  return html`<div class="ic-cmp">${row(a, 'a')}${row(b, 'b')}</div>`;
}

// Bars and sparklines reuse the Charts agent's small pieces, so they match the Progress charts exactly.
const chartTone = c => (c.tone === 'warn' ? 'warn' : c.topic === 'protein' ? 'protein' : '');

function BarsV({ c }) {
  const { bars = [], line, unit, legend } = c.data || {};
  const hi = bars.find(b => b.hi);
  return html`<div class="ic-bars">
    <div class="ic-bars-top">
      ${hi?.text ? html`<span class="ic-bars-hi num">${hi.label} · ${hi.text}${unit ? ' ' + unit : ''}</span>` : html`<span></span>`}
      ${line && unit ? html`<span class="ic-legend"><i></i>${Math.round(line).toLocaleString()} ${unit}</span>` : legend ? html`<span class="ic-legend">${legend}</span>` : null}
    </div>
    <${MiniBars} values=${bars.map(b => b.v || null)} target=${line} height=${72} tone=${chartTone(c)}
      labels=${bars.map(b => b.label)} highlight=${bars.some(b => b.hi) ? (v, i) => !!bars[i]?.hi : undefined}
      label=${bars.map(b => `${b.label} ${b.text || Math.round(b.v || 0)}`).join(', ')} />
  </div>`;
}

function SparkV({ c }) {
  const pts = c.data?.pts || [];
  if (pts.length < 2) return html`<${StatV} c=${c} />`;
  return html`<div class="ic-spark-wrap">
    <div class="ic-num small"><span class="ic-big num">${c.value}</span>${c.unit && html`<span class="ic-unit">${c.unit}</span>`}</div>
    <div class="ic-spark">
      <${Spark} values=${pts} height=${64} tone=${chartTone(c)} label=${c.title} />
      ${c.data.last ? html`<span class="ic-spark-last num">${c.data.last}</span>` : null}
    </div>
  </div>`;
}

function RingV({ c }) {
  const f = clamp(c.data?.frac ?? 0, 0, 1);
  const size = 76, sw = 9, r = (size - sw) / 2, C = 2 * Math.PI * r;
  return html`<div class="ic-ring">
    <svg width=${size} height=${size} viewBox=${`0 0 ${size} ${size}`} aria-hidden="true">
      <circle class="ic-ring-track" cx=${size / 2} cy=${size / 2} r=${r} stroke-width=${sw} fill="none" />
      <circle class=${'ic-ring-fill' + (c.data?.over ? ' over' : '')} cx=${size / 2} cy=${size / 2} r=${r} stroke-width=${sw} fill="none"
        stroke-linecap="round" stroke-dasharray=${C} style=${{ '--off': C * (1 - f), '--len': C }} stroke-dashoffset=${C * (1 - f)}
        transform=${`rotate(-90 ${size / 2} ${size / 2})`} />
    </svg>
    <span class="ic-ring-num num">${c.value}</span>
  </div>`;
}

function DotsV({ c }) {
  const dots = c.data?.dots || [];
  const cols = c.data?.cols || Math.min(7, dots.length);
  const labels = dots.length <= 7;
  return html`<div class=${'ic-dots' + (dots.length > 7 ? ' dense' : '')} style=${{ '--cols': cols }} role="img"
    aria-label=${`${dots.filter(d => d.on === true).length} of ${dots.filter(d => d.on != null).length}`}>
    ${dots.map((d, i) => html`<span class="ic-dot-cell" key=${i}>
      <i class=${'ic-dot ' + (d.on === true ? 'on' : d.on === false ? 'off' : d.on === 'rest' ? 'rest' : d.on === 'part' ? 'part' : 'none')} style=${{ '--i': i }}></i>
      ${labels ? html`<small>${d.label}</small>` : null}
    </span>`)}
  </div>`;
}

function ClockV({ c }) {
  const { arcs = [], marks = [] } = c.data || {};
  const size = 96, mid = size / 2, r = 36;
  const pt = (min, rr = r) => { const a = ((min % 1440) / 1440) * 2 * Math.PI - Math.PI / 2; return [mid + rr * Math.cos(a), mid + rr * Math.sin(a)]; };
  const arc = ({ from, to }) => {
    const [x1, y1] = pt(from), [x2, y2] = pt(to);
    const large = ((to - from + 1440) % 1440) > 720 ? 1 : 0;
    return `M${x1},${y1}A${r},${r} 0 ${large} 1 ${x2},${y2}`;
  };
  return html`<div class="ic-clock-wrap">
    <svg class="ic-clock" width=${size} height=${size} viewBox=${`0 0 ${size} ${size}`} aria-hidden="true">
      <circle class="ic-ring-track" cx=${mid} cy=${mid} r=${r} stroke-width="8" fill="none" />
      ${[0, 360, 720, 1080].map(m => { const [x1, y1] = pt(m, r - 9), [x2, y2] = pt(m, r - 13); return html`<line class="ic-grid" x1=${x1} y1=${y1} x2=${x2} y2=${y2} />`; })}
      ${arcs.map(a => html`<path class="ic-clock-arc" d=${arc(a)} stroke-width="8" fill="none" stroke-linecap="round" />`)}
      ${marks.map(m => { const [x, y] = pt(m); return html`<circle class="ic-last" cx=${x} cy=${y} r="3.5" />`; })}
      <text class="ic-axis" x=${mid} y=${mid - r + 20} text-anchor="middle">12a</text>
      <text class="ic-axis" x=${mid} y=${mid + r - 14} text-anchor="middle">12p</text>
    </svg>
    ${c.value && html`<div class="ic-num small"><span class="ic-big num">${c.value}</span>${c.unit && html`<span class="ic-unit">${c.unit}</span>`}</div>`}
  </div>`;
}

function RangeV({ c }) {
  const d = c.data || {};
  const lo = d.lo ?? d.min, hi = d.hi ?? d.max, span = hi - lo || 1;
  const P = v => clamp((v - lo) / span, 0, 1) * 100 + '%';
  return html`<div class="ic-range">
    <div class="ic-num small"><span class="ic-big num">${c.value}</span>${c.unit && html`<span class="ic-unit">${c.unit}</span>`}</div>
    <div class="ic-range-track">
      <div class="ic-range-fill" style=${{ left: P(d.min), width: `calc(${P(d.max)} - ${P(d.min)})` }}></div>
      ${(d.pts || []).map((v, i) => html`<i class="ic-range-pt" style=${{ left: P(v) }} key=${i}></i>`)}
      ${d.mark != null ? html`<span class="ic-range-mark" style=${{ left: P(d.mark) }}><small>${d.markLabel || 'target'}</small></span>` : null}
    </div>
  </div>`;
}

function FoodV({ c }) {
  const foods = c.data?.foods || [];
  return html`<ul class=${'ic-foods' + (foods.length > 1 ? ' many' : '')}>
    ${foods.map(f => {
      const food = (f.id && S.foods.get(f.id)) || { name: f.name };
      return html`<li key=${f.id || f.name}><${FoodTile} food=${food} big=${foods.length === 1} />
        <span class="ic-food-name">${f.name}</span><span class="ic-food-stat num">${f.stat}</span></li>`;
    })}
  </ul>
  ${foods.length === 1 && c.value ? html`<div class="ic-num small"><span class="ic-big num">${c.value}</span>${c.unit && html`<span class="ic-unit">${c.unit}</span>`}</div>` : null}`;
}

const VISUAL = { stat: StatV, compare: CompareV, bars: BarsV, spark: SparkV, ring: RingV, dots: DotsV, clock: ClockV, range: RangeV, food: FoodV };

// ---------- one card ----------
export function InsightCard({ card: c, index = 0 }) {
  const [open, setOpen] = useState(false);
  if (!c) return null;
  const icon = c.icon || KIND_ICON[c.kind] || 'spark';
  // Timing cards bring their own data shapes for range/clock/dots; the Timing agent draws those.
  const timingVis = c.source === 'timing' && ['range', 'clock', 'dots'].includes(c.kind) ? TimingVisual({ card: c }) : null;
  const V = timingVis ? () => html`${c.value && c.kind !== 'dots' ? html`<${StatV} c=${c} />` : null}<div class="ic-timing">${timingVis}</div>` : VISUAL[c.kind];
  const canOpen = !!c.detail;
  const side = c.kind === 'ring' || c.kind === 'tip' || c.kind === 'record';
  const act = c.action && html`<button class="btn small ic-action" onClick=${e => { e.stopPropagation(); openSheet(c.action.sheet, c.action.props || {}); }}>
    ${c.action.label}<${Icon} n="right" size=${14} /></button>`;
  const head = html`<header class="ic-head">
    <span class="ic-icon"><${Icon} n=${icon} size=${c.kind === 'tip' || c.kind === 'record' ? 20 : 16} /></span>
    <h3 class="ic-title">${c.title}</h3>
    ${c.kind === 'dots' && c.value ? html`<span class="ic-chip num">${c.value}</span>` : null}
  </header>`;
  const foot = html`${c.sub && html`<p class="ic-sub">${c.sub}</p>`}
    ${open && c.detail && html`<p class="ic-detail">${c.detail}</p>`}
    <footer class="ic-foot">${c.basis && html`<span class="ic-basis">${c.basis}</span>`}${act}</footer>`;
  const body = side
    ? html`<div class="ic-side">
        ${c.kind === 'ring' ? html`<${RingV} c=${c} />` : c.kind === 'record' ? html`<span class="ic-medal"><${Icon} n="star" size=${26} /></span>` : html`<span class="ic-bulb"><${Icon} n=${icon} size=${22} /></span>`}
        <div class="ic-side-main">
          <h3 class="ic-title">${c.title}</h3>
          ${c.kind === 'record' && c.value ? html`<div class="ic-num"><span class="ic-big num">${c.value}</span>${c.unit && html`<span class="ic-unit">${c.unit}</span>`}</div>` : null}
          ${foot}
        </div>
      </div>`
    : html`${head}${V && html`<div class="ic-vis"><${V} c=${c} /></div>`}${foot}`;
  return html`<article class=${`ic-card k-${c.kind} tone-${c.tone || 'info'} t-${c.topic}${canOpen ? ' can-open' : ''}${open ? ' open' : ''}`}
    style=${{ '--n': index }} data-card=${c.id}
    onClick=${canOpen ? () => setOpen(!open) : undefined} role=${canOpen ? 'button' : undefined} aria-expanded=${canOpen ? open : undefined}>
    ${body}
  </article>`;
}

// ---------- a slot's set ----------
export function InsightCards({ slot = 'progress', max, date = todayKey(), title, className = '' }) {
  const cards = useMemo(() => pickCards(slot, { max, date }), [slot, max, date, S.entries, S.weights, S.profile, S.meta.dayStatus]);
  if (!cards.length) return null;
  return html`<section class=${`ic-list ic-slot-${slot} ${className}`} aria-label=${title || 'Insights'}>
    ${title && html`<h2 class="ic-list-title">${title}</h2>`}
    ${cards.map((c, i) => html`<${InsightCard} key=${c.id} card=${c} index=${i} />`)}
  </section>`;
}

// ---------- the one in-app nudge on Today ----------
export function TodayNudge({ date = S.ui?.date || todayKey() }) {
  const [gone, setGone] = useState(false);
  const hour = new Date().getHours();
  const n = useMemo(() => (gone || date !== todayKey() ? null : pickNudge(date)), [gone, date, hour, S.entries, S.weights, S.meta.dayStatus, S.meta.nudges, S.meta.backupSnooze, S.meta.lastBackup]);
  useEffect(() => { if (n) noteNudge(n, date); }, [n?.type, date]);
  if (!n) return null;
  const go = () => {
    const a = n.action || {};
    if (a.backup) exportBackup();
    else if (a.date) { S.ui.date = a.date; emit(); }
    else if (a.sheet) openSheet(a.sheet, a.props || {});
  };
  const dismiss = async () => { setGone(true); await dismissNudge(n.type, date); emit(); };
  return html`<div class=${'ic-nudge tone-' + (n.tone || 'info')} role="status" data-nudge=${n.type}>
    <span class="ic-nudge-icon"><${Icon} n=${n.icon || 'bell'} size=${18} /></span>
    <span class="ic-nudge-text">${n.text}</span>
    ${n.action && html`<button class="ic-nudge-go" onClick=${go}>${n.action.label}</button>`}
    <button class="ic-nudge-x" onClick=${dismiss} aria-label="Dismiss"><${Icon} n="x" size=${16} /></button>
  </div>`;
}
