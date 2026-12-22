import { html, useState, useMemo } from '../preact.js';
import { S } from '../store.js';
import { latestTrendKg } from '../goals.js';
import { rangeStats, weightWindow } from '../history.js';
import { WeightChart, EnergyChart, MacroHistory } from './charts.js';
import { WeekCard } from './week.js';
import { FinishCard } from './finish.js';
import { finishState } from '../finish.js';
import { pickCards } from '../cards.js';
import { WhenYouEatCard } from './timing.js';
import { InsightCards } from './cards.js';
import { Seg, Sheet } from './common.js';
import { Icon } from './icons.js';
import { openSheet } from './nav.js';
import { useTwoColumns } from './layout.js';
import { openAi } from './ai.js';
import { aiName } from '../ai.js';
import { fmtInt, fmtW, wUnit, toDisplayWeight, prettyDate, daysBetween } from '../util.js';

const RANGES = [{ value: 30, label: '30D' }, { value: 90, label: '90D' }];
const WEIGHT_RANGES = [...RANGES, { value: 'goal', label: 'Goal' }];
const METRICS = [{ value: 'weight', label: 'Weight' }, { value: 'kcal', label: 'Calories' }, { value: 'protein', label: 'Protein' }];
// Remembered while the app is open, so switching tabs doesn't reset your view.
const view = { range: 30, metric: 'weight' };

export function Progress() {
  const two = useTwoColumns();
  // Unfolded: where you're headed and the numbers on the left; how the week went and what stands out on the right.
  if (two) {
    return html`<div class="progress two">
      <h1 class="screen-title">Progress</h1>
      <div class="progress-cols">
        <div class="progress-col"><${FinishCard} /><${TrendsCard} /><${MoreList} /></div>
        <div class="progress-col"><${WeekCard} /><${Insights} /><${WhenYouEatCard} compact /></div>
      </div>
    </div>`;
  }
  return html`<div class="progress">
    <h1 class="screen-title">Progress</h1>
    <${FinishCard} /><${WeekCard} /><${TrendsCard} /><${Insights} /><${WhenYouEatCard} compact /><${MoreList} />
  </div>`;
}

// Two findings a day, two more if you're curious.
function Insights() {
  const [more, setMore] = useState(false);
  const n = useMemo(() => pickCards('progress').length, [S.entries, S.weights]);
  return html`<div class=${'insights' + (more ? '' : ' short')}><${InsightCards} slot="progress" title="Worth knowing" />
    ${n > 2 && !more && html`<button class="wi-more" onClick=${() => setMore(true)}>Show ${n - 2} more <${Icon} n="down" size=${16} /></button>`}</div>`;
}

function MoreList() {
  const p = S.profile, units = S.settings.units;
  const last = S.weights.at(-1);
  const row = (icon, title, sub, fn) => html`<button class="menu-row" onClick=${fn}><span class="menu-icon"><${Icon} n=${icon} size=${20} /></span>
    <span class="menu-main"><b>${title}</b><small>${sub}</small></span><${Icon} n="right" size=${18} /></button>`;
  return html`<div class="menu-group">
    ${row('target', 'Your plan', `${fmtInt(p.targets.kcal)} kcal · ${fmtInt(p.targets.protein)} g protein · burn ${fmtInt(p.tdee)}`, () => openSheet('plan'))}
    ${row('scale', 'Weigh-ins', last ? `${S.weights.length} so far · last ${fmtW(last.kg, units)} ${wUnit(units)}` : 'Optional: a few a week sharpen your dates', () => openSheet(last ? 'weigh-ins' : 'weight', {}))}
    ${row('chat', `Ask ${aiName()}`, 'How your week went, or what to change', () => openAi('coach'))}
  </div>`;
}

function TrendsCard() {
  const [range, setRangeS] = useState(view.range);
  const [metric, setMetricS] = useState(view.metric);
  const days = metric === 'weight' || range !== 'goal' ? range : 90;
  const setRange = v => { view.range = v; setRangeS(v); };
  const setMetric = v => { view.metric = v; setMetricS(v); };
  const key = `${metric}-${days}`; // remount the chart so it animates in on every change
  return html`<section class="card trends">
    <header class="card-head">
      <h2>Trends</h2>
      <${Seg} small label="Range" value=${days} onChange=${setRange} options=${metric === 'weight' ? WEIGHT_RANGES : RANGES} />
    </header>
    <${Seg} label="Metric" value=${metric} onChange=${setMetric} options=${METRICS} />
    ${metric === 'weight' && html`<${WeightView} key=${key} range=${days} />`}
    ${metric === 'kcal' && html`<${CaloriesView} key=${key} range=${days} />`}
    ${metric === 'protein' && html`<${ProteinView} key=${key} range=${days} />`}
  </section>`;
}

