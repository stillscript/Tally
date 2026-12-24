// Foods tab: your library. Recent foods, saved meals and foods you created, all editable.
// Tapping a food opens it to log; the small buttons hide, edit or delete. Nothing past changes.
import { html, useState, useMemo } from '../preact.js';
import { S, recentFoods, logCounts, deleteFood, upsertFood, setFoodHidden, deleteMealTemplate, toast } from '../store.js';
import { nutrientsFor, defaultAmount, findUnit, amountText } from '../sources.js';
import { tokens } from '../search.js';
import { FoodTile, Seg, once } from './common.js';
import { pasteCooked } from './cooked.js';
import { Icon } from './icons.js';
import { openSheet } from './nav.js';
import { nameParts } from '../foodicon.js';
import { fmtInt, fmtG, mealForTime, todayKey } from '../util.js';

const VIEWS = [{ value: 'meals', label: 'Saved meals' }, { value: 'mine', label: 'My foods' }, { value: 'recent', label: 'All logged' }];
const MINE = new Set(['custom', 'label', 'ai', 'ai-restaurant']);

function per(food) {
  const a = defaultAmount(food);
  const u = findUnit(food, a.unit);
  return { n: nutrientsFor(food.per100, a.qty * u.g), text: amountText(a.qty, u) };
}

const matches = (q, text) => {
  const t = tokens(q);
  const words = tokens(text);
  return t.every(x => words.some(w => w.startsWith(x)));
};

function FoodItem({ food, count, actions }) {
  const p = per(food);
  const { title, detail } = nameParts(food.name);
  const log = () => openSheet('food', { food, meal: mealForTime(), date: todayKey() });
  return html`<div class="lib-row">
    <${FoodTile} food=${food} />
    <button class="lib-main" onClick=${log}>
      <span class="lib-name">${title}</span>
      <span class="lib-sub">${[food.brand, detail, p.text].filter(Boolean).join(' · ')}</span>
    </button>
    <span class="lib-nums num"><b>${fmtInt(p.n.kcal)}</b><small>${fmtG(p.n.p)}g P${count ? ` · ${count}×` : ''}</small></span>
    ${actions}
  </div>`;
}

