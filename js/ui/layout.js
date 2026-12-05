// Whether a screen should use two columns: a wide window (an unfolded iPhone Duo held sideways, an iPad) or a
// half-folded iPhone Duo held like a book (js/fold.js). Matches the wide rules in styles.css.
import { useState, useEffect } from '../preact.js';

const WIDE = '(min-width: 860px) and (min-height: 500px)';
const twoColumns = () => matchMedia(WIDE).matches || document.documentElement.classList.contains('fold-book');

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
