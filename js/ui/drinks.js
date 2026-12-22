// Zero-sugar drinks on Today (a count against your daily limit) and the screen that explains the limit.
import { html } from '../preact.js';
import { S, saveSettings } from '../store.js';
import { zeroDrinksOn, zeroDrinkLimit, fmtCans, caffeineOn, CAFFEINE_LIMIT } from '../drinks.js';
import { Sheet, Seg } from './common.js';
import { Icon } from './icons.js';
import { TallyMarks } from './tally.js';
import { openSheet } from './nav.js';
import { fmtInt, todayKey, prettyDate } from '../util.js';

export const LIMIT_OPTIONS = [
  { value: 0, label: 'Off' }, { value: 1, label: '1' }, { value: 2, label: '2' }, { value: 3, label: '3' },
];

// Today's status strip: marks for each drink, faint ones for what's left of the limit.
export function DrinksCell({ date }) {
  const limit = zeroDrinkLimit();
  const c = zeroDrinksOn(date);
  if (!limit || c < 0.05) return null;
  const state = c > limit + 0.05 ? ' over' : c > limit - 0.05 ? ' at' : '';
  const part = Math.abs(c - Math.round(c)) > 0.05;
  return html`<button class=${'st-cell drinks' + state} onClick=${() => openSheet('zero-drinks', { date })}
    aria-label=${`${fmtCans(c)} of ${limit} zero-sugar drinks. What counts and why`}>
    <${Icon} n="can" size=${18} /><${TallyMarks} n=${c} total=${limit} limit=${limit} size=${15} />${part && html`<b class="num">${fmtCans(c)}</b>`}
  </button>`;
}

const SOURCES = [
  ['Coca-Cola: caffeine in Coke Zero Sugar and Diet Coke', 'https://www.coca-cola.com/us/en/brands/diet-coke/products/original'],
  ['FDA: how much caffeine is too much', 'https://www.fda.gov/consumers/consumer-updates/spilling-beans-how-much-caffeine-too-much'],
  ['Drake et al. 2013: caffeine 0, 3 or 6 hours before bed', 'https://pmc.ncbi.nlm.nih.gov/articles/PMC3805807'],
  ['Nedeltcheva et al. 2010: short sleep and fat loss on a diet', 'https://pubmed.ncbi.nlm.nih.gov/20921542/'],
  ['WHO 2023 guideline on non-sugar sweeteners', 'https://www.who.int/news/item/15-05-2023-who-advises-not-to-use-non-sugar-sweeteners-for-weight-control-in-newly-released-guideline'],
  ['WHO/IARC 2023: aspartame assessments', 'https://www.who.int/news/item/14-07-2023-aspartame-hazard-and-risk-assessment-results-released'],
  ['UEG Week 2025: sweetened drinks and fatty liver (observational)', 'https://www.eurekalert.org/news-releases/1100130'],
  ['Sugar-free cola and tooth-surface pH by drinking method', 'https://pubmed.ncbi.nlm.nih.gov/15560830/'],
];

export function ZeroDrinksSheet({ date = todayKey() }) {
  const limit = zeroDrinkLimit();
  const c = zeroDrinksOn(date);
  const caf = caffeineOn(date);
  const day = prettyDate(date) === 'Today' ? 'today' : prettyDate(date);
  return html`<${Sheet} title="Zero-sugar drinks">
    <div class="drinks-today">
      <div class=${limit && c > limit + 0.05 ? 'over' : ''}><span class="dt-num"><b>${fmtCans(c)}</b>${limit ? ` of ${limit}` : ''}</span><small>zero-sugar drinks ${day}</small></div>
      <div class=${caf > CAFFEINE_LIMIT ? 'over' : ''}><span class="dt-num"><b>${fmtInt(caf)}</b> mg</span><small>caffeine ${day} (limit ${CAFFEINE_LIMIT})</small></div>
    </div>

    <div class="field">
      <span class="field-label">Daily limit</span>
      <${Seg} label="Daily limit for zero-sugar drinks" value=${limit} onChange=${v => saveSettings({ zeroDrinkLimit: v })} options=${LIMIT_OPTIONS} />
      <span class="field-hint">Counted in 12 oz cans, so a 20 oz bottle is 1.7. Diet and zero-sugar sodas, sugar-free energy and sports drinks all count.</span>
    </div>

    <h3 class="drinks-h">Zero calories, but not nothing</h3>
    <ul class="drinks-why">
      <li><b>Better than regular soda.</b> Swapping sugary soda for diet helps weight loss about as much as switching to water. That swap is worth keeping.</li>
      <li><b>Caffeine and sleep.</b> Coke Zero has 34 mg a can, Diet Coke 46 mg. In one study, caffeine even 6 hours before bed cut sleep by over an hour. And in another, dieters who slept 5½ hours instead of 8½ lost less of their weight as fat and more as muscle.</li>
      <li><b>Teeth.</b> These drinks are acidic. Sipping one for hours keeps your teeth in acid the longest; finishing it with a meal is easier on them.</li>
      <li><b>Cravings.</b> The evidence is mixed, but sweet drinks can keep a sweet tooth going. A 2025 study found the sweetener sucralose raised hunger signals in the brain. Coke Zero uses aspartame and acesulfame-K instead, which that study didn’t test.</li>
      <li><b>The cautious view.</b> The WHO advises against relying on sweeteners for weight control, and a large 2025 study linked more than about a can a day of diet drinks with a higher risk of fatty liver. Both are associations, not proof, but they point the same way: fewer is better.</li>
      <li><b>Aspartame itself isn’t the issue here.</b> After the WHO’s cancer agency listed it as “possibly carcinogenic” in 2023, the safe daily intake stayed the same: about 9–14 cans a day for a 70 kg adult.</li>
    </ul>

    <h3 class="drinks-h">Easy ways to stay under</h3>
    <ul class="drinks-why tips">
      <li>Have it with a meal rather than sipping all afternoon.</li>
      <li>After about 2 pm, switch to a caffeine-free one (Sprite Zero, Caffeine-Free Diet Coke) or sparkling water.</li>
      <li>Plain sparkling water with lemon or lime gives the fizz without the sweetener.</li>
    </ul>

    <details class="more">
      <summary>Sources</summary>
      <ul class="drinks-sources">${SOURCES.map(([t, u]) => html`<li><a href=${u} target="_blank" rel="noopener">${t}</a></li>`)}</ul>
    </details>
  <//>`;
}
