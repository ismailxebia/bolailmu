// Player input: keyboard (WASD / arrows, Shift = sprint, Space = kick: hold
// it for more power, R = ball back to the centre spot) and a floating joystick that appears
// wherever a finger (or the mouse) presses on the canvas. Two fingers =
// pinch zoom (handled by the camera rig), which releases the joystick.
export function createInput(canvas, { joyEl, knobEl, kickBtn, ultimateBtn, isFreeCamera, signal }) {
  const on = { signal };
  const keys = new Set();
  const state = {
    x: 0, // right
    y: 0, // forward (away from the camera)
    sprint: false,
    analog: false, // true while the joystick drives movement
    kick: false, // a kick was let go this frame...
    ultimate: false,
    charging: false,
    kickPower: 0, // ... with this much power (0..1, from how long it was held)
    reset: false,
  };
  // holding the kick charges it: full in CHARGE_FULL s; held on past
  // CHARGE_MAX s it goes by itself
  const CHARGE_FULL = 0.8;
  const CHARGE_MAX = 1.2;
  let chargeAt = -1;
  const held = () => (performance.now() - chargeAt) / 1000;
  const startCharge = () => {
    if (chargeAt < 0) chargeAt = performance.now();
  };
  const releaseCharge = () => {
    if (chargeAt < 0) return;
    state.kickPower = Math.min(1, held() / CHARGE_FULL);
    state.kick = true;
    chargeAt = -1;
  };
  const MOVE_KEYS = ['w', 'a', 's', 'd', 'arrowup', 'arrowdown', 'arrowleft', 'arrowright', ' ', 'shift'];

  window.addEventListener('keydown', (e) => {
    const k = e.key.toLowerCase();
    if (e.metaKey || e.ctrlKey || e.altKey) return;
    if (MOVE_KEYS.includes(k)) e.preventDefault();
    if (k === ' ' && !e.repeat) startCharge();
    if (k === 'r' && !e.repeat) state.reset = true;
    if (k === 'q' && !e.repeat) state.ultimate = true;
    keys.add(k);
  }, on);
  window.addEventListener('keyup', (e) => {
    const k = e.key.toLowerCase();
    keys.delete(k);
    if (k === ' ') releaseCharge();
  }, on);
  window.addEventListener('blur', () => {
    keys.clear();
    chargeAt = -1;
    state.kick = state.ultimate = false;
  }, on);

  // ---- floating joystick ---------------------------------------------------------
  const RADIUS = 56; // px of knob travel
  const joy = { id: null, ox: 0, oy: 0, x: 0, y: 0 };
  const pointers = new Set();
  const show = (on) => joyEl && joyEl.classList.toggle('on', on);

  canvas.addEventListener('pointerdown', (e) => {
    pointers.add(e.pointerId);
    if (isFreeCamera()) return;
    if (pointers.size > 1) {
      release();
      return;
    }
    if (e.button !== undefined && e.button > 0) return;
    joy.id = e.pointerId;
    joy.ox = e.clientX;
    joy.oy = e.clientY;
    joy.x = joy.y = 0;
    if (joyEl) {
      joyEl.style.left = `${e.clientX}px`;
      joyEl.style.top = `${e.clientY}px`;
    }
    if (knobEl) knobEl.style.transform = 'translate(-50%, -50%)';
    show(true);
  }, on);
  canvas.addEventListener('pointermove', (e) => {
    if (e.pointerId !== joy.id) return;
    let dx = e.clientX - joy.ox;
    let dy = e.clientY - joy.oy;
    const d = Math.hypot(dx, dy);
    if (d > RADIUS) {
      // drag the base along so the stick never "runs out"
      joy.ox += (dx / d) * (d - RADIUS);
      joy.oy += (dy / d) * (d - RADIUS);
      dx = (dx / d) * RADIUS;
      dy = (dy / d) * RADIUS;
      if (joyEl) {
        joyEl.style.left = `${joy.ox}px`;
        joyEl.style.top = `${joy.oy}px`;
      }
    }
    joy.x = dx / RADIUS;
    joy.y = -dy / RADIUS;
    if (knobEl) knobEl.style.transform = `translate(calc(-50% + ${dx}px), calc(-50% + ${dy}px))`;
  }, on);
  const end = (e) => {
    pointers.delete(e.pointerId);
    if (e.pointerId === joy.id) release();
  };
  canvas.addEventListener('pointerup', end, on);
  canvas.addEventListener('pointercancel', end, on);
  canvas.addEventListener('lostpointercapture', end, on);
  function release() {
    joy.id = null;
    joy.x = joy.y = 0;
    show(false);
  }

  if (kickBtn) {
    kickBtn.addEventListener('pointerdown', (e) => {
      e.stopPropagation();
      e.preventDefault();
      kickBtn.setPointerCapture?.(e.pointerId);
      startCharge();
    }, on);
    const up = (e) => {
      e.stopPropagation();
      releaseCharge();
    };
    kickBtn.addEventListener('pointerup', up, on);
    kickBtn.addEventListener('pointercancel', up, on);
    kickBtn.addEventListener('lostpointercapture', up, on);
  }

  // A second finger need not generate a click while the first holds the stick.
  ultimateBtn.addEventListener('pointerdown', (e) => {
    // Reserve the button even while it fills. This finger must never
    // become a second canvas pointer and cancel an active sprint.
    e.stopPropagation();
    e.preventDefault();
    if (ultimateBtn.disabled || e.button > 0) return;
    ultimateBtn.setPointerCapture?.(e.pointerId);
    state.ultimate = true;
  }, on);
  ultimateBtn.addEventListener('click', (e) => {
    if (!ultimateBtn.disabled && e.detail === 0) state.ultimate = true; // keyboard or assistive activation
  }, on);

  // call once per frame
  function poll() {
    if (chargeAt >= 0 && held() >= CHARGE_MAX) releaseCharge();
    state.charging = chargeAt >= 0;
    let x = 0;
    let y = 0;
    if (keys.has('a') || keys.has('arrowleft')) x -= 1;
    if (keys.has('d') || keys.has('arrowright')) x += 1;
    if (keys.has('w') || keys.has('arrowup')) y += 1;
    if (keys.has('s') || keys.has('arrowdown')) y -= 1;
    state.analog = false;
    if (x || y) {
      const l = Math.hypot(x, y);
      x /= l;
      y /= l;
    } else if (joy.id !== null) {
      const m = Math.hypot(joy.x, joy.y);
      const dead = 0.12;
      if (m > dead) {
        const k = Math.min(1, (m - dead) / (1 - dead)) / m;
        x = joy.x * k;
        y = joy.y * k;
        state.analog = true;
      }
    }
    state.x = x;
    state.y = y;
    state.sprint = keys.has('shift') || (state.analog && Math.hypot(x, y) > 0.92);
    return state;
  }

  function consume(name) {
    const v = state[name];
    state[name] = false;
    return v;
  }

  return {
    state,
    poll,
    consume,
    cancelCharge() {
      chargeAt = -1;
      state.charging = state.kick = false;
    },
    get joystickActive() {
      return joy.id !== null;
    },
    // how far a kick being held has charged (0..1), or -1 (none), and for how long
    get charge() {
      return chargeAt < 0 ? -1 : Math.min(1, held() / CHARGE_FULL);
    },
    get chargeHeld() {
      return chargeAt < 0 ? 0 : held();
    },
  };
}
