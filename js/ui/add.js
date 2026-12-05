import { html, useState, useMemo } from '../preact.js';
import { S, recentFoods, addEntry, deleteEntry, upsertFood, toast } from '../store.js';
import { usdaSearch, offSearch, hasUsdaKey, nutrientsFor, findUnit, defaultAmount, amountText } from '../sources.js';
import { searchLocal, remoteQuery } from '../search.js';
import { Sheet, MealPicker, Note, FoodTile } from './common.js';
import { nameParts } from '../foodicon.js';
import { Icon } from './icons.js';
import { openSheet, replaceSheet, goTo, closeAllSheets } from './nav.js';
import { openAi } from './ai.js';
import { logSavedMeal } from './meals.js';
import { fmtInt, fmtG, mealLabel, mealForTime, prettyDate, addDays, todayKey } from '../util.js';

function preview(food) {
  const a = defaultAmount(food);
  const u = findUnit(food, a.unit);
  return { n: nutrientsFor(food.per100, a.qty * u.g), text: amountText(a.qty, u), a, u };
}

// Recent foods, ranked for the meal you're adding to: what you usually have at this meal comes first.
function rankForMeal(list, meal) {
  const since = addDays(todayKey(), -30);
  const atMeal = new Map();
  const anyMeal = new Map();
  for (const e of S.entries) {
    if (!e.foodId || e.date < since) continue;
    anyMeal.set(e.foodId, (anyMeal.get(e.foodId) || 0) + 1);
    if (e.meal === meal) atMeal.set(e.foodId, (atMeal.get(e.foodId) || 0) + 1);
  }
  const score = (f, i) => 3 * (atMeal.get(f.id) || 0) + 0.3 * (anyMeal.get(f.id) || 0) + (list.length - i) * 0.05;
  return list.map((f, i) => ({ f, s: score(f, i) })).sort((a, b) => b.s - a.s).map(x => x.f);
}

function FoodRow({ food, onOpen, onQuick, sub, added }) {
  const p = preview(food);
  const { title, detail } = nameParts(food.name);
  return html`<div class="row">
    <${FoodTile} food=${food} />
    <button class="row-main" onClick=${onOpen}>
      <span class="row-name">${title}</span>
      <span class="row-sub">${[food.brand, detail, sub ?? p.text].filter(Boolean).join(' · ')}</span>
    </button>
    <span class="row-kcal"><b>${fmtInt(p.n.kcal)}</b><small>${fmtG(p.n.p)}g P</small></span>
    ${onQuick && html`<button class=${'row-add' + (added ? ' done' : '')} onClick=${onQuick} aria-label=${'Quick add ' + food.name}><${Icon} n=${added ? 'check' : 'plus'} size=${20} /></button>`}
  </div>`;
}

function MealRow({ m, onOpen, onQuick }) {
  const kcal = m.items.reduce((s, i) => s + i.n.kcal, 0);
  const p = m.items.reduce((s, i) => s + i.n.p, 0);
  return html`<div class="row">
    <${FoodTile} food=${m.items[0] || m} />
    <button class="row-main" onClick=${onOpen}>
      <span class="row-name">${m.name}</span>
      <span class="row-sub">${m.items.length} item${m.items.length > 1 ? 's' : ''} · ${m.items.slice(0, 3).map(i => i.name).join(', ')}</span>
    </button>
    <span class="row-kcal"><b>${fmtInt(kcal)}</b><small>${fmtG(p)}g P</small></span>
    <button class="row-add" onClick=${onQuick} aria-label=${'Add ' + m.name}><${Icon} n="plus" size=${20} /></button>
  </div>`;
}

