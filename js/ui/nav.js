// Bottom sheets: a stack, closed with the X, a tap outside, Escape, or (Android) the back button.
//
// iPhone Home Screen apps have an edge-swipe "back" gesture that's easy to trigger by accident. If sheets were
// browser history entries, that swipe would close them and throw away what was in them, so on iPhone they aren't:
// the swipe has nothing to go back to. On Android, sheets are mirrored into history so the back button closes them.
//
// Nothing with unsaved work is ever destroyed on close. A sheet that reports work in progress (setDirty) is set
// aside ("parked") with its state intact: a toast offers Reopen, and expensive AI results stay as a Resume pill.
import { S, emit, toast } from '../store.js';
import { uid } from '../util.js';

const IOS = /iPhone|iPad|iPod/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
const MIRROR = !IOS;

// History entries left over from before a reload must not count as open sheets.
const SID = uid();
if (history.state?.sheet) history.replaceState(null, '');

const TITLES = {
  photo: 'Meal photo', restaurant: 'Dine-out order', coach: 'Your conversation', label: 'Label entry', quick: 'Quick add',
  voice: 'Voice entry', food: 'Food edit', 'ai-entry': 'Meal edits', profile: 'Profile edits', targets: 'Target edits', time: 'Time edit',
};

export function openSheet(type, props = {}) {
  dropParked(type);
  S.ui.sheets = [...S.ui.sheets, { type, props, key: uid() }];
  if (MIRROR) history.pushState({ sheet: S.ui.sheets.length, sid: SID }, '');
  emit();
}

// Swap the top sheet without adding a step (scanner → food, food → label…).
export function replaceSheet(type, props = {}) {
  if (!S.ui.sheets.length) return openSheet(type, props);
  S.ui.sheets = [...S.ui.sheets.slice(0, -1), { type, props, key: uid() }];
  emit();
}

// Sheets call this to say they hold work worth keeping: true (typed/edited) or 'keep' (an AI result or request).
export function setDirty(key, value) {
  const s = S.ui.sheets.find(x => x.key === key) || (S.ui.parked || []).find(x => x.key === key);
  if (s && s.dirty !== value) s.dirty = value;
}

let savedClose = false;
// While a history step is on its way, further close taps are ignored (a double tap must not close two sheets).
let backPending = false;
let backTimer;
// Safety: if the browser never reports the step, closing still works a moment later.
const pendBack = () => { backPending = true; clearTimeout(backTimer); backTimer = setTimeout(() => { backPending = false; }, 700); };
// { saved: true } when the sheet closes because its work was saved: nothing to keep.
export function closeSheet({ saved = false } = {}) {
  if (!S.ui.sheets.length) return;
  if (MIRROR) {
    if (backPending) return;
    pendBack();
    savedClose = saved;
    history.back();
  } else dismiss(S.ui.sheets.length - 1, saved);
}

export function closeAllSheets({ saved = true } = {}) {
  const n = S.ui.sheets.length;
  if (!n) return;
  if (MIRROR) {
    if (backPending) return;
    pendBack();
    savedClose = saved;
    history.go(-n);
  } else dismiss(0, saved);
}

// Back to the top: the window normally, or the content area when the app is held upright sideways.
function toTop() {
  window.scrollTo(0, 0);
  document.querySelector('main.screen')?.scrollTo?.(0, 0);
}

export function setTab(tab) {
  closeAllSheets({ saved: false });
  S.ui.counter = false;
  S.ui.tab = tab;
  emit();
  toTop();
}

// Switch tab, then open a sheet there. With history mirroring, wait for pending back navigation first.
export function goTo(tab, sheet, props = {}) {
  const go = () => {
    S.ui.counter = false;
    S.ui.tab = tab;
    emit();
    toTop();
    if (sheet) openSheet(sheet, props);
  };
  if (MIRROR && S.ui.sheets.length) {
    window.addEventListener('popstate', () => setTimeout(go, 0), { once: true });
    closeAllSheets({ saved: false });
  } else {
    if (S.ui.sheets.length) dismiss(0, false);
    go();
  }
}

// ---------- closing, parking, reopening ----------
let closingTimer;
let parkTimer;
const reduced = () => matchMedia('(prefers-reduced-motion: reduce)').matches;

function dismiss(n, saved) {
  const removed = S.ui.sheets.slice(n);
  if (!removed.length) return;
  S.ui.sheets = S.ui.sheets.slice(0, n);
  // Keep the most valuable work: an AI result/request ('keep') and typed input (true), one of each.
  const dirty = saved ? [] : removed.filter(s => s.dirty);
  const keepSheet = [...dirty].reverse().find(s => s.dirty === 'keep');
  const typedSheet = [...dirty].reverse().find(s => s.dirty === true);
  const kept = [keepSheet, typedSheet].filter(Boolean);
  const gone = removed.filter(s => !kept.includes(s));
  if (gone.length) {
    S.ui.closing = [...(S.ui.closing || []), ...gone];
    clearTimeout(closingTimer);
    closingTimer = setTimeout(() => { S.ui.closing = []; emit(); }, reduced() ? 0 : 200);
  }
  if (keepSheet) park(keepSheet);
  if (typedSheet) park(typedSheet);
  emit();
}

// At most two parked sheets: one AI result (stays until resumed or discarded) and one with typed input
// (offered for 10 seconds). A newer one of the same kind replaces the older.
function park(sheet) {
  const kind = sheet.dirty === 'keep' ? 'keep' : 'typed';
  S.ui.parked = [...(S.ui.parked || []).filter(s => (s.dirty === 'keep' ? 'keep' : 'typed') !== kind), sheet];
  const title = TITLES[sheet.type] || 'Your changes';
  if (kind === 'keep') {
    toast(`${title} kept for later`, { label: 'Resume', fn: () => reopen(sheet.key) });
  } else {
    toast(`${title} closed`, { label: 'Reopen', fn: () => reopen(sheet.key) });
    clearTimeout(parkTimer);
    parkTimer = setTimeout(() => {
      if ((S.ui.parked || []).some(s => s.key === sheet.key)) { S.ui.parked = S.ui.parked.filter(s => s.key !== sheet.key); emit(); }
    }, 10000);
  }
}

export function reopen(key) {
  const s = (S.ui.parked || []).find(x => x.key === key);
  if (!s) return;
  S.ui.parked = S.ui.parked.filter(x => x.key !== key);
  S.ui.sheets = [...S.ui.sheets, s];
  if (MIRROR) history.pushState({ sheet: S.ui.sheets.length, sid: SID }, '');
  emit();
}

// The Resume pill's discard: let go of the kept AI result.
export function discardParked() {
  S.ui.parked = (S.ui.parked || []).filter(s => s.dirty !== 'keep');
  emit();
}

// Opening a new sheet of the same kind replaces a parked one.
function dropParked(type) {
  if ((S.ui.parked || []).some(s => s.type === type)) S.ui.parked = S.ui.parked.filter(s => s.type !== type);
}

window.addEventListener('popstate', e => {
  const n = e.state?.sid === SID ? e.state.sheet : 0;
  const saved = savedClose;
  savedClose = false;
  backPending = false;
  if (S.ui.sheets.length > n) dismiss(n, saved);
});

window.addEventListener('keydown', e => {
  if (e.key === 'Escape' && S.ui.sheets.length) closeSheet();
});
