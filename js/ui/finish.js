// The top of Progress: when you'll get there, how sure that is, and how far you've come (js/finish.js does the math).
import { html, useEffect } from '../preact.js';
import { S } from '../store.js';
import { finishState, noteMilestones } from '../finish.js';
import { checkInDue, canCheckInEarly, daysToCheckIn } from '../goals.js';
import { celebrateMilestone } from './celebrate.js';
import { Icon } from './icons.js';
import { openSheet } from './nav.js';
import { fmtW, wUnit, parseKey, shortDate, daysBetween, todayKey } from '../util.js';

const when = d => parseKey(d).toLocaleDateString(undefined, { month: 'long', day: 'numeric', year: daysBetween(todayKey(), d) > 300 ? 'numeric' : undefined });

export function FinishCard() {
  useEffect(() => { const m = noteMilestones(); if (m) celebrateMilestone(m); }, [S.weights, S.profile.goalWeightKg]);
  const f = finishState();
  const units = S.settings.units, u = wUnit(units), p = S.profile;
  const w = kg => fmtW(kg, units);
  const due = checkInDue();
  const st = f.status;
  const early = f.est && !f.est.ready;
  const lost = p.startWeightKg - f.kg;

  return html`<section class="finish" aria-label="Where you're headed">
    ${st.sheet ? html`<button class=${'fin-status ' + st.tone} onClick=${() => openSheet(st.sheet)}>${st.text}<${Icon} n="right" size=${14} /></button>`
      : html`<span class=${'fin-status ' + st.tone}>${st.text}</span>`}
    ${f.reached ? html`<h2 class="fin-date">You’re there</h2><p class="fin-sub">Your targets now hold you at ${w(p.goalWeightKg)} ${u}.</p>`
      : f.date ? html`<h2 class="fin-date">Around ${when(f.date)}</h2>
          <p class="fin-sub">${f.from ? html`Likely ${shortDate(f.from)} – ${shortDate(f.to)} at this pace.`
            : f.est?.ready ? html`Estimated from ${f.est.days} logged days. A weigh-in now and then makes it sharper.`
            : f.basis === 'plan' ? 'If you keep to your plan. Your own results take over as you go.' : 'At your current pace.'}
            ${f.moved ? html` <b class=${f.moved < 0 ? 'good' : ''}>${Math.abs(f.moved)} days ${f.moved < 0 ? 'sooner' : 'later'} than at your last check-in.</b>` : ''}</p>`
      : html`<h2 class="fin-date">${st.text === 'Drifting up' ? 'No date just now' : 'Holding steady'}</h2>
          <p class="fin-sub">${st.sheet ? 'This happens to nearly everyone. There are three simple ways through.' : 'A date comes back once your trend is heading down. The weekly check-in will adjust.'}</p>`}

    <div class="fin-bar" role="img" aria-label=${`${w(lost)} ${u} down, ${w(f.toGo)} ${u} to go`}>
      <span class="fin-track"><i style=${{ width: f.pct * 100 + '%' }}></i>
        ${f.milestones.filter(m => m.kind !== 'goal').map(m => html`<s key=${m.id} class=${m.kg >= f.kg ? 'on' : ''} style=${{ left: m.at * 100 + '%' }}></s>`)}
        <em style=${{ left: f.pct * 100 + '%' }}></em></span>
      <span class="fin-ends num"><span>${w(p.startWeightKg)}</span><b>${f.est ? '~' : ''}${w(f.kg)} ${u}</b><span>${w(p.goalWeightKg)}</span></span>
    </div>

    ${f.next && !f.reached && html`<p class="fin-next"><${Icon} n="star" size=${16} /><span>Next: <b>${f.next.kind === 'half' ? 'halfway' : f.next.kind === 'goal' ? 'your goal' : `${f.next.v} ${u}`}</b>${f.next.around && f.next.kind !== 'goal' ? `, around ${shortDate(f.next.around)}` : ''}</span></p>`}
    ${due ? html`<button class="btn primary block" onClick=${() => openSheet('checkin')}><${Icon} n="spark" size=${20} /> Weekly check-in is ready</button>`
      : canCheckInEarly() ? html`<button class="btn block" onClick=${() => openSheet('checkin')}>Check in now</button>`
      : early ? html`<p class="fin-foot">${daysToCheckIn()} day${daysToCheckIn() === 1 ? '' : 's'} until your first check-in</p>` : null}
  </section>`;
}
