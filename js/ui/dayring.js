// The day at a glance: calories on the outer ring, protein on the inner one, and what's left in words.
// Shared by Today and Counter mode. While a food is open beside it (unfolded), it also shows where that food would
// take you: S.ui.preview = { key, date, n } is set by the food page and drawn as a pale "ghost" on both rings.
import { html, useState, useEffect } from '../preact.js';
import { S } from '../store.js';
import { CAL_BAND } from '../week.js';
import { RollNumber } from './common.js';
import { fmtInt } from '../util.js';

const reduced = () => matchMedia('(prefers-reduced-motion: reduce)').matches;

// The food being looked at right now, if it's for this day.
export function ghostFor(date) {
  const p = S.ui.preview;
  return p && p.date === date && S.ui.sheets.at(-1)?.key === p.key ? p.n : null;
}

// Within 10% over is still on target everywhere in the app; past that it's worth a color.
export const overState = (kcal, target) => (kcal <= target ? '' : kcal <= target * (1 + CAL_BAND) ? 'near' : 'over');

function Arc({ r, sw, frac, cls }) {
  const c = 2 * Math.PI * r;
  return html`<circle cx="88" cy="88" r=${r} class=${cls} stroke-width=${sw} fill="none" stroke-linecap="round"
    stroke-dasharray=${c} stroke-dashoffset=${c * (1 - Math.max(0, Math.min(1, frac)))} transform="rotate(-90 88 88)" />`;
}

export function DayRing({ tot, t, ghost }) {
  const [shown, setShown] = useState(reduced());
  useEffect(() => { if (!shown) requestAnimationFrame(() => requestAnimationFrame(() => setShown(true))); }, []);
  const k = shown ? tot.kcal / (t.kcal || 1) : 0;
  const p = shown ? tot.p / (t.protein || 1) : 0;
  const gk = ghost ? (tot.kcal + ghost.kcal) / (t.kcal || 1) : 0;
  const gp = ghost ? (tot.p + ghost.p) / (t.protein || 1) : 0;
  const now = tot.kcal + (ghost?.kcal || 0);
  const left = t.kcal - now;
  const state = overState(now, t.kcal);
  return html`<div class="ring-wrap">
    <svg class="ring" viewBox="0 0 176 176" aria-hidden="true">
      <circle cx="88" cy="88" r="80" class="ring-track" stroke-width="15" fill="none" />
      <circle cx="88" cy="88" r="62" class="ring-track p" stroke-width="9" fill="none" />
      ${ghost && html`<${Arc} r=${80} sw=${15} frac=${gk} cls=${'ring-ghost' + (gk > 1 + CAL_BAND ? ' over' : '')} />
        <${Arc} r=${62} sw=${9} frac=${gp} cls="ring-ghost p" />`}
      ${tot.kcal > 0 && html`<${Arc} r=${80} sw=${15} frac=${k} cls="ring-fill" />`}
      ${tot.p > 0 && html`<${Arc} r=${62} sw=${9} frac=${p} cls="ring-fill p" />`}
      ${k > 1 && html`<${Arc} r=${80} sw=${15} frac=${k - 1} cls=${'ring-fill lap ' + overState(tot.kcal, t.kcal)} />`}
    </svg>
    <div class="ring-center">
      <span class=${'ring-num num ' + state}><${RollNumber} value=${Math.abs(left)} duration=${ghost ? 250 : 500} /></span>
      <span class="ring-label">${left < 0 ? 'kcal over' : 'kcal left'}${ghost ? html`<br />after this` : ''}</span>
    </div>
  </div>`;
}

const Mini = ({ cls, label, v, target, add }) => html`<span class=${'mini ' + cls}>
  <span class="mini-top"><span>${label}</span><span class="num"><b>${fmtInt(v + (add || 0))}</b>/${fmtInt(target)}</span></span>
  <span class="mini-bar"><i style=${{ width: Math.min(1, v / (target || 1)) * 100 + '%' }}></i>
    ${add > 0 && html`<i class="ghost" style=${{ width: Math.min(1, (v + add) / (target || 1)) * 100 + '%' }}></i>`}</span>
</span>`;

export function DayNumbers({ tot, t, ghost }) {
  const pLeft = Math.round(t.protein - tot.p - (ghost?.p || 0));
  return html`<span class="day-nums">
    ${pLeft > 0 ? html`<span class="dn-p"><b class="num"><${RollNumber} value=${pLeft} duration=${ghost ? 250 : 500} /><small> g</small></b><span>protein to go</span></span>`
      : html`<span class="dn-p met"><b class="num">${fmtInt(tot.p + (ghost?.p || 0))}<small> g</small></b><span>protein goal met</span></span>`}
    <span class="dn-minis">
      <${Mini} cls="carbs" label="Carbs" v=${tot.c} target=${t.carbs} add=${ghost?.c} />
      <${Mini} cls="fat" label="Fat" v=${tot.f} target=${t.fat} add=${ghost?.f} />
    </span>
    <span class="dn-eaten"><b class="num">${fmtInt(tot.kcal)}</b> of ${fmtInt(t.kcal)} kcal eaten</span>
  </span>`;
}