export function Foods() {
  const [view, setView] = useState(S.ui.foodsView || (S.meals.length ? 'meals' : 'recent'));
  const [q, setQ] = useState('');
  const pick = v => { S.ui.foodsView = v; setView(v); };
  const counts = useMemo(() => logCounts(), [S.entries]);
  const recents = useMemo(() => recentFoods(80), [S.entries, S.meta.hiddenFoods]);
  const mine = useMemo(() => [...S.foods.values()].filter(f => (MINE.has(f.source) && !f.curated) || f.verified) // built-in brand drinks aren't yours
    .sort((a, b) => (b.updatedAt || 0) - (a.updatedAt || 0)), [S.foodsVersion]);
  const meals = useMemo(() => [...S.meals].sort((a, b) => b.usedAt - a.usedAt), [S.meals]);

  async function hide(f) {
    await setFoodHidden(f.id, true);
    toast(`${nameParts(f.name).title} hidden from Recent`, { label: 'Undo', fn: () => setFoodHidden(f.id, false) });
  }
  async function remove(f) {
    const gone = await deleteFood(f.id);
    toast(`${nameParts(f.name).title} deleted`, { label: 'Undo', fn: () => upsertFood(gone) });
  }
  async function removeMeal(m) {
    if (!confirm(`Delete the saved meal “${m.name}”? Logged days aren’t affected.`)) return;
    await deleteMealTemplate(m.id);
    toast('Saved meal deleted');
  }
  const btn = (icon, label, fn) => html`<button class="lib-act" onClick=${fn} aria-label=${label}><${Icon} n=${icon} size=${19} /></button>`;
  const filtered = (list, text) => (q.trim() ? list.filter(x => matches(q, text(x))) : list);

  const recentList = filtered(recents, f => `${f.name} ${f.brand || ''}`);
  const mealList = filtered(meals, m => `${m.name} ${m.items.map(i => i.name).join(' ')}`);
  const mineList = filtered(mine, f => `${f.name} ${f.brand || ''}`);

  return html`<div class="foods">
    <header class="screen-head">
      <h1 class="screen-title">Foods</h1>
      <button class="btn small" onClick=${() => openSheet('label', { then: 'back' })}><${Icon} n="plus" size=${18} /> New food</button>
    </header>
    <label class="lib-search">
      <${Icon} n="search" size=${19} />
      <input type="search" value=${q} placeholder="Filter your foods" onInput=${e => setQ(e.currentTarget.value)} aria-label="Filter your foods" />
    </label>
    <button class="btn block lib-paste" onClick=${() => once(pasteCooked)}>Paste cooked meal</button>
    <${Seg} label="Show" value=${view} onChange=${pick} options=${VIEWS} />

    ${view === 'recent' && html`<section class="card lib">
      ${recentList.length ? recentList.map(f => html`<${FoodItem} key=${f.id} food=${f} count=${counts.get(f.id)}
          actions=${btn('hide', 'Hide from Recent', () => hide(f))} />`)
        : html`<div class="lib-empty"><span class="lib-empty-ico">🍽️</span><b>${q ? 'No matches' : 'Nothing logged yet'}</b>
            <p>${q ? 'Try another word.' : 'Foods you log show up here for one-tap logging.'}</p></div>`}
      ${S.meta.hiddenFoods && Object.keys(S.meta.hiddenFoods).length > 0 && !q && html`<button class="lib-foot" onClick=${() => { const ids = Object.keys(S.meta.hiddenFoods); Promise.all(ids.map(id => setFoodHidden(id, false))); toast(`${ids.length} hidden food${ids.length > 1 ? 's' : ''} back in Recent`); }}>
        Show ${Object.keys(S.meta.hiddenFoods).length} hidden</button>`}
    </section>`}

    ${view === 'meals' && html`<section class="card lib">
      ${mealList.length ? mealList.map(m => {
        const kcal = m.items.reduce((s, i) => s + i.n.kcal, 0);
        const p = m.items.reduce((s, i) => s + i.n.p, 0);
        return html`<div class="lib-row" key=${m.id}>
          <${FoodTile} food=${m.items[0] || m} />
          <button class="lib-main" onClick=${() => openSheet('meal-template', { id: m.id, meal: mealForTime(), date: todayKey() })}>
            <span class="lib-name">${m.name}</span>
            <span class="lib-sub">${m.items.length} items · ${m.items.slice(0, 3).map(i => nameParts(i.name).title).join(', ')}</span>
          </button>
          <span class="lib-nums num"><b>${fmtInt(kcal)}</b><small>${fmtG(p)}g P</small></span>
          ${btn('trash', 'Delete saved meal', () => removeMeal(m))}
        </div>`;
      }) : html`<div class="lib-empty"><span class="lib-empty-ico">🥡</span><b>${q ? 'No matches' : 'No saved meals yet'}</b>
          <p>${q ? 'Try another word.' : 'On Today, open a meal with two or more foods and tap Save meal. It’s one tap to log after that.'}</p></div>`}
    </section>`}

    ${view === 'mine' && html`<section class="card lib">
      ${mineList.length ? mineList.map(f => html`<${FoodItem} key=${f.id} food=${f} count=${counts.get(f.id)} actions=${html`
          ${!f.aiItems && btn('edit', 'Edit nutrition', () => openSheet('label', { food: f, barcode: f.barcode, then: 'back' }))}
          ${btn('trash', 'Delete food', () => remove(f))}`} />`)
        : html`<div class="lib-empty"><span class="lib-empty-ico">🧾</span><b>${q ? 'No matches' : 'No foods of your own yet'}</b>
            <p>${q ? 'Try another word.' : 'Foods you create, correct from a label, or log from a photo or restaurant land here.'}</p></div>`}
      ${mineList.length > 0 && html`<p class="lib-note">Deleting a food doesn’t change days you’ve already logged.</p>`}
    </section>`}
  </div>`;
}
