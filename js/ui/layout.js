// Whether a screen should use two columns: a wide window (an unfolded iPhone Duo held sideways, an iPad) or a
// half-folded iPhone Duo held like a book (js/fold.js). Matches the wide rules in styles.css.
import { useState, useEffect } from '../preact.js';

const WIDE = '(min-width: 860px) and (min-height: 500px)';
const twoColumns = () => matchMedia(WIDE).matches || document.documentElement.classList.contains('fold-book');

const ROOMY = '(min-width: 600px) and (min-height: 500px)';
export const isRoomy = () => matchMedia(ROOMY).matches;

// Whether the window is at least an unfolded iPhone Duo's (either way up).
export function useRoomy() {
  const [on, setOn] = useState(isRoomy);
  useEffect(() => {
    const mq = matchMedia(ROOMY);
    const update = () => setOn(mq.matches);
    mq.addEventListener?.('change', update);
    update();
    return () => mq.removeEventListener?.('change', update);
  }, []);
  return on;
}

export function useTwoColumns() {
  const [on, setOn] = useState(twoColumns);
  useEffect(() => {
    const mq = matchMedia(WIDE);
    const update = () => setOn(twoColumns());
    mq.addEventListener?.('change', update);
    addEventListener('tally:fold', update);
    update();
    return () => { mq.removeEventListener?.('change', update); removeEventListener('tally:fold', update); };
  }, []);
  return on;
}
