// "Your plan" card for Progress: estimated burn, current targets, the next check-in, and any plateau or break.
import { html, useEffect } from '../preact.js';
import { S, toast } from '../store.js';
import { checkInDue, daysToCheckIn, canCheckInEarly, plateauState, onBreak, endBreak, endExpiredBreak, paceOf, confidenceLabel } from '../goals.js';
import { Icon } from './icons.js';
import { openSheet } from './nav.js';
import { useCountUp } from './checkin.js';
import { fmtInt, shortDate, addDays, todayKey, daysBetween } from '../util.js';

function CheckInRow() {
  const due = checkInDue();
  const early = canCheckInEarly();
  const left = daysToCheckIn();
  if (due) {
    return html`<button class="btn primary block" onClick=${() => openSheet('checkin')}>
      <${Icon} n="spark" size=${20} /> Check in now</button>`;
  }
  return html`<div class="plan-next">
    <span class="plan-dots" aria-hidden="true">${[...Array(7)].map((_, i) => html`<i class=${i < 7 - left ? 'on' : ''}></i>`)}</span>
    <span class="plan-next-text">Next check-in in <b class="num">${left}</b> day${left === 1 ? '' : 's'}</span>
    ${early && html`<button class="btn small" onClick=${() => openSheet('checkin')}>Check in now</button>`}
  </div>`;
}

export function PlanCard() {
  const p = S.profile;
  useEffect(() => { endExpiredBreak().catch(console.warn); }, []);
  const burn = useCountUp(p?.tdee ?? 0, Math.round((p?.tdee ?? 0) * 0.9));
  if (!p) return null;
  const t = p.targets;
  const brk = onBreak(p);
  const plateau = brk ? null : plateauState();
  const last = (S.meta.checkIns || []).filter(r => r.mode).at(-1);
  const conf = last?.mode === 'adaptive' ? confidenceLabel(last.confidence) : null;
  const status = brk ? 'Maintenance break'
    : t.maintenance ? 'Holding at goal'
    : `${paceOf(p).label} pace${t.tapered ? ', easing off near goal' : ''}`;

  async function stopBreak() {
    await endBreak();
    toast('Break ended. Back to your deficit');
  }

  return html`<section class="card plan-card">
    <header class="card-head">
      <h2>Your plan</h2>
      <button class="link" onClick=${() => openSheet('targets-info')}>How targets work</button>
    </header>

    <div class="plan-burn">
      <span class="plan-big num">${fmtInt(burn)}<small>kcal/day</small></span>
      <span class="plan-sub">Estimated burn · ${p.tdeeSource === 'adaptive'
        ? `calibrated to you${conf ? ` (${conf} confidence)` : ''}`
        : 'formula for now, calibrates after ~2 weeks'}</span>
    </div>

    <button class="plan-targets" onClick=${() => openSheet('targets-info')} aria-label="Your daily targets. How they’re set">
      <span class="plan-t kcal"><b class="num">${fmtInt(t.kcal)}</b><small>kcal</small></span>
      <span class="plan-t protein"><b class="num">${fmtInt(t.protein)}</b><small>protein g</small></span>
      <span class="plan-t carbs"><b class="num">${fmtInt(t.carbs)}</b><small>carbs g</small></span>
      <span class="plan-t fat"><b class="num">${fmtInt(t.fat)}</b><small>fat g</small></span>
    </button>
    <p class="plan-status"><${Icon} n=${brk ? 'calendar' : t.maintenance ? 'target' : 'trendDown'} size=${16} /> ${status}${p.manualTargets ? ' · targets set by hand' : ''}</p>

    ${brk && html`<div class="plan-flag info">
      <${Icon} n="calendar" size=${20} />
      <div><b>Break until ${shortDate(addDays(brk.until, -1))}</b>
        <small>${daysBetween(todayKey(), brk.until)} days left at maintenance (${fmtInt(t.kcal)} kcal). Your deficit picks back up after.</small></div>
      <button class="btn small" onClick=${stopBreak}>End now</button>
    </div>`}
    ${plateau && html`<button class="plan-flag warn" onClick=${() => openSheet('plateau')}>
      <${Icon} n="hourglass" size=${20} />
      <div><b>Trend flat for ${plateau.weeks} weeks</b><small>${plateau.fullDays} of ${plateau.days} days logged near target. See three ways through.</small></div>
      <${Icon} n="right" size=${18} />
    </button>`}

    <${CheckInRow} />
  </section>`;
}
