import { html, useEffect, useState, useRef } from '../preact.js';
import { Icon } from './icons.js';
import { closeSheet, setDirty } from './nav.js';
import { MEALS, fmtInt, num, round, fmtQty } from '../util.js';
import { foodIcon, foodTone } from '../foodicon.js';

// A soft square with the food's emoji (see js/foodicon.js).
export const FoodTile = ({ food, big }) => html`<span class=${'food-ico' + (big ? ' big' : '')} data-tone=${foodTone(food)} aria-hidden="true">${foodIcon(food)}</span>`;

// Save and Add buttons run their action once at a time, so a quick double tap can't log something twice.
let running = false;
export async function once(fn, ...args) {
  if (running) return;
  running = true;
  try {
    return await fn(...args);
  } finally {
    running = false;
  }
}

// `head` replaces the plain title in the header (the Log sheet's meal picker); `title` still names the dialog.
export function Sheet({ title, head, children, footer, full, className = '', onClose = closeSheet, headerRight }) {
  const h = useRef(null);
  // Screen readers start at the sheet's title, and go back to what was tapped when it closes.
  useEffect(() => {
    const from = document.activeElement;
    if (h.current && !h.current.closest('.sheet').contains(from)) h.current.focus({ preventScroll: true });
    return () => { if (from?.isConnected && (!document.activeElement || document.activeElement === document.body)) from.focus?.({ preventScroll: true }); };
  }, []);
  return html`<div class="sheet-wrap" onClick=${e => { if (e.target === e.currentTarget) onClose(); }}>
    <section class=${`sheet ${full ? 'full' : ''} ${className}`} role="dialog" aria-modal="true" aria-label=${title || 'Dialog'}>
      <header class="sheet-head">
        <h2 ref=${h} tabindex="-1">${head || title}</h2>
        ${headerRight}
        <button class="icon-btn" onClick=${onClose} aria-label="Close"><${Icon} n="x" /></button>
      </header>
      <div class="sheet-body">${children}</div>
      ${footer && html`<footer class="sheet-foot">${footer}</footer>`}
    </section>
  </div>`;
}

export function Seg({ options, value, onChange, small, label }) {
  return html`<div class=${'seg' + (small ? ' small' : '')} role="radiogroup" aria-label=${label}>
    ${options.map(o => html`<button type="button" role="radio" aria-checked=${value === o.value}
      class=${value === o.value ? 'on' : ''} onClick=${() => onChange(o.value)}>${o.label}</button>`)}
  </div>`;
}

export function MealPicker({ value, onChange }) {
  return html`<${Seg} label="Meal" small value=${value} onChange=${onChange}
    options=${MEALS.map(m => ({ value: m.id, label: m.label }))} />`;
}

export function Stepper({ value, onChange, step = 1 }) {
  const n = num(value) ?? 0;
  const dec = () => onChange(fmtQty(n - step > 0 ? round(n - step, 2) : round(n / 2, 2)));
  const inc = () => onChange(fmtQty(round(n + step, 2)));
  return html`<div class="stepper">
    <button type="button" onClick=${dec} aria-label="Less"><${Icon} n="minus" size=${20} /></button>
    <input inputmode="decimal" value=${value} aria-label="Amount"
      onInput=${e => onChange(e.currentTarget.value)} onFocus=${e => e.currentTarget.select()} />
    <button type="button" onClick=${inc} aria-label="More"><${Icon} n="plus" size=${20} /></button>
  </div>`;
}

// `group` is for a set of buttons (choices, a segmented control). A <label> around buttons would press the first one
// whenever its text is tapped, so those get a plain group instead.
export function Field({ label, hint, children, className = '', group }) {
  const inner = html`<span class="field-label">${label}</span>
    ${children}
    ${hint && html`<span class="field-hint">${hint}</span>`}`;
  return group ? html`<div class=${'field ' + className} role="group" aria-label=${label}>${inner}</div>`
    : html`<label class=${'field ' + className}>${inner}</label>`;
}

