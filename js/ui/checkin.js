// The weekly check-in: a short ritual that shows what you ate against what you burned, explains which data
// was used, and proposes new targets (before → after). Also the plateau sheet opened from the Plan card.
import { html, useMemo, useState, useEffect, useLayoutEffect, useRef } from '../preact.js';
import { S, toast } from '../store.js';
import { checkInPreview, applyCheckIn, applyPlateauOption, plateauState, confidenceLabel, CAP } from '../goals.js';
import { weekSummary, scoreBand } from '../week.js';
import { Sheet, Note } from './common.js';
import { Icon } from './icons.js';
import { closeSheet } from './nav.js';
import { fmtInt, round, toDisplayWeight, wUnit, shortDate, parseKey } from '../util.js';
import { InsightCards } from './cards.js';

export const reducedMotion = () => {
  try { return matchMedia('(prefers-reduced-motion: reduce)').matches; } catch { return false; }
};

// Counts a number up from `from` to `to` once on mount (~600 ms, eased). Instant with reduced motion.
export function useCountUp(to, from = 0, ms = 600) {
  const [v, setV] = useState(reducedMotion() || to == null ? to : from);
  useEffect(() => {
    if (to == null || reducedMotion() || typeof requestAnimationFrame !== 'function') { setV(to); return; }
    let raf, t0;
    const step = t => {
      t0 ??= t;
      const k = Math.min(1, (t - t0) / ms);
      setV(from + (to - from) * (1 - (1 - k) ** 3));
      if (k < 1) raf = requestAnimationFrame(step);
    };
    raf = requestAnimationFrame(step);
    return () => cancelAnimationFrame(raf);
  }, [to]);
  return v;
}

// Real pixel width of an element, kept current with ResizeObserver.
export function useWidth() {
  const ref = useRef(null);
  const [w, setW] = useState(0);
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    setW(Math.round(el.getBoundingClientRect().width));
    if (typeof ResizeObserver !== 'function') return;
    const ro = new ResizeObserver(([e]) => setW(Math.round(e.contentRect.width)));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  return [ref, w];
}

// "+0.25" / "−0.25" / "0", with no sign when the rounded value is zero.
const signed = (v, d) => { const r = round(Math.abs(v), d); return r === 0 ? '0' : `${v > 0 ? '+' : '−'}${r}`; };
const niceStep = max => [250, 500, 1000, 2000].find(s => max / s <= 4) || 2000;
const STATUS_LABEL = { complete: 'complete', fasted: 'fasted', partial: 'partly logged · left out', unlogged: 'not logged', before: 'before you started' };

