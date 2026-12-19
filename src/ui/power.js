// The kick's power bar: a small bar over the player's head while the kick is
// held, which stays a moment after the kick goes, then fades.
export function createPowerGauge(el) {
  const fill = el.querySelector('.power-fill');
  let shown = false;
  let linger = 0; // s left to show the last power after a kick
  let level = 0;
  const show = (on) => {
    if (on !== shown) {
      shown = on;
      el.classList.toggle('on', on);
    }
  };
  return {
    // the kick went with power p
    release(p) {
      if (!shown) return; // a quick tap: no bar
      level = p;
      linger = 0.4;
    },
    // charge: 0..1 while held (-1: not held); heldFor: s; x, y: px over the head
    update(dt, charge, heldFor, x, y) {
      if (charge >= 0) {
        level = charge;
        if (heldFor > 0.08) show(true);
      } else if (linger > 0) {
        linger -= dt;
        if (linger <= 0) show(false);
      } else show(false);
      if (!shown) return;
      el.style.transform = `translate(${x.toFixed(1)}px, ${y.toFixed(1)}px) translate(-50%, -100%)`;
      fill.style.width = `${(level * 100).toFixed(1)}%`;
      el.classList.toggle('max', level >= 0.999);
    },
  };
}
