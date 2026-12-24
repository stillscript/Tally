// The Log sheet: search, scan, or one tap on something you usually have at this meal.
import { html, useState, useMemo, useEffect, useRef } from '../preact.js';
import { S, emit, recentFoods } from '../store.js';
import { usdaSearch, offSearch, hasUsdaKey } from '../sources.js';
import { searchLocal, remoteQuery } from '../search.js';
import { usualCombo, mealsFor } from '../usuals.js';
import { mealFor } from '../entries.js';
import { preview, rankForMeal, quickLog } from './quicklog.js';
import { logUsual } from './usuals.js';
import { Sheet, MealPicker, Note, FoodTile, once } from './common.js';
import { nameParts } from '../foodicon.js';
import { Icon } from './icons.js';
import { openSheet, replaceSheet, goTo, closeAllSheets } from './nav.js';
import { openAi } from './ai.js';
import { openDineOut } from './dineout.js';
import { logSavedMeal } from './meals.js';
import { pasteCooked } from './cooked.js';
import { fmtInt, fmtG, mealLabel, prettyDate } from '../util.js';

export function FoodRow({ food, onOpen, onQuick, sub, added, noBrand }) {
  const p = preview(food);
  const { title, detail } = nameParts(food.name);
  return html`<div class="row">
    <${FoodTile} food=${food} />
    <button class="row-main" onClick=${onOpen}>
      <span class="row-name">${title}</span>
      <span class="row-sub">${[!noBrand && food.brand, detail, sub ?? p.text].filter(Boolean).join(' · ')}</span>
    </button>
    <span class="row-kcal"><b>${fmtInt(p.n.kcal)}</b><small>${fmtG(p.n.p)}g P</small></span>
    ${onQuick && html`<button class=${'row-add' + (added ? ' done' : '')} onClick=${onQuick} aria-label=${'Quick add ' + food.name}><${Icon} n=${added ? 'check' : 'plus'} size=${20} /></button>`}
  </div>`;
}

function MealRow({ m, onOpen, onQuick, added }) {
  const kcal = m.items.reduce((s, i) => s + i.n.kcal, 0);
  const p = m.items.reduce((s, i) => s + i.n.p, 0);
  return html`<div class="row">
    <${FoodTile} food=${m.items[0] || m} />
    <button class="row-main" onClick=${onOpen}>
      <span class="row-name">${m.name}</span>
      <span class="row-sub">${m.items.map(i => nameParts(i.name).title).join(', ')}</span>
    </button>
    <span class="row-kcal"><b>${fmtInt(kcal)}</b><small>${fmtG(p)}g P</small></span>
    <button class=${'row-add' + (added ? ' done' : '')} onClick=${onQuick} aria-label=${'Add ' + m.name}><${Icon} n=${added ? 'check' : 'plus'} size=${20} /></button>
  </div>`;
}


// The Plate: everything logged while this sheet is open, from a + or a food's own page.
export function addToPlate(made) {
  S.ui.plate = [...(S.ui.plate || []), ...made.map(e => e.id)];
  emit();
}

// What the Plate holds now. Undone items drop off by themselves.
const plateEntries = () => (S.ui.plate || []).map(id => S.entries.find(e => e.id === id)).filter(Boolean);

export function PlateFooter({ compact }) {
  const added = plateEntries();
  if (!added.length) return null;
  const kcal = fmtInt(added.reduce((s, e) => s + e.n.kcal, 0));
  const done = html`<button class="btn primary grow" onClick=${() => closeAllSheets()}>Done <span class="btn-sub num">${compact ? '' : `${added.length} added · `}${kcal} kcal</span></button>`;
  return compact ? done : html`<div class="plate">
    <div class="plate-tiles" aria-hidden="true">${added.slice(-5).map(e => html`<${FoodTile} food=${e} />`)}</div>${done}</div>`;
}

const SHORT = 5; // rows before "Show all"

