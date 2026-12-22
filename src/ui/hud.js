import { DEFAULT_STYLE, STYLE_LABELS, MATCH_STYLES } from '../core/styles.js';

import { QUAKE_RADIUS } from '../game/defense.js';
import { FIRE_REACTION_TIME } from '../game/fireTornado.js';

// Minimal HUD: camera mode, time of day, sound, fullscreen, a kick button on
// touch screens + a fading hint.
const ICONS = {
  camera:
    '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 7.5A2.5 2.5 0 0 1 6.5 5h7A2.5 2.5 0 0 1 16 7.5v.7l3.4-2a1 1 0 0 1 1.6.8v10a1 1 0 0 1-1.6.8l-3.4-2v.7a2.5 2.5 0 0 1-2.5 2.5h-7A2.5 2.5 0 0 1 4 16.5z"/></svg>',
  sun: '<svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="4.2"/><g stroke-width="2" stroke-linecap="round"><path d="M12 2.5v2.2M12 19.3v2.2M2.5 12h2.2M19.3 12h2.2M5.3 5.3l1.6 1.6M17.1 17.1l1.6 1.6M5.3 18.7l1.6-1.6M17.1 6.9l1.6-1.6"/></g></svg>',
  sunset:
    '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6.5 15.5a5.5 5.5 0 0 1 11 0z"/><g stroke-width="2" stroke-linecap="round"><path d="M3 18.5h18M12 4.5v2.5M4.8 8.3l1.7 1.7M19.2 8.3l-1.7 1.7"/></g></svg>',
  moon: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M15.8 3.6a8.6 8.6 0 1 0 4.6 13.9A7.2 7.2 0 0 1 15.8 3.6z"/><circle cx="18.6" cy="5.2" r="1.1"/><circle cx="21" cy="9.4" r="0.8"/></svg>',
  soundOff:
    '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 9.5h3.5L12 5.5v13l-4.5-4H4z"/><g stroke-width="2" stroke-linecap="round"><path d="M16 9.5l5 5M21 9.5l-5 5"/></g></svg>',
  soundOn:
    '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 9.5h3.5L12 5.5v13l-4.5-4H4z"/><g stroke-width="2" stroke-linecap="round" fill="none"><path d="M15.5 9a4.5 4.5 0 0 1 0 6M18 6.5a8 8 0 0 1 0 11"/></g></svg>',
  expand:
    '<svg viewBox="0 0 24 24" aria-hidden="true"><g stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" fill="none"><path d="M4 9V4h5M20 9V4h-5M4 15v5h5M20 15v5h-5"/></g></svg>',
  brush:
    '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M19.4 3.3a1.7 1.7 0 0 1 2.4 2.4l-8.4 9.1-3.1-3.1z"/><path d="M8.9 13.2l2.9 2.9c-.2 3-2.6 5-6.1 5-1.3 0-2.6-.3-3.3-.9 1.4-.5 2-1.5 2.1-3 .2-2.4 2-4.1 4.4-4z"/></svg>',
  map: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M3.5 6.2l5.2-2.1 6.6 2.4 5.2-2.1v13.4l-5.2 2.1-6.6-2.4-5.2 2.1z" fill="none" stroke-width="1.9" stroke-linejoin="round"/><path d="M8.7 4.1v13.4M15.3 6.5v13.4" fill="none" stroke-width="1.9"/></svg>',
  ball:
    '<svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="9.2" fill="#fffcf3" stroke-width="1.8"/><path d="M12 8.3l3.4 2.5-1.3 4H9.9l-1.3-4z"/><g stroke-width="1.5" stroke-linecap="round" fill="none"><path d="M12 8.3V3.2M15.4 10.8l4.6-1.6M14.1 14.8l2.9 4.1M9.9 14.8L7 18.9M8.6 10.8L4 9.2"/></g></svg>',
};

