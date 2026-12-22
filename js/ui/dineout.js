// Dine out: past orders and places first, one tap to log again. Only a new order needs the AI service.
import { html, useState, useMemo } from '../preact.js';
import { S } from '../store.js';
import { pastOrders, pastPlaces } from '../orders.js';
import { FoodRow, PlateFooter, addToPlate } from './add.js';
import { quickLog } from './quicklog.js';
import { Sheet, once } from './common.js';
import { Icon } from './icons.js';
import { openSheet, reopen } from './nav.js';
import { mealLabel, prettyDate, shortDate } from '../util.js';

// A finished lookup you set aside comes back instead of being thrown away.
function newOrder(props) {
  const kept = (S.ui.parked || []).find(s => s.type === 'restaurant' && s.dirty === 'keep');
  if (kept) reopen(kept.key); else openSheet('restaurant', props);
}

export function openDineOut(props) {
  if (pastOrders(props.meal).length) openSheet('dine-out', props); else newOrder(props);
}

const orders = n => `${n} order${n === 1 ? '' : 's'}`;

export function DineOutSheet({ meal, date }) {
  const [place, setPlace] = useState(null); // a place's key, or null for the first page
  const [all, setAll] = useState(false);
  // Chosen once, so rows never move while you tap +.
  const list = useMemo(() => pastOrders(meal), [meal]);
  const places = useMemo(() => pastPlaces(meal), [meal]);
  const added = new Set((S.ui.plate || []).map(id => S.entries.find(e => e.id === id)?.foodId));
  const at = places.find(p => p.key === place);
  const day = prettyDate(date) === 'Today' ? '' : ` · ${prettyDate(date)}`;

  const row = (o, sub) => html`<${FoodRow} key=${o.food.id} food=${o.food} sub=${sub} noBrand=${!!at} added=${added.has(o.food.id)}
    onOpen=${() => openSheet('restaurant', { meal, date, food: o.food })}
    onQuick=${() => once(async () => { const made = await quickLog(o.food, { date, meal }); S.ui.date = date; addToPlate([made]); })} />`;
  const when = o => (o.count > 1 ? `${o.count} times` : prettyDate(o.last));

  const go = label => html`<button class=${'btn grow' + (added.size ? '' : ' primary')} onClick=${() => newOrder({ meal, date, place: at?.name })}><${Icon} n="search" size=${18} /> ${label}</button>`;
  const footer = html`${at && html`<button class="btn" onClick=${() => setPlace(null)}>Back</button>`}
    ${go(at ? 'New order here' : 'New order')}${added.size > 0 && html`<${PlateFooter} compact />`}`;

  if (at) {
    return html`<${Sheet} key="place" title=${at.name} className="log-panel" full footer=${footer}>
      <section class="group first">${at.orders.map(o => row(o, when(o)))}</section><//>`;
  }
  const shown = all || places.length <= 6 ? places : places.slice(0, 5);
  return html`<${Sheet} key="home" title=${`Dine out · ${mealLabel(meal)}${day}`} className="log-panel" full footer=${footer}>
    <section class="group first"><h3 class="group-title">Order again</h3>${list.slice(0, 3).map(o => row(o, when(o)))}</section>
    ${places.length > 0 && html`<section class="group"><h3 class="group-title">Your places</h3>
      <div class="menu-group">${shown.map(p => html`<button key=${p.key} class="menu-row" onClick=${() => setPlace(p.key)}>
        <span class="menu-main"><b>${p.name}</b><small>${orders(p.orders.length)} · last ${shortDate(p.last)}</small></span><${Icon} n="right" size=${18} /></button>`)}</div>
      ${shown.length < places.length && html`<button class="show-all" onClick=${() => setAll(true)}>Show all ${places.length} places</button>`}
    </section>`}
  <//>`;
}
