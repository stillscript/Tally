// How much of the window the on-screen keyboard covers, as the CSS variable --kb (and html.kb-open while it's up).
// On big screens sheets float in the middle; while the keyboard is up they move to the top and shrink to stay above it.
export function installKeyboard() {
  const vv = window.visualViewport;
  if (!vv) return;
  const root = document.documentElement;
  const update = () => {
    const kb = Math.max(0, Math.round(root.clientHeight - vv.height));
    const open = kb > 120 && !!document.activeElement?.matches?.('input, textarea, [contenteditable="true"]');
    root.style.setProperty('--kb', open ? `${kb}px` : '0px');
    root.classList.toggle('kb-open', open);
  };
  vv.addEventListener('resize', update);
  addEventListener('focusin', () => setTimeout(update, 50));
  addEventListener('focusout', () => setTimeout(update, 50));
  update();
}
