// Foldables (iPhone Duo). Most of the work is plain responsive layout: folding or unfolding resizes the window
// (nothing reloads), and styles.css switches between phone, unfolded-upright and unfolded-sideways layouts.
//
// On top of that, when the phone is half-open and the browser reports the two halves of the screen
// (Viewport Segments API; in Safari 27.1 a developer preview behind a setting), Tally lays each screen out
// on either side of the hinge instead of across it:
//   html.fold-book    two halves side by side (held like a book): content left, meals/sheets right
//   html.fold-laptop  two halves stacked (held like a laptop): content on top, sheets in the bottom half
// The halves' sizes are passed to CSS as --seg-a (left/top half) and --hinge (the gap between them);
// laptop also gets --seg-rest (everything below the top half).

let timer;

export function applyFold() {
  const root = document.documentElement;
  const segs = window.viewport?.segments;
  let book = false;
  let laptop = false;
  if (Array.isArray(segs) && segs.length === 2) {
    const [a, b] = [...segs].sort((x, y) => x.left - y.left || x.top - y.top);
    if (Math.abs(a.top - b.top) < 2 && b.left > a.left) {
      book = true;
      root.style.setProperty('--seg-a', `${Math.round(a.width)}px`);
      root.style.setProperty('--hinge', `${Math.max(0, Math.round(b.left - (a.left + a.width)))}px`);
    } else if (b.top > a.top) {
      laptop = true;
      root.style.setProperty('--seg-a', `${Math.round(a.height)}px`);
      root.style.setProperty('--hinge', `${Math.max(0, Math.round(b.top - (a.top + a.height)))}px`);
      root.style.setProperty('--seg-rest', `${Math.max(0, Math.round(innerHeight - (a.top + a.height)))}px`); // hinge + bottom half
    }
  }
  root.classList.toggle('fold-book', book);
  root.classList.toggle('fold-laptop', laptop);
  dispatchEvent(new Event('tally:fold'));
}

// Opening the phone (from phone-size to unfolded) gets a small flourish: css/today.css, html.bloom. Purely decorative:
// the new layout is already in place and usable. Never while typing or scanning, and not twice in quick succession.
const isOpen = () => innerWidth >= 600 && innerHeight >= 500;
let wasOpen = null, lastBloom = 0;
function bloom() {
  const open = isOpen();
  const go = open && wasOpen === false && Date.now() - lastBloom > 10000
    && !document.querySelector('.scanner') && !/INPUT|TEXTAREA|SELECT/.test(document.activeElement?.tagName || '');
  wasOpen = open;
  if (!go) return;
  lastBloom = Date.now();
  const root = document.documentElement;
  root.classList.add('bloom');
  setTimeout(() => root.classList.remove('bloom'), 1100);
}

// Folding sends a burst of in-between sizes; act once things settle.
const settle = () => { clearTimeout(timer); timer = setTimeout(() => { applyFold(); bloom(); }, 150); };

export function installFold() {
  applyFold();
  wasOpen = isOpen();
  addEventListener('resize', settle);
  navigator.devicePosture?.addEventListener?.('change', settle);
}
