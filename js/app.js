import '../version.js';
import { html, render, useEffect } from './preact.js';
import { S, useStore, init, emit, toast, saveMeta } from './store.js';
import { installCelebrations } from './ui/celebrate.js';
import { preloadScanner } from './scanner.js';
import { installUpright } from './upright.js';
import { installFold } from './fold.js';
import { installKeyboard } from './keyboard.js';
import { backfillCaffeine } from './drinks.js';
import { defaultAt, backfillTimes } from './timing.js';
import { endExpiredBreak } from './goals.js';
import { hooks, patchEntries } from './store.js';
import { clearAiCache } from './ai.js';
import { CHANGELOG } from './changelog.js';
import './feedback.js';
import { Today } from './ui/today.js';
import { Progress } from './ui/progress.js';
import { Settings } from './ui/settings.js';
import { Foods } from './ui/foods.js';
import { Onboarding } from './ui/onboarding.js';
import { SheetHost } from './ui/host.js';
import { Icon } from './ui/icons.js';
import { openSheet, setTab, reopen, discardParked } from './ui/nav.js';
import { InstallScreen, shouldShowInstall } from './ui/install.js';
import { Counter, installCounter } from './ui/counter.js';
import { mealFor } from './entries.js';
import { todayKey, mealForTime } from './util.js';

function Toast() {
  const t = S.ui.toast;
  // The live region stays in the page, so screen readers hear every message that lands in it.
  return html`<div class="toast-live" role="status">${t && html`<div class="toast" key=${t.id}>
    <span>${t.msg}</span>
    ${t.action && html`<button class="toast-action" onClick=${() => { t.action.fn(); S.ui.toast = null; emit(); }}>${t.action.label}</button>`}
  </div>`}</div>`;
}

// A floating glass tab bar. The selected tab's icon fills in.
function TabBar({ covered }) {
  const tab = S.ui.tab;
  const btn = (id, icon, label) => html`<button class=${'tab' + (tab === id ? ' on' : '')} onClick=${() => setTab(id)}
    aria-current=${tab === id ? 'page' : undefined}><${Icon} n=${icon} filled=${tab === id} /><span>${label}</span></button>`;
  const date = () => (tab === 'today' ? S.ui.date : todayKey());
  return html`<nav class="tabbar" aria-label="Main" inert=${covered || undefined}>
    ${btn('today', 'today', 'Today')}
    ${btn('foods', 'foods', 'Foods')}
    <button class="scan-fab" onClick=${() => openSheet('scanner', { meal: mealFor(date()), date: date() })} aria-label="Scan a barcode">
      <${Icon} n="scan" size=${28} /></button>
    ${btn('progress', 'chart', 'Progress')}
    ${btn('settings', 'settings', 'Settings')}
  </nav>`;
}

// A closed AI result (photo estimate, restaurant lookup, conversation) waits here until resumed or discarded.
const PARKED = { photo: 'Meal photo estimate', restaurant: 'Dine-out order', coach: 'Your AI conversation', label: 'Label reading', voice: 'Voice estimate', 'ai-entry': 'Meal recalculation' };
function ParkedPill() {
  const s = (S.ui.parked || []).find(x => x.dirty === 'keep');
  if (!s || S.ui.sheets.length) return null;
  return html`<div class="parked-pill" role="status">
    <button class="pp-main" onClick=${() => reopen(s.key)}><${Icon} n="spark" size=${17} /><span>${PARKED[s.type] || 'Saved for later'}</span><b>Resume</b></button>
    <button class="pp-x" aria-label="Discard" onClick=${() => { if (confirm('Discard this? Getting it again may cost another AI request.')) discardParked(); }}><${Icon} n="x" size=${16} /></button>
  </div>`;
}

