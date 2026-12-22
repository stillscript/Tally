// Tally marks: strokes in fives, the fifth across the first four. Used wherever the app counts whole things
// (zero-sugar drinks, logged days, protein days), so counting looks the same everywhere.
import { html } from '../preact.js';

const PITCH = 6, GROUP_GAP = 8, H = 16, SW = 3;

// x of the i-th mark; every fifth is the slash through its group.
function markAt(i) {
  const g = Math.floor(i / 5), k = i % 5;
  const x0 = g * (3 * PITCH + SW + GROUP_GAP) + SW / 2 + 1;
  return k < 4 ? { x: x0 + k * PITCH } : { slash: true, x: x0 };
}

// n: how many are done (fractions draw a shorter stroke). total: how many are possible; the rest show faintly.
// over: marks past `limit` are drawn in the warning color.
export function TallyMarks({ n = 0, total = 0, limit = null, size = H, label, className = '' }) {
  const count = Math.max(Math.ceil(n - 0.05), total);
  if (count <= 0) return null;
  const last = markAt(count - 1);
  const w = (last.slash ? last.x + 3 * PITCH : last.x) + SW / 2 + 1;
  const marks = Array.from({ length: count }, (_, i) => {
    const m = markAt(i);
    const fill = Math.max(0, Math.min(1, n - i));
    const cls = 'tm-mark' + (limit != null && i >= limit ? ' over' : '');
    const line = (part, c) => (m.slash
      ? html`<line class=${c} x1=${m.x - 1} y1=${H - 3} x2=${m.x - 1 + (3 * PITCH + 2) * part} y2=${H - 3 - (H - 6) * part} pathLength="1" />`
      : html`<line class=${c} x1=${m.x} y1=${H - 2} x2=${m.x} y2=${H - 2 - (H - 4) * part} pathLength="1" />`);
    return html`<g key=${i}>${fill < 1 && line(1, 'tm-mark off')}${fill > 0.05 && line(fill, cls)}</g>`;
  });
  return html`<svg class=${'tally-marks ' + className} width=${(w * size) / H} height=${size} viewBox=${`0 0 ${w} ${H}`}
    role=${label ? 'img' : undefined} aria-label=${label} aria-hidden=${label ? undefined : 'true'}
    fill="none" stroke-width=${SW} stroke-linecap="round">${marks}</svg>`;
}