const TIMES = {
  day: { icon: 'sun', label: 'Siang' },
  golden: { icon: 'sunset', label: 'Sore' },
  night: { icon: 'moon', label: 'Malam' },
};

function setupMapMenu(button, menu, maps, mapId, onMap, signal) {
  if (!button || !menu) return () => {};
  const on = { signal };
  const current = maps.find(m => m.id === mapId) || maps[0];
  button.hidden = !onMap || maps.length < 2;
  button.disabled = false;
  if (button.hidden) return () => {};
  button.innerHTML = ICONS.map + '<span></span>';
  button.querySelector('span').textContent = current.label;
  button.setAttribute('aria-label', 'Pilih map, sekarang ' + current.label);

  let returnFocus = false;
  function close() {
    // Hiding a focused option alone can leave it receiving keys until the next paint.
    if (menu.contains(document.activeElement)) document.activeElement.blur();
    menu.hidden = true;
    button.setAttribute('aria-expanded', 'false');
  }
  function align() {
    if (menu.hidden) return;
    const room = window.innerWidth - menu.offsetParent.getBoundingClientRect().left - 10;
    menu.style.left = Math.min(button.offsetLeft, room - menu.offsetWidth) + 'px';
  }
  function toggle() {
    if (!menu.hidden) return close();
    if (button.disabled || button.closest('.hidden, .cinematic, .duel-cast, .choosing-save')) return;
    returnFocus = button.matches(':focus-visible');
    menu.hidden = false;
    button.setAttribute('aria-expanded', 'true');
    align();
    menu.querySelector('[aria-checked="true"]').focus();
  }
  menu.replaceChildren(...maps.map(map => {
    const option = document.createElement('button');
    option.type = 'button';
    option.tabIndex = -1;
    option.textContent = map.label;
    option.setAttribute('role', 'menuitemradio');
    option.setAttribute('aria-checked', String(map === current));
    option.addEventListener('click', () => {
      if (menu.hidden) return;
      close();
      if (map === current || button.disabled) return;
      button.disabled = true;
      button.querySelector('span').textContent = map.label + '…';
      onMap(map.id);
    }, on);
    return option;
  }));

  // Keep menu navigation and Space out of the movement and shot handlers.
  menu.addEventListener('keydown', e => {
    if (e.key === 'Tab') return;
    e.stopPropagation();
    if (e.key === 'Escape' || e.key.toLowerCase() === 'p') {
      if (e.repeat) return;
      close();
      // When opened from the pitch with P, arrows and Space belong to the player again.
      if (returnFocus) button.focus();
      return;
    }
    const items = [...menu.children];
    const index = items.indexOf(e.target);
    const step = { ArrowUp: -1, ArrowDown: 1, Home: -index, End: items.length - 1 - index }[e.key];
    if (step === undefined) return;
    e.preventDefault();
    items[(index + step + items.length) % items.length].focus();
  }, on);
  button.addEventListener('click', toggle, on);
  button.addEventListener('keydown', e => {
    if (e.key === ' ') e.stopPropagation();
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault();
      e.stopPropagation();
      toggle();
    }
  }, on);
  function dismiss(e) {
    if (!menu.hidden && !button.contains(e.target) && !menu.contains(e.target)) close();
  }
  document.addEventListener('pointerdown', dismiss, { signal, capture: true });
  document.addEventListener('focusin', dismiss, on);
  window.addEventListener('resize', align, on);
  signal?.addEventListener('abort', close);
  return toggle;
}