function App() {
  useStore();
  useEffect(() => {
    document.body.classList.toggle('locked', S.ui.sheets.length > 0);
  });
  // Roll over to the new day if the app was left open overnight.
  useEffect(() => {
    let last = todayKey();
    const onVis = () => {
      if (document.visibilityState !== 'visible') return;
      const now = todayKey();
      if (now !== last) {
        if (S.profile) endExpiredBreak();
        if (S.ui.date === last) S.ui.date = now;
        last = now;
        emit();
      }
    };
    document.addEventListener('visibilitychange', onVis);
    return () => document.removeEventListener('visibilitychange', onVis);
  }, []);
  // After an update installs, say so once and link to the version log.
  useEffect(() => {
    if (!S.ready || !S.profile) return;
    const now = self.TALLY_VERSION;
    const seen = S.meta.seenVersion;
    if (seen === now) return;
    saveMeta({ seenVersion: now });
    const hasNotes = CHANGELOG.some(e => e.version === now);
    if (hasNotes && (seen || S.entries.length)) toast(`Updated to version ${now}`, { label: 'What’s new', fn: () => openSheet('whats-new') });
  }, [S.ready, !!S.profile]);
  useEffect(() => {
    if (S.profile) setTimeout(preloadScanner, 1500);
  }, [!!S.profile]);
  // Home Screen shortcuts open straight into scanning, search or quick add.
  useEffect(() => {
    if (!S.ready || !S.profile) return;
    const action = new URLSearchParams(location.search).get('do');
    if (!action) return;
    history.replaceState(null, '', location.pathname);
    const sheet = { scan: 'scanner', add: 'add', quick: 'quick' }[action];
    if (sheet) openSheet(sheet, { meal: mealForTime(), date: todayKey() });
  }, [S.ready, !!S.profile]);

  if (!S.ready) return html`<div class="splash"><img src="icons/icon.svg" alt="" width="64" height="64" /></div>`;
  // Opened in a browser tab: explain Home Screen install first (once; Settings can show it again).
  if (shouldShowInstall()) return html`<main class="screen"><${InstallScreen} /></main>`;
  if (!S.profile) return html`<main class="screen setup"><${Onboarding} /></main><${Toast} />`;

  const tab = S.ui.tab;
  const behind = S.ui.sheets.length > 0 || S.ui.counter; // what's covered can't be reached by keyboard or VoiceOver
  return html`
    <main class="screen" inert=${behind || undefined}>
      ${tab === 'today' && html`<${Today} />`}
      ${tab === 'progress' && html`<${Progress} />`}
      ${tab === 'settings' && html`<${Settings} />`}
      ${tab === 'foods' && html`<${Foods} />`}
    </main>
    <${ParkedPill} />
    ${!S.ui.counter && html`<${TabBar} covered=${S.ui.sheets.length > 0} />`}
    ${S.ui.counter && html`<${Counter} />`}
    <${SheetHost} />
    <${Toast} />
  `;
}

installCelebrations();
hooks.stampTime = ({ date, meal }) => defaultAt({ date, meal });
installFold();
installCounter();
installKeyboard();
init().then(async () => {
  installUpright();
  if (S.profile) endExpiredBreak();
  backfillCaffeine();
  // Entries from before 4.0 get an eating time only where the time they were logged plausibly matches.
  await backfillOnce();
});

// Entries from before 4.0 get an eating time only where the time they were logged plausibly matches.
async function backfillOnce() {
  if (!S.profile || S.meta.timesBackfilled) return;
  await patchEntries(backfillTimes(S.entries));
  await saveMeta({ timesBackfilled: true });
}
hooks.onReset = kind => {
  clearAiCache();
  if (kind === 'import') setTimeout(backfillOnce, 0);
};
render(html`<${App} />`, document.getElementById('app'));

if ('serviceWorker' in navigator && location.protocol === 'https:') {
  // When an update you pushed finishes installing, offer a reload. Your data isn't touched:
  // it lives in on-device storage, separate from the app's files.
  const hadController = !!navigator.serviceWorker.controller;
  navigator.serviceWorker.addEventListener('controllerchange', () => {
    if (hadController) toast('Tally was updated', { label: 'Reload', fn: () => location.reload() });
  });
  navigator.serviceWorker.register('./sw.js').catch(() => {});
}
