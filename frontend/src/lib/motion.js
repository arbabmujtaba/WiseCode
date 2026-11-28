// Pointer-driven effects used by styles/motion.css. One passive listener for the whole app:
// - cards get --mx/--my (pointer position) for the spotlight border,
// - elements with [data-tilt] get --rx/--ry for a small 3D tilt.
const reduce = () => window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;

if (typeof window !== 'undefined' && !window.__wisecodeMotion && window.matchMedia?.('(pointer: fine)').matches) {
  window.__wisecodeMotion = true;
  let frame = 0;
  let last = null;
  let tilted = null;

  const update = () => {
    frame = 0;
    if (!last) return;
    const { x, y, target } = last;
    const card = target?.closest?.('.card');
    if (card) {
      const r = card.getBoundingClientRect();
      card.style.setProperty('--mx', `${x - r.left}px`);
      card.style.setProperty('--my', `${y - r.top}px`);
    }
    const tilt = reduce() ? null : target?.closest?.('[data-tilt]');
    if (tilted && tilted !== tilt) {
      tilted.style.setProperty('--rx', '0deg');
      tilted.style.setProperty('--ry', '0deg');
    }
    tilted = tilt;
    if (tilt) {
      const r = tilt.getBoundingClientRect();
      const px = (x - r.left) / r.width - 0.5;
      const py = (y - r.top) / r.height - 0.5;
      tilt.style.setProperty('--rx', `${(-py * 8).toFixed(2)}deg`);
      tilt.style.setProperty('--ry', `${(px * 10).toFixed(2)}deg`);
    }
  };

  window.addEventListener(
    'pointermove',
    (e) => {
      last = { x: e.clientX, y: e.clientY, target: e.target };
      if (!frame) frame = requestAnimationFrame(update);
    },
    { passive: true }
  );
}
