import { html, useState, useMemo } from '../preact.js';
import { S } from '../store.js';
import { latestTrendKg, projection } from '../goals.js';
import { rangeStats, weightWindow } from '../history.js';
import { WeightChart, EnergyChart, MacroHistory } from './charts.js';
import { WeekCard } from './week.js';
import { PlanCard } from './plan.js';
import { WhenYouEatCard } from './timing.js';
import { InsightCards } from './cards.js';
import { Seg } from './common.js';
import { Icon } from './icons.js';
import { openSheet } from './nav.js';
import { useTwoColumns } from './layout.js';
import { openAi, copySummary } from './ai.js';
import { aiName, hasAiKey } from '../ai.js';
import { fmtInt, fmtW, wUnit, round, toDisplayWeight, parseKey, prettyDate, daysBetween } from '../util.js';

const RANGES = [{ value: 7, label: '7D' }, { value: 30, label: '30D' }, { value: 90, label: '90D' }];
const METRICS = [{ value: 'weight', label: 'Weight' }, { value: 'kcal', label: 'Calories' }, { value: 'protein', label: 'Protein' }];
// Remembered while the app is open, so switching tabs doesn't reset your view.
const view = { range: 30, metric: 'weight' };

export function Progress() {
  const two = useTwoColumns();
  if (two) {
    // Your numbers on the left, patterns and insights on the right; each column keeps its own order.
    return html`<div class="progress two">
      <h1 class="screen-title">Progress</h1>
      <div class="progress-cols">
        <div class="progress-col"><${WeekCard} /><${TrendsCard} /><${PlanCard} /><${WeighIns} /></div>
        <div class="progress-col"><${WhenYouEatCard} /><${InsightCards} slot="progress" /><${AskCard} /></div>
      </div>
    </div>`;
  }
  return html`<div class="progress">
    <h1 class="screen-title">Progress</h1>
    <${WeekCard} />
    <${TrendsCard} />
    <${PlanCard} />
    <${WhenYouEatCard} />
    <${InsightCards} slot="progress" />
    <${AskCard} />
    <${WeighIns} />
  </div>`;
}

function TrendsCard() {
  const [range, setRangeS] = useState(view.range);
  const [metric, setMetricS] = useState(view.metric);
  const setRange = v => { view.range = v; setRangeS(v); };
  const setMetric = v => { view.metric = v; setMetricS(v); };
  const key = `${metric}-${range}`; // remount the chart so it animates in on every change
  return html`<section class="card trends">
    <header class="card-head">
      <h2>Trends</h2>
      <${Seg} small label="Range" value=${range} onChange=${setRange} options=${RANGES} />
    </header>
    <${Seg} label="Metric" value=${metric} onChange=${setMetric} options=${METRICS} />
    ${metric === 'weight' && html`<${WeightView} key=${key} range=${range} />`}
    ${metric === 'kcal' && html`<${CaloriesView} key=${key} range=${range} />`}
    ${metric === 'protein' && html`<${ProteinView} key=${key} range=${range} />`}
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
  const w = useMemo(() => weightWindow(range), [range, S.weights]);
  const has = S.weights.length > 0;
  const change = w.length > 1 ? w[w.length - 1].trend - w[0].trend : null;
  const span = w.length > 1 ? daysBetween(w[0].date, w[w.length - 1].date) : 0;
  const over = span >= range - 1 ? `${range} days` : `${span} day${span === 1 ? '' : 's'}`;
  const towardGoal = change != null && (p.goalWeightKg <= w[0].trend ? change <= 0 : change >= 0);
  const proj = has ? projection() : null;
  const now = latestTrendKg(); // starting weight until the first weigh-in
  return html`
    <${Headline} value=${now != null ? fmtW(now, units) : '—'} unit=${now != null ? u : ''}
      tone=${change == null || Math.abs(change) < 0.05 ? '' : towardGoal ? 'good' : 'warn'}
      sub=${change == null ? `${has ? 'Trend weight' : 'Starting weight'} · goal ${fmtW(p.goalWeightKg, units)} ${u}`
        : Math.abs(change) < 0.05 ? `Steady over ${over}`
        : `${change < 0 ? '−' : '+'}${fmtW(Math.abs(change), units)} ${u} over ${over} · goal ${fmtW(p.goalWeightKg, units)}`} />
    <${WeightChart} range=${range} />
    ${proj && html`<p class="tr-note">${proj.reached ? 'You’re at your goal weight. Your targets now hold you here.'
      : proj.gaining ? 'Your trend has drifted up lately. A week of steady logging and the check-in will adjust.'
      : !proj.date ? (proj.basis === 'plateau' ? 'Your trend has been flat lately. See Your plan below for options.' : '')
      : html`${fmtW(proj.toGo, units)} ${u} to go. ${proj.basis === 'trend' ? 'At your current pace' : `At your planned pace (${round(toDisplayWeight(proj.perWeekKg, units), 1)} ${u}/week)`}, around <b>${parseKey(proj.date).toLocaleDateString(undefined, { month: 'long', day: 'numeric', year: proj.days > 300 ? 'numeric' : undefined })}</b>.`}</p>`}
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

function AskCard() {
  return html`<section class="card">
    <header class="card-head"><h2>Ask ${aiName()}</h2></header>
    <p class="small muted">Ask how your week went, what to change, or why the scale is doing what it’s doing. Answers are based on your actual log.</p>
    <div class="row-btns">
      <button class="btn small primary" onClick=${() => openAi('coach')}><${Icon} n="chat" size=${18} /> Ask a question</button>
      <button class="btn small" onClick=${copySummary}><${Icon} n="copy" size=${18} /> Copy for ${hasAiKey() ? `a ${aiName()}` : 'an AI'} chat</button>
    </div>
  </section>`;
}

const SHOW = 7;
function WeighIns() {
  const [all, setAll] = useState(false);
  if (!S.weights.length) return null;
  const units = S.settings.units;
  const u = wUnit(units);
  const list = [...S.weights].reverse();
  const shown = all ? list : list.slice(0, SHOW);
  return html`<section class="card weighins">
    <header class="card-head">
      <h2>Weigh-ins</h2>
      <span class="wi-count">${list.length}</span>
    </header>
    ${shown.map((w, i) => {
      const prev = list[i + 1];
      const d = prev ? toDisplayWeight(w.kg, units) - toDisplayWeight(prev.kg, units) : null;
      return html`<button key=${w.date} class="entry" onClick=${() => openSheet('weight', { date: w.date })}>
        <span class="e-main"><span class="e-name">${prettyDate(w.date)}</span></span>
        ${d != null && Math.abs(d) >= 0.05 && html`<span class="wi-delta num">${d < 0 ? '−' : '+'}${Math.abs(d).toFixed(1)}</span>`}
        <span class="e-nums"><b class="num">${fmtW(w.kg, units)}</b><small>${u}</small></span>
      </button>`;
    })}
    ${list.length > SHOW && html`<button class="wi-more" onClick=${() => setAll(!all)} aria-expanded=${all}>
      ${all ? 'Show fewer' : `Show all ${list.length}`} <${Icon} n=${all ? 'up' : 'down'} size=${16} />
    </button>`}
  </section>`;
}