// Big number + one small line, above the chart.
const Headline = ({ value, unit, sub, tone = '' }) => html`<div class="tr-head">
  <span class="tr-value num">${value}${unit && value !== '—' && html`<small>${unit}</small>`}</span>
  ${sub && html`<span class=${'tr-sub ' + tone}>${sub}</span>`}
</div>`;

function WeightView({ range }) {
  const units = S.settings.units;
  const u = wUnit(units);
  const p = S.profile;
  const goalView = range === 'goal';
  const w = useMemo(() => weightWindow(goalView ? 'all' : range), [range, S.weights]);
  const fin = useMemo(() => (goalView ? finishState() : null), [range, S.weights, S.profile]);
  const has = S.weights.length > 0;
  const change = w.length > 1 ? w[w.length - 1].trend - w[0].trend : null;
  const span = w.length > 1 ? daysBetween(w[0].date, w[w.length - 1].date) : 0;
  const over = !goalView && span >= range - 1 ? `${range} days` : `${span} day${span === 1 ? '' : 's'}`;
  const towardGoal = change != null && (p.goalWeightKg <= w[0].trend ? change <= 0 : change >= 0);
  const now = latestTrendKg(); // starting weight until the first weigh-in
  return html`
    <${Headline} value=${now != null ? fmtW(now, units) : '—'} unit=${now != null ? u : ''}
      tone=${change == null || Math.abs(change) < 0.05 ? '' : towardGoal ? 'good' : 'warn'}
      sub=${change == null ? `${has ? 'Trend weight' : 'Starting weight'} · goal ${fmtW(p.goalWeightKg, units)} ${u}`
        : Math.abs(change) < 0.05 ? `Steady over ${over}`
        : `${change < 0 ? '−' : '+'}${fmtW(Math.abs(change), units)} ${u} over ${over}`} />
    <${WeightChart} range=${goalView ? 'all' : range} until=${fin?.date} />
    <button class="btn block" onClick=${() => openSheet('weight', {})}><${Icon} n="scale" size=${18} /> Log weight</button>`;
}

function CaloriesView({ range }) {
  const st = useMemo(() => rangeStats(range), [range, S.entries, S.profile, S.meta]);
  const diff = st.kcalVsTarget;
  return html`
    <${Headline} value=${st.avgKcal == null ? '—' : fmtInt(st.avgKcal)} unit="kcal / day"
      sub=${diff == null ? `Target ${fmtInt(st.targetKcal)}` : Math.abs(diff) < 25 ? 'On target' : `${fmtInt(Math.abs(diff))} ${diff < 0 ? 'under' : 'over'} target`} />
    <${EnergyChart} days=${range} />`;
}

function ProteinView({ range }) {
  const st = useMemo(() => rangeStats(range), [range, S.entries, S.profile, S.meta]);
  return html`
    <${Headline} value=${st.avgP == null ? '—' : Math.round(st.avgP)} unit="g / day"
      tone=${st.counted && st.proteinHits / st.counted >= 0.7 ? 'good' : ''}
      sub=${st.counted ? `Hit target ${st.proteinHits} of ${st.counted} days` : `Target ${st.targetP} g`} />
    <${MacroHistory} days=${range} metric="protein" />`;
}

export function WeighInsSheet() {
  const units = S.settings.units;
  const u = wUnit(units);
  const list = [...S.weights].reverse();
  return html`<${Sheet} title="Weigh-ins" footer=${html`<button class="btn primary grow" onClick=${() => openSheet('weight', {})}>Log weight</button>`}>
    <div class="weighins">${list.map((w, i) => {
      const prev = list[i + 1];
      const d = prev ? toDisplayWeight(w.kg, units) - toDisplayWeight(prev.kg, units) : null;
      return html`<button key=${w.date} class="entry" onClick=${() => openSheet('weight', { date: w.date })}>
        <span class="e-main"><span class="e-name">${prettyDate(w.date)}</span></span>
        ${d != null && Math.abs(d) >= 0.05 && html`<span class="wi-delta num">${d < 0 ? '−' : '+'}${Math.abs(d).toFixed(1)}</span>`}
        <span class="e-nums"><b class="num">${fmtW(w.kg, units)}</b><small>${u}</small></span>
      </button>`;
    })}</div>
  <//>`;
}