export function AddSheet({ meal: m0, date: d0 }) {
  const date = d0 || S.ui.date;
  const [meal, setMeal] = useState(m0 || mealFor(date));
  const [picking, setPicking] = useState(false);
  const [all, setAll] = useState(false);
  const [q, setQ] = useState('');
  const [submitted, setSubmitted] = useState('');
  const [res, setRes] = useState({});
  const [errs, setErrs] = useState({});
  const [groups, setGroups] = useState({}); // saved meal or combo → the entries it made, for its check mark

  useState(() => { S.ui.plate = []; });
  const plate = S.ui.plate || [];
  const added = useMemo(plateEntries, [plate, S.entries]);
  // Chosen once per meal, so rows never move while you tap +.
  const list = useMemo(() => {
    const ms = mealsFor(meal);
    const m = ms[0]?.fit >= 0.4 ? ms[0].m : null;
    const c = usualCombo(meal), foods = rankForMeal(recentFoods(40), meal);
    // One saved meal, your usual unless that meal already covers it, then foods and restaurant orders that aren't in either.
    const inMeal = new Set(m?.items.map(i => i.foodId));
    const combo = c && !c.foods.every(f => inMeal.has(f.id)) ? c : null;
    const inside = new Set([...inMeal, ...(combo?.foods.map(f => f.id) || [])]);
    const picks = foods.filter(f => !inside.has(f.id)).slice(0, SHORT - (m ? 1 : 0) - (combo ? 1 : 0));
    const rest = foods.filter(f => !picks.includes(f)), meals = ms.map(x => x.m).filter(x => x !== m);
    return { combo, meal: m, picks, rest, meals, more: rest.length + meals.length };
  }, [meal, S.meals.length]);
  const local = useMemo(() => searchLocal(q), [q, S.foodsVersion, S.meals]);

  const clear = () => { setQ(''); setSubmitted(''); setRes({}); };
  // Something was added (here, or from a food's page): clear the search so the next food can be typed straight away.
  const count = useRef(0);
  useEffect(() => { if (plate.length > count.current && q.trim()) clear(); count.current = plate.length; }, [plate.length]);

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
    const made = await quickLog(food, { date, meal });
    S.ui.date = date;
    addToPlate([made]);
  }
  async function quickMeal(m) {
    const made = await logSavedMeal(m, { meal, date });
    setGroups(g => ({ ...g, [m.id]: made.map(e => e.id) }));
    addToPlate(made);
  }
  async function quickCombo(c, sum) {
    const made = await logUsual({ kind: 'combo', foods: c.foods, kcal: sum.kcal }, { meal, date });
    S.ui.date = date;
    setGroups(g => ({ ...g, combo: made.map(e => e.id) }));
    addToPlate(made);
  }
  const addedIds = new Set(added.map(e => e.foodId));
  const here = new Set(added.map(e => e.id));
  const groupIn = key => !!groups[key]?.some(id => here.has(id));

  const foodRow = f => html`<${FoodRow} key=${f.id} food=${f} onOpen=${() => openSheet('food', { food: f, meal, date, fromLog: true })}
    onQuick=${() => quickAdd(f)} added=${addedIds.has(f.id)} />`;
  const mealRow = m => html`<${MealRow} key=${m.id} m=${m} onOpen=${() => openSheet('meal-template', { id: m.id, meal, date, fromLog: true })} onQuick=${() => quickMeal(m)} added=${groupIn(m.id)} />`;
  const showingResults = submitted && q.trim() === submitted;
  const anyLocal = local.common.length + local.meals.length + local.yours.length > 0;

  const group = (key, title, note) => {
    const v = res[key];
    if (v === undefined) return null;
    return html`<section class="group">
      <h3 class="group-title">${title}${note && html`<span class="muted"> · ${note}</span>`}</h3>
      ${v === 'loading' ? html`<div class="row-skel"></div><div class="row-skel"></div>`
        : v.length ? v.map(foodRow)
        : html`<p class="muted small">${errs[key] === 'rate' ? 'The shared lookup key is used up for now. Your own free key fixes that (Settings → Food data).'
            : errs[key] ? 'Couldn’t reach this source right now.' : 'No matches.'}</p>`}
    </section>`;
  };

  const localGroups = html`
    ${local.yours.length > 0 && html`<section class="group"><h3 class="group-title">Yours</h3>${local.yours.map(foodRow)}</section>`}
    ${local.meals.length > 0 && html`<section class="group"><h3 class="group-title">Saved meals</h3>${local.meals.map(mealRow)}</section>`}
    ${local.common.length > 0 && html`<section class="group"><h3 class="group-title">Common foods</h3>${local.common.map(foodRow)}</section>`}`;

  const footer = added.length > 0 && html`<${PlateFooter} />`;
  const day = prettyDate(date) === 'Today' ? '' : prettyDate(date);
  const combo = list.combo && { items: list.combo.foods.map(f => ({ ...f, n: preview(f).n })), id: 'combo', name: 'Your usual' };
  const shown = list.picks.length + (combo ? 1 : 0) + (list.meal ? 1 : 0);
  const open = all || list.more <= 1;
  const newFood = html`<button class="row search-go" onClick=${() => openSheet('label', { meal, date, then: 'food' })}><${Icon} n="label" size=${18} /><span>New food: type it in or read a label</span></button>
    <button class="row search-go" onClick=${() => once(pasteCooked, { meal, date, fromLog: true })}><${Icon} n="plus" size=${18} /><span>Paste cooked meal from By Heart</span></button>`;

  return html`<${Sheet} title=${`Log ${mealLabel(meal).toLowerCase()}${day && ` · ${day}`}`} full className="add-sheet log-panel" footer=${footer}
    head=${html`<button class="log-title" onClick=${() => setPicking(!picking)} aria-expanded=${picking} aria-label=${`Logging to ${mealLabel(meal)}. Change meal`}>
      Log ${mealLabel(meal).toLowerCase()} <${Icon} n=${picking ? 'up' : 'down'} size=${16} />${day && html`<small>${day}</small>`}</button>`}>
    ${picking && html`<div class="log-pick"><${MealPicker} value=${meal} onChange=${m => { setMeal(m); setPicking(false); }} /></div>`}
    <form class="searchbar" onSubmit=${search} role="search">
      <${Icon} n="search" size=${20} />
      <input type="search" placeholder="Search foods, brands, meals" value=${q} enterkeyhint="search"
        onInput=${e => setQ(e.currentTarget.value)} aria-label="Search foods" />
      <button type="button" class="icon-btn mic-inline" onClick=${() => openSheet('voice', { meal, date })} aria-label="Say what you ate">
        <${Icon} n="mic" size=${20} /></button>
    </form>

    ${!q.trim() && html`<div class="ways">
      <button onClick=${() => openDineOut({ meal, date })}><${Icon} n="store" size=${22} />Dine out</button>
      <button onClick=${() => replaceSheet('scanner', { meal, date })}><${Icon} n="scan" size=${22} />Scan</button>
      <button onClick=${() => openAi('photo', { meal, date })}><${Icon} n="camera" size=${22} />Photo</button>
      <button onClick=${() => openSheet('quick', { meal, date })}><${Icon} n="bolt" size=${22} />Calories</button>
    </div>`}

    ${showingResults ? html`
      ${localGroups}
      ${group('generic', 'Basic foods', 'USDA lab data')}
      ${group('branded', 'Brands', 'USDA manufacturer data')}
      ${group('packaged', 'Products', 'Open Food Facts')}
      ${!hasUsdaKey() && html`<${Note} tone="info">Searching with the shared key. <button class="link" onClick=${() => goTo('settings', 'food-data')}>Your own free key</button> finds more brands.<//>`}
    ` : q.trim() ? html`
      ${localGroups}
      <button class="row search-go" onClick=${search}><${Icon} n="search" size=${18} />
        <span>${anyLocal ? 'Not it? ' : ''}Search USDA and Open Food Facts for “${q.trim()}”</span></button>
    ` : html`
      ${shown + list.more ? html`<section class="group"><h3 class="group-title">For ${mealLabel(meal).toLowerCase()}</h3>
          ${combo && html`<${MealRow} m=${combo} onOpen=${() => quickCombo(list.combo, { kcal: combo.items.reduce((s, x) => s + x.n.kcal, 0) })}
            onQuick=${() => quickCombo(list.combo, { kcal: combo.items.reduce((s, x) => s + x.n.kcal, 0) })} added=${groupIn('combo')} />`}
          ${list.meal && mealRow(list.meal)}${list.picks.map(foodRow)}
          ${open ? list.rest.map(foodRow) : html`<button class="show-all" onClick=${() => setAll(true)}>Show all (${shown + list.more})</button>`}
        </section>
        ${open && list.meals.length > 0 && html`<section class="group"><h3 class="group-title">Other saved meals</h3>${list.meals.map(mealRow)}</section>`}
        ${open && newFood}`
        : html`<div class="empty">
          <p><b>Nothing here yet.</b> Search for a food, scan a barcode, or look up a restaurant order.</p>
          <p class="muted">What you log shows up here, one tap to add again.</p>
        </div>${newFood}`}
    `}
  <//>`;
}