// Daily intake bars for the check-in window, a dashed burn line, and the (stepped) target line.
export function IntakeChart({ days, burn }) {
  const [ref, W] = useWidth();
  const [sel, setSel] = useState(null);
  const H = 184, L = 40, R = 10, T = 14, B = 22;
  const shown = days.filter(d => d.status !== 'before');
  const max = Math.max(burn || 0, ...shown.map(d => d.kcal), ...shown.map(d => d.target || 0), 1000) * 1.1;
  const step = niceStep(max);
  const top = Math.ceil(max / step) * step;
  const ticks = [];
  for (let v = 0; v <= top; v += step) ticks.push(v);
  const n = days.length;
  const slot = W > 0 ? (W - L - R) / n : 0;
  const bw = Math.max(4, Math.min(14, slot * 0.6));
  const x = i => L + slot * (i + 0.5);
  const y = v => T + (1 - v / top) * (H - T - B);
  // Target as a step line so a mid-window change shows where it happened.
  let tpath = '';
  days.forEach((d, i) => {
    if (d.target == null || d.status === 'before') return;
    const x0 = L + slot * i, x1 = x0 + slot;
    tpath += `${tpath ? 'L' : 'M'}${x0.toFixed(1)},${y(d.target).toFixed(1)}L${x1.toFixed(1)},${y(d.target).toFixed(1)}`;
  });
  const lastT = [...days].reverse().find(d => d.target != null)?.target;
  const burnY = burn ? y(burn) : null;
  // Burn label sits above its line, or below it when the line is near the top.
  const burnLabelY = burnY == null ? 0 : burnY - 5 < T ? burnY + 14 : burnY - 5;
  const s = sel != null ? days[sel] : null;
  const label = s ? `${parseKey(s.date).toLocaleDateString(undefined, { weekday: 'short', month: 'short', day: 'numeric' })} · ${s.kcal > 0 ? fmtInt(s.kcal) + ' kcal · ' : ''}${s.early ? 'skipped (settling-in days)' : STATUS_LABEL[s.status]}` : null;

  return html`<div class="ci-chart" ref=${ref}>
    ${W > 0 && html`<svg width=${W} height=${H} viewBox="0 0 ${W} ${H}" role="img"
      aria-label=${`Daily intake for ${n} days against an estimated burn of ${fmtInt(burn)} kcal`}>
      ${ticks.map(v => html`<g key=${'t' + v}>
        <line x1=${L} x2=${W - R} y1=${y(v)} y2=${y(v)} class="ci-grid" />
        <text x=${L - 6} y=${y(v) + 4} class="ci-axis" text-anchor="end">${v >= 1000 ? round(v / 1000, 1) + 'k' : v}</text>
      </g>`)}
      <g class="ci-bars">
        ${days.map((d, i) => {
          if (d.status === 'before') return null;
          const cls = d.early ? 'early' : d.status;
          const h = Math.max(0, y(0) - y(d.kcal));
          const hit = html`<rect x=${L + slot * i} y=${T} width=${slot} height=${H - T - B} class="ci-hit" onClick=${() => setSel(sel === i ? null : i)} />`;
          if (d.kcal <= 0 || h < 2) {
            return html`<g key=${d.date}>${d.status !== 'unlogged' && html`<circle cx=${x(i)} cy=${y(0) - 3} r="3" class=${'ci-dot ' + cls} />`}${hit}</g>`;
          }
          return html`<g key=${d.date}>
            <rect x=${x(i) - bw / 2} y=${y(d.kcal)} width=${bw} height=${h} rx=${Math.min(bw / 2, h / 2)}
              class=${'ci-bar ' + cls + (sel === i ? ' sel' : '')} style=${{ animationDelay: `${i * 18}ms` }} />
            ${hit}
          </g>`;
        })}
      </g>
      <g class="ci-lines">
        ${tpath && html`<path d=${tpath} class="ci-target" fill="none" />`}
        ${burnY != null && html`<line x1=${L} x2=${W - R} y1=${burnY} y2=${burnY} class="ci-burn" />`}
        ${burnY != null && html`<text x=${W - R} y=${burnLabelY} class="ci-axis ci-burn-label" text-anchor="end">burn ${fmtInt(burn)}</text>`}
      </g>
      <text x=${L} y=${H - 5} class="ci-axis">${shortDate(days[0].date)}</text>
      <text x=${W - R} y=${H - 5} class="ci-axis" text-anchor="end">${shortDate(days[n - 1].date)}</text>
    </svg>`}
    <p class="ci-sel" aria-live="polite">${label || html`<span class="ci-legend">
      <span><i class="ci-lg used"></i>used</span><span><i class="ci-lg partial"></i>left out</span>
      <span><i class="ci-lg burn"></i>burn ${fmtInt(burn)}</span><span><i class="ci-lg target"></i>target${lastT ? ' ' + fmtInt(lastT) : ''}</span></span>`}</p>
  </div>`;
}

function ScoreDial({ score, size = 64 }) {
  const stroke = 7, r = (size - stroke) / 2, c = 2 * Math.PI * r, mid = size / 2;
  const tone = scoreBand(score).tone;
  return html`<span class=${'ci-dial ' + tone} style=${{ width: size + 'px', height: size + 'px' }}>
    <svg width=${size} height=${size} viewBox="0 0 ${size} ${size}" aria-hidden="true">
      <circle cx=${mid} cy=${mid} r=${r} class="ci-dial-track" stroke-width=${stroke} fill="none" />
      <circle cx=${mid} cy=${mid} r=${r} class="ci-dial-fill" stroke-width=${stroke} fill="none" stroke-linecap="round"
        stroke-dasharray=${c} stroke-dashoffset=${c * (1 - (score || 0) / 100)} transform="rotate(-90 ${mid} ${mid})"
        style=${{ '--c': c }} />
    </svg>
    <span class="num">${score ?? '—'}</span>
  </span>`;
}

