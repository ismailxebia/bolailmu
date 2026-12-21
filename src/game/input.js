// Movement and shooting share the same camera-relative axes, including
// when the orbit camera is nearly vertical. The output retains stick strength.
export function pitchInput(input, camera, out) {
  camera.getWorldDirection(out);
  out.y = 0;
  if (out.lengthSq() < 1e-6) out.set(0, 0, -1);
  out.normalize();
  const { x, z } = out;
  return out.set(-z * input.x + x * input.y, 0, x * input.x + z * input.y);
}

// Player input: keyboard (WASD / arrows, Shift = sprint, Space = kick: hold
// it for more power, R = reset). Touch uses a dedicated stick so another
// finger can orbit or zoom on the canvas, including in free-camera mode.
export function createInput(canvas, { joyEl, knobEl, kickBtn, resetBtn, ultimateBtn, slideBtn, trapBtn, shieldBtn, counterBtn, ordinaryBtn, isFreeCamera, signal, rng = Math.random, passing }) {
  const on = { signal };
  const keys = new Set();
  const state = {
    x: 0, // right
    y: 0, // forward (away from the camera)
    sprint: false,
    analog: false, // true while the joystick drives movement
    kickInput: {},
    kick: false, // a kick was let go this frame...
    ultimate: false,
    slide: false,
    challenge: false,
    switchPlayer: false,
    contain: false,
    trap: false,
    shield: false,
    ordinary: false,
    charging: false,
    kickPower: 0, // ... with this much power (0..1, from how long it was held)
    reset: false,
  };
  // holding the kick charges it: full in CHARGE_FULL s; held on past
  // CHARGE_MAX s it goes by itself
  const CHARGE_FULL = 0.8;
  const CHARGE_MAX = 1.2;
  let chargeAt = -1;
  let heldBy = null;
  let press = null;
  const cancelPress = () => {
    press = null;
    state.contain = state.switchPlayer = state.challenge = false;
    if (passing?.pairs) state.slide = false;
  };
  const actions = passing ? { ' ': 'shot', j: 'pass', k: 'through' } : { ' ': 'shot' };
  let variation = 0;
  // A thumb or a direction key can lift one frame before the shoot
  // button. Keep that direction for the shot only, never for locomotion.
  const lastAim = {};
  let aimUntil = -1;
  function saveAim() {
    if (chargeAt < 0 || performance.now() < aimUntil) return;
    readMovement(lastAim);
    aimUntil = performance.now() + 70;
  }
  const aim = (live) => !live.x && !live.y && performance.now() < aimUntil ? lastAim : live;
  const held = () => (performance.now() - chargeAt) / 1000;
  const startCharge = (kind, source) => {
    if (chargeAt >= 0 || (passing && state.kick) || passing?.locked) return;
    if (passing?.directing) {
      if (kind === 'through') return;
      kind = kind === 'shot' ? 'throw' : 'outlet';
    }
    if (passing?.defending) {
      if (kind === 'through') state.switchPlayer = true;
      else if (kind === 'shot') state.slide = true;
      else if (!press) press = { source, actor: passing.active, start: performance.now() };
      return;
    }
    state.kickKind = kind;
    state.kickActor = passing?.active;
    heldBy = source;
    aimUntil = -1;
    // One sample per press, shared by the live arrow and the eventual shot.
    variation = rng() * 2 - 1;
    chargeAt = performance.now();
  };
  const chargeFull = () => state.kickKind === 'throw' ? 1.05 : state.kickKind === 'shot' ? CHARGE_FULL : .65;
  const releaseCharge = (source = heldBy) => {
    if (press && source === press.source) {
      if (passing.defending && passing.active === press.actor && performance.now() - press.start < 170) {
        state.challenge = true;
      }
      press = null;
      state.contain = false;
      return;
    }
    if (chargeAt < 0 || source !== heldBy) return;
    state.kickPower = Math.min(1, held() / chargeFull());
    // Direction can change between a release and the next animation frame.
    readMovement(state.kickInput);
    Object.assign(state.kickInput, aim(state.kickInput));
    state.kick = true;
    chargeAt = -1;
  };
  const DIRECTIONS = ['w', 'a', 's', 'd', 'arrowup', 'arrowdown', 'arrowleft', 'arrowright'];
  const MOVE_KEYS = [...DIRECTIONS, ' ', 'shift'];

  window.addEventListener('keydown', (e) => {
    const k = e.key.toLowerCase();
    if (e.metaKey || e.ctrlKey || e.altKey) return;
    if (MOVE_KEYS.includes(k)) e.preventDefault();
    if (Object.hasOwn(actions, k) && !e.repeat) {
      if (ordinaryBtn && !ordinaryBtn.disabled) {
        if (k === ' ') state.ordinary = true;
      } else startCharge(actions[k], k);
    }
    if (k === 'r' && !e.repeat) state.reset = true;
    if (k === 'q' && !e.repeat) state.ultimate = true;
    if (k === 'x' && !e.repeat && (!passing || passing.defending)) state.slide = true;
    if (k === 'e' && !e.repeat) state.trap = true;
    if (k === 'z' && !e.repeat) state.shield = true;
    if (DIRECTIONS.includes(k) && !e.repeat) aimUntil = -1;
    keys.add(k);
  }, on);
  window.addEventListener('keyup', (e) => {
    const k = e.key.toLowerCase();
    if (keys.has(k) && DIRECTIONS.includes(k)) saveAim();
    keys.delete(k);
    if (Object.hasOwn(actions, k)) releaseCharge(k);
  }, on);
  window.addEventListener('blur', () => {
    keys.clear();
    pointers.clear();
    release();
    cancelPress();
    chargeAt = -1;
    state.kick = state.ultimate = state.slide = state.trap = state.shield = state.ordinary = false;
  }, on);

  const RADIUS = 56;
  const joy = { id: null, ox: 0, oy: 0, x: 0, y: 0, fixed: false, radius: RADIUS };
  const pointers = new Set();
  const show = (on) => joyEl?.classList.toggle('on', on);

  // The joystick is a sibling of the canvas. Capture only its own finger.
  joyEl?.addEventListener('pointerdown', (e) => {
    if (joy.id !== null || e.button > 0) return;
    e.preventDefault();
    joyEl.setPointerCapture(e.pointerId);
    const rect = joyEl.getBoundingClientRect();
    joy.fixed = true;
    joy.id = e.pointerId;
    joy.ox = rect.left + rect.width / 2;
    joy.oy = rect.top + rect.height / 2;
    joy.radius = rect.width * 0.35;
    show(true);
    move(e);
  }, on);

  // Keep the floating mouse stick on desktop.
  canvas.addEventListener('pointerdown', (e) => {
    if (joy.fixed || document.body.classList.contains('touch')) return;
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
  function move(e) {
    if (e.pointerId !== joy.id) return;
    let dx = e.clientX - joy.ox;
    let dy = e.clientY - joy.oy;
    const d = Math.hypot(dx, dy);
    if (d > joy.radius) {
      dx *= joy.radius / d;
      dy *= joy.radius / d;
      if (!joy.fixed && joyEl) {
        joy.ox = e.clientX - dx;
        joy.oy = e.clientY - dy;
        joyEl.style.left = `${joy.ox}px`;
        joyEl.style.top = `${joy.oy}px`;
      }
    }
    joy.x = dx / joy.radius;
    joy.y = -dy / joy.radius;
    if (knobEl) knobEl.style.transform = `translate(calc(-50% + ${dx}px), calc(-50% + ${dy}px))`;
  }
  const end = (e) => {
    pointers.delete(e.pointerId);
    if (e.pointerId === joy.id) {
      if (e.type === 'pointerup') saveAim();
      release();
    }
  };
  for (const target of [canvas, joyEl]) {
    target?.addEventListener('pointermove', move, on);
    target?.addEventListener('pointerup', end, on);
    target?.addEventListener('pointercancel', end, on);
    target?.addEventListener('lostpointercapture', end, on);
  }
  function release() {
    joy.id = null;
    joy.fixed = false;
    joy.radius = RADIUS;
    if (knobEl) knobEl.style.transform = '';
    joy.x = joy.y = 0;
    show(false);
  }

  signal?.addEventListener('abort', release, { once: true });
  window.addEventListener('resize', release, on);

  for (const [button, kind] of [[kickBtn, 'shot'], [passing?.passBtn, 'pass'], [passing?.throughBtn, 'through']]) {
    if (!button) continue;
    button.addEventListener('pointerdown', (e) => {
      e.stopPropagation();
      e.preventDefault();
      if (e.button > 0) return;
      button.setPointerCapture?.(e.pointerId);
      startCharge(kind, e.pointerId);
    }, on);
    const up = (e) => {
      e.stopPropagation();
      if (passing && e.type !== 'pointerup') {
        if (heldBy === e.pointerId) chargeAt = -1;
        if (press?.source === e.pointerId) cancelPress();
      } else releaseCharge(e.pointerId);
    };
    button.addEventListener('pointerup', up, on);
    button.addEventListener('pointercancel', up, on);
    button.addEventListener('lostpointercapture', up, on);
  }

  // Each action owns its pointer independently of the stick and camera.
  for (const [button, name] of [[ultimateBtn, 'ultimate'], [slideBtn, 'slide'], [trapBtn, 'trap'], [shieldBtn, 'shield'],
    [counterBtn, 'shield'], [ordinaryBtn, 'ordinary'], [resetBtn, 'reset']]) {
    button?.addEventListener('pointerdown', (e) => {
      e.stopPropagation();
      e.preventDefault();
      if (button.disabled || e.button > 0) return;
      button.setPointerCapture?.(e.pointerId);
      state[name] = true;
    }, on);
    button?.addEventListener('click', (e) => {
      if (!button.disabled && e.detail === 0) state[name] = true;
    }, on);
  }

  // call once per frame
  function poll() {
    if (passing && (state.kickActor !== passing.active || passing.defending || passing.locked)) {
      chargeAt = -1;
      state.kick = false;
    }
    if (passing?.pairs && (!passing.defending || (press && press.actor !== passing.active))) cancelPress();
    state.contain = !!press && performance.now() - press.start >= 170;
    if (chargeAt >= 0 && held() >= (passing?.directing ? 3 : CHARGE_MAX)) releaseCharge();
    state.charging = chargeAt >= 0;
    readMovement(state);
    return state;
  }

  function readMovement(out) {
    let x = 0;
    let y = 0;
    if (keys.has('a') || keys.has('arrowleft')) x -= 1;
    if (keys.has('d') || keys.has('arrowright')) x += 1;
    if (keys.has('w') || keys.has('arrowup')) y += 1;
    if (keys.has('s') || keys.has('arrowdown')) y -= 1;
    out.analog = false;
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
        out.analog = true;
      }
    }
    out.variation = variation;
    out.x = x;
    out.y = y;
    out.sprint = keys.has('shift') || (out.analog && Math.hypot(x, y) > 0.92);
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
      if (passing?.pairs) cancelPress();
    },
    get aim() {
      return aim(state);
    },
    get joystickActive() {
      return joy.id !== null;
    },
    // how far a kick being held has charged (0..1), or -1 (none), and for how long
    get charge() {
      return chargeAt < 0 ? -1 : Math.min(1, held() / chargeFull());
    },
    get chargeHeld() {
      return chargeAt < 0 ? 0 : held();
    },
  };
}