// maps: [{ id, label }], onMap(id) switches the world (rebuilt from scratch)
// onStyle(name) switches the art style in MATCH_STYLES order.
export function createHud({ skill, quake = false, rig, env, ambience, modes, presetOrder, signal, maps = [], mapId = null, onMap = null, style = DEFAULT_STYLE, onStyle = null, showGuide = true, onGuide }) {
  const on = { signal };
  const $ = (id) => document.getElementById(id);
  const camBtn = $('btn-cam');
  const mapBtn = $('btn-map');
  const timeBtn = $('btn-time');
  const styleBtn = $('btn-style');
  const guideBtn = $('btn-guide');
  guideBtn.setAttribute('aria-pressed', String(showGuide));
  const toggleGuide = () => {
    showGuide = !showGuide;
    guideBtn.setAttribute('aria-pressed', String(showGuide));
    onGuide(showGuide);
  };
  const soundBtn = $('btn-sound');
  const fullBtn = $('btn-full');
  const hud = $('hud');

  const setCam = (mode) => {
    camBtn.innerHTML = `${ICONS.camera}<span>${modes[mode].label}</span>`;
  };
  const setTime = (name) => {
    const t = TIMES[name] || TIMES.day;
    timeBtn.innerHTML = `${ICONS[t.icon]}<span>${t.label}</span>`;
    timeBtn.title = 'Waktu: siang / sore / malam (T)';
  };
  let curStyle = style;
  const setStyleLabel = (name) => {
    if (!styleBtn) return;
    styleBtn.innerHTML = `${ICONS.brush}<span>${STYLE_LABELS[name]}</span>`;
    styleBtn.setAttribute('aria-label', 'Gaya gambar ' + STYLE_LABELS[name]);
    styleBtn.setAttribute('aria-pressed', name !== 'normal' ? 'true' : 'false');
    styleBtn.hidden = !onStyle;
  };
  const toggleStyle = () => {
    if (!onStyle) return;
    curStyle = MATCH_STYLES[(MATCH_STYLES.indexOf(curStyle) + 1) % MATCH_STYLES.length];
    onStyle(curStyle);
    setStyleLabel(curStyle);
  };
  const setSound = (on) => {
    soundBtn.innerHTML = on ? ICONS.soundOn : ICONS.soundOff;
    soundBtn.setAttribute('aria-pressed', on ? 'true' : 'false');
  };
  fullBtn.innerHTML = ICONS.expand;
  const toggleMap = setupMapMenu(mapBtn, $('map-menu'), maps, mapId, onMap, signal);
  setCam(rig.mode);
  setTime(env.preset);
  setStyleLabel(curStyle);
  setSound(ambience.on);

  rig.onModeChange = setCam;
  const toggleTime = () => {
    const i = presetOrder.indexOf(env.preset);
    const next = presetOrder[(i + 1) % presetOrder.length];
    env.setPreset(next);
    ambience.setNight(next === 'night');
    setTime(next);
  };
  const toggleSound = () => setSound(ambience.toggle());
  // Fullscreen may be missing (iPhone Safari) or refused (inside a sandboxed
  // frame): hide the button then, and never let a refusal throw.
  const canFull = !!(document.fullscreenEnabled || document.webkitFullscreenEnabled);
  if (!canFull) fullBtn.hidden = true;
  const toggleFull = () => {
    if (!canFull) return;
    try {
      const el = document.documentElement;
      const active = document.fullscreenElement || document.webkitFullscreenElement;
      const r = active
        ? (document.exitFullscreen || document.webkitExitFullscreen)?.call(document)
        : (el.requestFullscreen || el.webkitRequestFullscreen)?.call(el);
      r?.catch?.(() => {});
    } catch {
      /* refused */
    }
  };

  camBtn.addEventListener('click', () => rig.cycleMode(), on);
  timeBtn.addEventListener('click', toggleTime, on);
  styleBtn?.addEventListener('click', toggleStyle, on);
  guideBtn.addEventListener('click', toggleGuide, on);
  soundBtn.addEventListener('click', toggleSound, on);
  fullBtn.addEventListener('click', toggleFull, on);
  // keep HUD clicks from reaching the canvas
  for (const b of [camBtn, timeBtn, styleBtn, guideBtn, soundBtn, fullBtn, mapBtn]) b?.addEventListener('pointerdown', (e) => e.stopPropagation(), on);

  window.addEventListener('keydown', (e) => {
    if (e.repeat || e.metaKey || e.ctrlKey) return;
    const k = e.key.toLowerCase();
    if (k === 'c') rig.cycleMode();
    else if (k === 't') toggleTime();
    else if (k === 'g') toggleStyle();
    else if (k === 'v') toggleGuide();
    else if (k === 'm') toggleSound();
    else if (k === 'f') toggleFull();
    else if (k === 'p') toggleMap();
    else if (k === 'h') hud.classList.toggle('hidden');
  }, on);

  const slideBtn = $('btn-slide');
  const trapBtn = $('btn-trap');
  const shieldBtn = $('btn-shield');
  const choice = $('fire-choice');
  const counter = $('fire-shield');
  const ordinary = $('fire-ordinary');
  const countdown = $('fire-time');
  const progress = $('fire-progress');
  let lastTenths = -1;
  choice.hidden = ordinary.disabled = counter.disabled = true;
  hud.classList.remove('choosing-save');
  const status = (button, label) => {
    if (!button) return () => {};
    const text = button.querySelector('span');
    let previous;
    return (enabled, cooldown) => {
      const seconds = Math.ceil(cooldown);
      const ready = enabled && seconds === 0;
      if (button.disabled === ready) button.disabled = !ready;
      if (previous !== seconds) {
        text.textContent = seconds ? seconds + ' dtk' : label;
        button.setAttribute('aria-label', seconds ? label + ', tersedia dalam ' + seconds + ' detik' : label);
        previous = seconds;
      }
    };
  };
  const slide = status(slideBtn, 'Tekel');
  const trapName = quake ? 'Gempa' : 'Pusaran';
  if (trapBtn) {
    trapBtn.classList.toggle('quake', quake);
    trapBtn.title = quake ? `Jatuhkan lawan dalam radius ${QUAKE_RADIUS} m (E)` : 'Hentakkan kaki untuk membuat pusaran air (E)';
  }
  const trap = status(trapBtn, trapName);
  const shield = status(shieldBtn, 'Perisai');
  const kickBtn = $('btn-kick');
  if (kickBtn) kickBtn.innerHTML = ICONS.ball;
  const hint = $('hint');
  const touch = window.matchMedia('(any-pointer: coarse)').matches || navigator.maxTouchPoints > 0;
  document.body.classList.toggle('touch', touch);
  hint.textContent = touch
    ? `Ketuk bola untuk oper, tahan untuk menembak · Giring bola lalu ketuk ${skill} saat siap`
    : `WASD lari · Shift sprint · Spasi tendang · Q ${skill} · X tekel · E ${trapName} · Z Perisai Air kiper · R reset`;
  hint.classList.remove('fade');
  const fadeT = setTimeout(() => hint.classList.add('fade'), 9000);
  signal?.addEventListener('abort', () => clearTimeout(fadeT));

  return {
    defense(actions, enabled = true) {
      const available = enabled && actions.available;
      slide(available, actions.slideCD);
      trap(available, actions.trapCD);
    },
    waterShield(ws, fire, enabled = true) {
      shield(enabled && ws.available && !fire.active, ws.cd);
      if (choice.hidden === fire.choosing) {
        choice.hidden = ordinary.disabled = counter.disabled = !fire.choosing;
        hud.classList.toggle('choosing-save', fire.choosing);
      }
      if (!fire.choosing) return;
      const tenths = Math.ceil(fire.remaining * 10);
      if (lastTenths !== tenths) {
        countdown.textContent = (tenths / 10).toFixed(1).replace('.', ',');
        lastTenths = tenths;
      }
      progress.style.transform = 'scaleX(' + fire.remaining / FIRE_REACTION_TIME + ')';
    },
    restoreStyle(requested, active) {
      if (curStyle !== requested) return;
      curStyle = active;
      setStyleLabel(active);
    },
    hide() {
      hud.classList.add('hidden');
    },
  };
}