function Change({ label, from, to, unit = '' }) {
  const d = Math.round(to - from);
  return html`<div class="ci-row">
    <span class="ci-row-label">${label}</span>
    <span class="ci-row-vals num">
      ${d === 0 ? html`<b>${fmtInt(to)}${unit}</b><span class="ci-same">no change</span>`
        : html`<span class="ci-from">${fmtInt(from)}</span><${Icon} n="arrow" size=${14} className="ci-arrow" /><b>${fmtInt(to)}${unit}</b>
          <span class="ci-chip">${d > 0 ? '+' : '−'}${fmtInt(Math.abs(d))}</span>`}
    </span>
  </div>`;
}

function PlateauOptions({ plateau, choice, onChoose }) {
  return html`<div class="ci-plateau">
    <div class="ci-plateau-head"><${Icon} n="hourglass" size=${20} /><b>Flat for ${plateau.weeks} weeks</b></div>
    <p class="small">${plateau.message}</p>
    ${plateau.note && html`<p class="small">${plateau.note}</p>`}
    <div class="ci-options" role="radiogroup" aria-label="Plateau options">
      ${plateau.options.map(o => html`<button type="button" role="radio" aria-checked=${choice === o.id}
        class=${'ci-option' + (choice === o.id ? ' on' : '')} onClick=${() => onChoose(choice === o.id ? null : o.id)}>
        <span class="ci-radio" aria-hidden="true"></span>
        <span><b>${o.label}</b><small>${o.sub}</small></span>
      </button>`)}
    </div>
  </div>`;
}