export function NumField({ label, value, onInput, suffix, placeholder, hint, required }) {
  return html`<${Field} label=${label + (required ? '' : '')} hint=${hint}>
    <span class="input-wrap">
      <input class="input" inputmode="decimal" value=${value} placeholder=${placeholder || ''}
        onInput=${e => onInput(e.currentTarget.value)} />
      ${suffix && html`<span class="suffix">${suffix}</span>`}
    </span>
  <//>`;
}

const reducedMotion = () => matchMedia('(prefers-reduced-motion: reduce)').matches;

// The calorie ring. It draws itself on first show, springs to new values, and past 100% a second
// lap in the "over" color continues around (capped at one extra lap).
export function Ring({ value, max, size = 176, stroke, over }) {
  const sw = stroke ?? Math.round(size * 0.085);
  const r = (size - sw) / 2;
  const c = 2 * Math.PI * r;
  const [shown, setShown] = useState(reducedMotion());
  useEffect(() => { if (!shown) requestAnimationFrame(() => requestAnimationFrame(() => setShown(true))); }, []);
  const ratio = max > 0 ? value / max : 0;
  const frac = shown ? Math.min(1, ratio) : 0;
  const lap = shown ? Math.min(1, Math.max(0, ratio - 1)) : 0;
  const mid = size / 2;
  const arc = (cls, f) => html`<circle cx=${mid} cy=${mid} r=${r} class=${cls} stroke-width=${sw} fill="none"
    stroke-linecap="round" stroke-dasharray=${c} stroke-dashoffset=${c * (1 - f)} transform="rotate(-90 ${mid} ${mid})" />`;
  return html`<svg class="ring" viewBox="0 0 ${size} ${size}" width=${size} height=${size} aria-hidden="true">
    <circle cx=${mid} cy=${mid} r=${r} class="ring-track" stroke-width=${sw} fill="none" />
    ${arc('ring-fill' + (over && !lap ? ' over' : ''), frac)}
    ${lap > 0 && arc('ring-fill over lap', lap)}
  </svg>`;
}

// A number that rolls to its new value instead of jumping (skipped with reduced motion).
export function RollNumber({ value, format = v => fmtInt(v), duration = 500 }) {
  const [v, setV] = useState(value);
  const from = useRef(value);
  useEffect(() => {
    const start = from.current;
    if (start === value || reducedMotion()) { from.current = value; setV(value); return; }
    let raf;
    const t0 = performance.now();
    const step = t => {
      const k = Math.min(1, (t - t0) / duration);
      const e = 1 - (1 - k) ** 3;
      setV(start + (value - start) * e);
      if (k < 1) raf = requestAnimationFrame(step);
      else from.current = value;
    };
    raf = requestAnimationFrame(step);
    return () => { cancelAnimationFrame(raf); from.current = value; };
  }, [value]);
  return format(v);
}

export function MacroBar({ label, value, target, cls, note, unit = 'g' }) {
  const frac = target > 0 ? Math.min(1, value / target) : 0;
  const over = cls !== 'protein' && value > target * 1.1;
  return html`<div class=${'macro ' + cls}>
    <div class="macro-top"><span class="macro-label">${label}</span>
      <span class="macro-num"><b>${fmtInt(value)}</b> / ${fmtInt(target)} ${unit}</span></div>
    <div class="bar"><div class=${'bar-fill' + (over ? ' over' : '')} style=${{ width: frac * 100 + '%' }}></div></div>
    ${note && html`<span class="macro-note">${note}</span>`}
  </div>`;
}

export function Note({ tone = 'info', children, icon }) {
  const ic = icon || (tone === 'warn' ? 'alert' : tone === 'good' ? 'spark' : 'info');
  return html`<div class=${'note ' + tone}><${Icon} n=${ic} size=${18} /><div>${children}</div></div>`;
}

// Tell the sheet host this sheet holds work worth keeping if it's closed by accident:
// true for typed or edited input, 'keep' for an AI result or a request still running.
// Set during render too, so a close tapped right after typing (before effects run) still sees the work.
export function useDirty(sheetKey, value) {
  if (sheetKey) setDirty(sheetKey, value || false);
  useEffect(() => { if (sheetKey) setDirty(sheetKey, value || false); }, [sheetKey, value]);
}
