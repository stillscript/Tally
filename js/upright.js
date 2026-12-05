// Keep upright: iPhones ignore the "portrait only" setting for Home Screen apps, so when the phone
// turns sideways the app turns itself back (the page is counter-rotated; see html.upright-* in styles.css).
// Android follows the manifest's portrait setting on its own. It can be switched off in Settings → Preferences.
//
// Only for a phone-sized window that has turned sideways: the window itself is wide and short.
// An unfolded iPhone Duo (or an iPad) has room to rotate properly, so Tally simply rotates with it there,
// and a narrow side-by-side window is tall, not sideways. The decision uses the window's own size, because
// a foldable can keep reporting its folded screen size after it's opened.
import { S } from './store.js';

const SHORT = 500; // a sideways window shorter than this is a phone held sideways
const installed = () => matchMedia('(display-mode: standalone)').matches || navigator.standalone === true;
const touch = () => matchMedia('(pointer: coarse)').matches;

// 90: turned so the top of the phone is on the left; -90: on the right.
function angle() {
  if (typeof window.orientation === 'number') return window.orientation;
  const a = screen.orientation?.angle || 0;
  return a === 270 ? -90 : a;
}

const SIDEWAYS = matchMedia(`(orientation: landscape) and (max-height: ${SHORT - 0.02}px)`);
const sidewaysPhone = () => SIDEWAYS.matches;
const typing = () => document.activeElement?.matches?.('input, textarea, select, [contenteditable="true"]');

export function applyUpright() {
  if (typing()) return; // the keyboard can shrink the window; decide again when typing ends
  const a = S.settings.keepUpright !== false && touch() && installed() && sidewaysPhone() ? angle() : 0;
  const root = document.documentElement;
  root.classList.toggle('upright-l', a === 90);
  root.classList.toggle('upright-r', a === -90);
}

let installedOnce = false;
let timer;
// Folding and unfolding sends a burst of in-between sizes; act once things settle.
let late;
const settle = () => {
  clearTimeout(timer); clearTimeout(late);
  timer = setTimeout(applyUpright, 150);
  late = setTimeout(applyUpright, 700);
};

export function installUpright() {
  applyUpright();
  if (installedOnce) return;
  installedOnce = true;
  addEventListener('orientationchange', settle);
  screen.orientation?.addEventListener?.('change', settle);
  addEventListener('resize', settle);
  SIDEWAYS.addEventListener?.('change', settle);
  addEventListener('focusout', settle);
}