export function CheckInSheet() {
  const pre = useMemo(() => checkInPreview(), []);
  const week = useMemo(() => weekSummary(0), []);
  const [choice, setChoice] = useState(null);
  const p = S.profile;
  const units = S.settings.units;
  const u = wUnit(units);
  const old = pre.prevTargets;
  const t = pre.targets;
  const burn = useCountUp(pre.next, pre.prior);
  const rate = pre.slopeKgPerWeek != null ? toDisplayWeight(pre.slopeKgPerWeek, units) : null;
  const conf = confidenceLabel(pre.confidence);
  const delta = pre.next - pre.prior;
  const changed = delta !== 0 || ['kcal', 'protein', 'carbs', 'fat'].some(k => t[k] !== old[k]);
  const chosen = pre.plateau?.options.find(o => o.id === choice);

  async function done(accept) {
    await applyCheckIn(pre, accept);
    if (choice && (accept || choice === 'audit')) await applyPlateauOption(choice, chosen);
    toast(choice === 'break' && accept ? 'Maintenance break started'
      : choice === 'trim' && accept ? 'Targets updated, with a small trim'
      : accept ? 'Targets updated' : 'Keeping your current targets');
    closeSheet({ saved: true });
  }

  const avgRatio = pre.avgIntake != null && pre.avgTarget ? pre.avgIntake / pre.avgTarget : null;

  return html`<${Sheet} title="Weekly check-in" className="checkin-sheet" footer=${html`
      <button class="btn" onClick=${() => done(false)}>Keep current</button>
      <button class="btn primary grow" onClick=${() => done(true)}>${choice && choice !== 'audit' ? 'Accept both' : changed ? 'Accept new targets' : 'Accept'}</button>`}>

    <header class="ci-hero">
      <div class="ci-hero-main">
        <span class="ci-kicker">${pre.early ? 'Checking in early · ' : ''}${shortDate(pre.window.start || pre.window.from)} – ${shortDate(pre.window.end)}</span>
        <span class="ci-big num">${fmtInt(burn)}<small>kcal/day</small></span>
        <span class="ci-sub">Estimated burn ${delta === 0 ? 'unchanged' : html`<span class="ci-chip">${delta > 0 ? '+' : '−'}${fmtInt(Math.abs(delta))}</span>`}
          ${pre.mode === 'adaptive' ? ` · ${conf} confidence` : pre.mode === 'formula' ? ' · formula estimate' : ' · held'}</span>
      </div>
      <div class="ci-hero-score">
        <${ScoreDial} score=${week.score} />
        <span class="ci-kicker">week score</span>
      </div>
    </header>

    <${IntakeChart} days=${pre.days} burn=${pre.next} />

    <div class="ci-avgs">
      <div><span class="ci-kicker">Avg eaten</span><b class="num">${pre.avgIntake != null ? fmtInt(pre.avgIntake) : '—'}</b>
        <small>${avgRatio != null ? `${avgRatio >= 1 ? '+' : '−'}${Math.round(Math.abs(avgRatio - 1) * 100)}% vs target ${fmtInt(pre.avgTarget)}` : 'no complete days yet'}</small></div>
      <div><span class="ci-kicker">Avg protein</span><b class="num">${pre.avgProtein != null ? fmtInt(pre.avgProtein) + ' g' : '—'}</b>
        <small>target ${fmtInt(old.protein)} g</small></div>
      <div><span class="ci-kicker">Trend</span><b class="num">${rate != null ? signed(rate, 2) : '—'}</b>
        <small>${rate != null ? `${u} a week` : 'needs more weigh-ins'}</small></div>
      <div><span class="ci-kicker">Data used</span><b class="num">${pre.loggedDays}<small> days</small> · ${pre.usedWeighIns}<small> weigh-ins</small></b>
        <small>${pre.partialDays ? `${pre.partialDays} partial left out` : 'no partial days'}</small></div>
    </div>

    <${InsightCards} slot="checkin" />

    <div class="ci-why">
      <span class="field-label">How this was worked out</span>
      <ul>${pre.why.map(w => html`<li>${w}</li>`)}</ul>
      ${pre.mode === 'adaptive' && pre.observed != null && html`<p class="small muted">Your data alone says about ${fmtInt(pre.observed)} kcal a day
        (average eaten ${rate != null && rate < 0 ? 'plus' : 'minus'} the energy in your trend change). Tally moves part of the way each week${pre.capped ? `, at most ${CAP} kcal` : ''}.</p>`}
    </div>

    ${pre.plateau && html`<${PlateauOptions} plateau=${pre.plateau} choice=${choice} onChoose=${setChoice} />`}

    <div class="ci-proposal">
      <span class="field-label">${changed ? 'Proposed targets' : 'Your targets'}</span>
      <${Change} label="Burn" from=${pre.prior} to=${pre.next} />
      <${Change} label="Calories" from=${old.kcal} to=${t.kcal} />
      <${Change} label="Protein" from=${old.protein} to=${t.protein} unit=" g" />
      <${Change} label="Carbs" from=${old.carbs} to=${t.carbs} unit=" g" />
      <${Change} label="Fat" from=${old.fat} to=${t.fat} unit=" g" />
    </div>

    ${t.break && html`<${Note} tone="info" icon="calendar">You’re on a maintenance break until ${shortDate(p.phase.until)}, so calories match your burn.<//>`}
    ${t.maintenance && html`<${Note} tone="good">You’re at your goal weight. These targets hold it, and stay put unless your trend drifts more than about ${units === 'imperial' ? '2 lb' : '1 kg'} above goal.<//>`}
    ${t.tapered && html`<${Note} tone="info">You’re close to goal, so the deficit eases off over the last stretch.<//>`}
    ${t.floored && html`<${Note} tone="warn">Your calories are at the safe minimum, so the pace will be a bit slower than planned.<//>`}
    ${p.manualTargets && html`<p class="muted small">You set targets by hand, so only the burn estimate updates. Change targets in Settings.</p>`}
  <//>`;
}

// Opened from the Plan card when the trend has been flat.
export function PlateauSheet() {
  const pl = useMemo(() => plateauState(), []);
  async function pick(o) {
    await applyPlateauOption(o.id, o);
    toast(o.id === 'trim' ? `Calories trimmed by ${o.kcal}` : o.id === 'break' ? 'Maintenance break started' : 'Audit week: log everything, even bites');
    closeSheet({ saved: true });
  }
  if (!pl) {
    return html`<${Sheet} title="Plateau"><p>Your trend is moving, so there’s nothing to fix right now.</p><//>`;
  }
  return html`<${Sheet} title="Trend is flat">
    <p>${pl.message}</p>
    <div class="ci-options">
      ${pl.options.map(o => html`<button type="button" class="ci-option" onClick=${() => pick(o)}>
        <${Icon} n=${o.id === 'trim' ? 'minus' : o.id === 'break' ? 'calendar' : 'list'} size=${20} />
        <span><b>${o.label}</b><small>${o.sub}</small></span>
        <${Icon} n="right" size=${18} />
      </button>`)}
    </div>
    <p class="muted small">Based on ${pl.fullDays} complete days and the weigh-ins over ${pl.weeks} weeks. Water and salt can hide fat loss for a while; this is a pattern, not proof.</p>
  <//>`;
}