export function AddSheet({ meal: m0, date: d0 }) {
  const [meal, setMeal] = useState(m0 || mealForTime());
  const date = d0 || S.ui.date;
  const [q, setQ] = useState('');
  const [submitted, setSubmitted] = useState('');
  const [res, setRes] = useState({});
  const [errs, setErrs] = useState({});

  // The Plate: everything logged while this sheet is open, from + or from a food's page. Undone items drop off.
  useState(() => { S.ui.plate = []; });
  const added = (S.ui.plate || []).map(id => S.entries.find(e => e.id === id)).filter(Boolean);
  // Ranked once per meal choice, so rows never jump around while you tap +.
  const recents = useMemo(() => rankForMeal(recentFoods(40), meal), [meal]);
  const local = useMemo(() => searchLocal(q), [q, S.foodsVersion, S.meals]);
  const meals = useMemo(() => [...S.meals].sort((a, b) => b.usedAt - a.usedAt), [S.meals]);

  function search(e) {
    e?.preventDefault();
    const query = remoteQuery(q);
    if (query.length < 2) return;
    document.activeElement?.blur?.();
    setSubmitted(q.trim());
    setErrs({});
    const jobs = { generic: () => usdaSearch(query, 'generic'), packaged: () => offSearch(query) };
    if (hasUsdaKey()) jobs.branded = () => usdaSearch(query, 'branded');
    setRes(Object.fromEntries(Object.keys(jobs).map(k => [k, 'loading'])));
    for (const [k, run] of Object.entries(jobs)) {
      run()
        .then(list => setRes(r => ({ ...r, [k]: list })))
        .catch(err => {
          setRes(r => ({ ...r, [k]: [] }));
          setErrs(x => ({ ...x, [k]: err.code || 'error' }));
        });
    }
  }

  async function quickAdd(food) {
    const p = preview(food);
    const saved = await upsertFood({ ...food, last: p.a });
    const made = await addEntry({
      date, meal, foodId: saved.id, name: food.name, brand: food.brand || '',
      qty: p.a.qty, unit: p.u.key, unitLabel: p.u.label, amount: p.text, grams: p.a.qty * p.u.g, n: p.n,
    });
    S.ui.date = date;
    S.ui.plate = [...(S.ui.plate || []), made.id];
    // Clear the search so the next food can be typed straight away.
    if (q.trim()) { setQ(''); setSubmitted(''); setRes({}); }
    toast(`Added to ${mealLabel(meal)} · ${fmtInt(p.n.kcal)} kcal`, { label: 'Undo', fn: () => deleteEntry(made.id) });
  }
  const addedIds = new Set(added.map(e => e.foodId));
  const addedKcal = added.reduce((s, e) => s + e.n.kcal, 0);

  const open = food => openSheet('food', { food, meal, date, fromLog: true });
  const openMeal = m => openSheet('meal-template', { id: m.id, meal, date });
  const showingResults = submitted && q.trim() === submitted;
  const anyLocal = local.common.length + local.meals.length + local.yours.length > 0;

  const group = (key, title, note) => {
    const v = res[key];
    if (v === undefined) return null;
    return html`<section class="group">
      <h3 class="group-title">${title}${note && html`<span class="muted"> · ${note}</span>`}</h3>
      ${v === 'loading' ? html`<div class="row-skel"></div><div class="row-skel"></div>`
        : v.length ? v.map(f => html`<${FoodRow} key=${f.id} food=${f} onOpen=${() => open(f)} onQuick=${() => quickAdd(f)} added=${addedIds.has(f.id)} />`)
        : html`<p class="muted small">${errs[key] === 'rate' ? 'Hourly limit reached for this source. Add your free USDA key in Settings to lift it.'
            : errs[key] ? 'Couldn’t reach this source right now.' : 'No matches.'}</p>`}
    </section>`;
  };

  const localGroups = html`
    ${local.common.length > 0 && html`<section class="group"><h3 class="group-title">Common foods <span class="muted">· USDA & label data</span></h3>
      ${local.common.map(f => html`<${FoodRow} key=${f.id} food=${f} onOpen=${() => open(f)} onQuick=${() => quickAdd(f)} added=${addedIds.has(f.id)} />`)}</section>`}
    ${local.meals.length > 0 && html`<section class="group"><h3 class="group-title">Saved meals</h3>
      ${local.meals.map(m => html`<${MealRow} key=${m.id} m=${m} onOpen=${() => openMeal(m)} onQuick=${() => logSavedMeal(m, { meal, date })} />`)}</section>`}
    ${local.yours.length > 0 && html`<section class="group"><h3 class="group-title">Your foods</h3>
      ${local.yours.map(f => html`<${FoodRow} key=${f.id} food=${f} onOpen=${() => open(f)} onQuick=${() => quickAdd(f)} added=${addedIds.has(f.id)} />`)}</section>`}`;

  // The Plate: what you've added so far, with a running total. Only Done closes the sheet.
  const footer = added.length > 0 && html`<div class="plate">
      <div class="plate-tiles" aria-hidden="true">${added.slice(-5).map(e => html`<${FoodTile} food=${e} />`)}</div>
      <button class="btn primary grow" onClick=${() => closeAllSheets()}>Done <span class="btn-sub num">${added.length} added · ${fmtInt(addedKcal)} kcal</span></button>
    </div>`;

  return html`<${Sheet} title=${`Log · ${mealLabel(meal)}${prettyDate(date) === 'Today' ? '' : ` · ${prettyDate(date)}`}`} full className="add-sheet" footer=${footer}>
    <form class="searchbar" onSubmit=${search} role="search">
      <${Icon} n="search" size=${20} />
      <input type="search" placeholder="Search foods, brands, meals" value=${q} enterkeyhint="search"
        onInput=${e => setQ(e.currentTarget.value)} aria-label="Search foods" />
      <button type="button" class="icon-btn mic-inline" onClick=${() => openSheet('voice', { meal, date })} aria-label="Say what you ate">
        <${Icon} n="mic" size=${20} /></button>
    </form>

    ${!q.trim() && html`<div class="quick-actions">
      <button class="qa" onClick=${() => replaceSheet('scanner', { meal, date })}><${Icon} n="scan" /><span>Scan</span></button>
      <button class="qa" onClick=${() => openSheet('voice', { meal, date })}><${Icon} n="mic" /><span>Voice</span></button>
      <button class="qa" onClick=${() => openAi('photo', { meal, date })}><${Icon} n="camera" /><span>Photo</span></button>
      <button class="qa" onClick=${() => openAi('restaurant', { meal, date })}><${Icon} n="store" /><span>Dine out</span></button>
      <button class="qa" onClick=${() => openSheet('quick', { meal, date })}><${Icon} n="bolt" /><span>Quick add</span></button>
      <button class="qa" onClick=${() => openSheet('label', { meal, date, then: 'food' })}><${Icon} n="label" /><span>Create</span></button>
    </div>`}

    <div class=${'meal-pick' + (q.trim() ? ' searching' : '')}><span class="field-label">Adding to</span><${MealPicker} value=${meal} onChange=${setMeal} /></div>

    ${showingResults ? html`
      ${localGroups}
      ${group('generic', 'Basic foods', 'USDA lab data')}
      ${group('branded', 'Brands', 'USDA manufacturer data')}
      ${group('packaged', 'Products', 'Open Food Facts')}
      ${!hasUsdaKey() && html`<${Note} tone="info">Searching on USDA’s shared demo key (about 10 lookups an hour).
        <button class="link" onClick=${() => goTo('settings', 'food-data')}>Add your free key</button> for reliable results.<//>`}
    ` : q.trim() ? html`
      ${localGroups}
      <button class="row search-go" onClick=${search}><${Icon} n="search" size=${18} />
        <span>${anyLocal ? 'Not it? ' : ''}Search USDA and Open Food Facts for “${q.trim()}”</span></button>
    ` : html`
      ${meals.length > 0 && html`<section class="group"><h3 class="group-title">Saved meals</h3>
        ${meals.slice(0, 6).map(m => html`<${MealRow} key=${m.id} m=${m} onOpen=${() => openMeal(m)} onQuick=${() => logSavedMeal(m, { meal, date })} />`)}</section>`}
      ${recents.length ? html`<section class="group"><h3 class="group-title">For ${mealLabel(meal).toLowerCase()} <span class="muted">· tap + to add your usual amount</span></h3>
          ${recents.map(f => html`<${FoodRow} key=${f.id} food=${f} onOpen=${() => open(f)} onQuick=${() => quickAdd(f)} added=${addedIds.has(f.id)} />`)}
        </section>`
        : !meals.length && html`<div class="empty">
          <p><b>Scan a barcode</b> for packaged food, <b>search</b> basics like “apple” or “chicken breast”, or snap a <b>photo</b> of a home-cooked plate.</p>
          <p class="muted">Everything you log shows up here for one-tap re-adding.</p>
        </div>`}
    `}
  <//>`;
}
