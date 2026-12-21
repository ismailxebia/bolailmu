import { Vector3 } from 'three';
import { DRILLS } from '../game/passingLab.js';
import { distance } from '../game/passing.js';
import { throwDuration, throwProgress, throwHeight } from '../game/keeper.js';
import './passingHud.css';

export function createPassingHud(lab, signal) {
  const hud = document.getElementById('hud');
  const root = document.createElement('div');
  const pairs = !!lab.rivals;
  root.className = pairs ? 'practice-ui pair-match' : 'practice-ui';
  const panel = pairs ? `
    <div class="pair-score" data-home="${lab.home}" aria-label="Skor">
      <span>${lab.kits[0].name}</span><b></b><span>${lab.kits[1].name}</span>
    </div>` : `
    <div class="practice-options" role="group" aria-label="Pilih skenario latihan">
      ${DRILLS.map((label, i) => `<button type="button" aria-keyshortcuts="${i + 1}">${label}</button>`).join('')}
    </div>`;
  root.innerHTML = `
    <div class="restart-fade" aria-hidden="true"></div>
    <div class="practice-bar">
      ${panel}
      <output aria-live="polite"></output>
    </div>
    <div class="pass-cursor"></div>
    <div class="pass-target"></div>
    <svg class="delivery" aria-hidden="true" width="100%" height="100%" style="display:none">
      <path stroke="#09374a" stroke-width="4.5" opacity=".28"/>
      <path stroke="#dbfff9" stroke-width="2" opacity=".92"/>
      <g class="bounce">
        <ellipse rx="15" ry="7" stroke="#11333f" stroke-width="4" opacity=".46"/>
        <ellipse rx="15" ry="7" stroke="#fff6ad" stroke-width="2.5" fill="#ffdc4430"/>
        <ellipse rx="4" ry="2.5" fill="#fff"/>
      </g>
    </svg>
    <button class="lab-pass" type="button" aria-keyshortcuts="J">Oper</button>
    <button class="lab-through" type="button" aria-keyshortcuts="K">Terobos</button>`;
  hud.classList.add('practicing');
  hud.classList.toggle('team-play', pairs);
  hud.append(root);
  const buttons = Array.from(root.querySelectorAll('.practice-options button'));
  const fade = root.querySelector('.restart-fade');
  const score = root.querySelector('.pair-score b');
  const result = root.querySelector('output');
  const cursor = root.querySelector('.pass-cursor');
  const target = root.querySelector('.pass-target');
  const trajectory = root.querySelector('.delivery');
  const paths = trajectory.querySelectorAll('path');
  const spot = trajectory.querySelector('.bounce');
  const point = new Vector3();
  const kick = document.getElementById('btn-kick');
  const reset = document.getElementById('btn-reset');
  const kickLabel = kick.getAttribute('aria-label');
  const kickTitle = kick.title;
  const resetLabel = reset.getAttribute('aria-label');
  const resetTitle = reset.title;
  const resetText = lab.full ? 'Ulangi 5 vs 5' : pairs ? 'Ulangi 2 vs 2' : 'Ulangi latihan';
  reset.setAttribute('aria-label', resetText);
  reset.title = resetText + ' (R)';
  let lastDrill, lastActor, lastMessage, lastMode;

  function project(el, pos, height, camera) {
    point.set(pos.x, height, pos.z).project(camera);
    el.hidden = Math.abs(point.z) > 1 || Math.abs(point.x) > 1 || Math.abs(point.y) > 1;
    if (!el.hidden) el.style.transform = 'translate(' + ((point.x + 1) * .5 * innerWidth).toFixed(1) +
      'px,' + ((1 - point.y) * .5 * innerHeight).toFixed(1) + 'px) translate(-50%,-50%)';
  }

  function showDelivery(camera, plan) {
    trajectory.style.display = plan ? '' : 'none';
    if (!plan) return;
    // Match the flight solver in world space so foreshortening and zoom
    // work naturally. Only the final palm pose is unknown before release.
    const start = lab.ball.pos;
    const duration = throwDuration(distance(start, plan.target));
    let d = '', x, y;
    for (let i = 0; i <= 32; i++) {
      const t = i / 32;
      point.lerpVectors(start, plan.target, throwProgress(t, duration));
      point.y = throwHeight(t, duration, start.y, lab.ball.R);
      point.project(camera);
      x = ((1 + point.x) * innerWidth / 2).toFixed(1);
      y = ((1 - point.y) * innerHeight / 2).toFixed(1);
      d += (i ? 'L' : 'M') + x + ' ' + y;
    }
    for (const path of paths) path.setAttribute('d', d);
    spot.setAttribute('transform', 'translate(' + x + ' ' + y + ')');
  }

  const view = {
    nextDrill: null, pairs,
    get defending() { return !!lab.defending; },
    get directing() { return !!lab.directing; },
    get locked() { return !!(lab.skills?.locked || lab.retry || (lab.restart && !lab.directing) || (lab.holder && !lab.directing)); },
    get active() { return lab.cursor ?? lab.active; },
    passBtn: root.querySelector('.lab-pass'),
    throughBtn: root.querySelector('.lab-through'),
    showControls() {
      kick.insertAdjacentHTML('beforeend', '<span>Tembak</span>');
      if (pairs) return;
      document.getElementById('hint').textContent = 'J Oper · K Terobos · Spasi Tembak · 1–3 Skenario · R Ulang';
    },
    update(camera, guide, delivery) {
      if (pairs) {
        if (lab.restart || fade.style.opacity) fade.style.opacity = lab.restart ? String(lab.restart.fade) : '';
        const text = lab.score.join('  –  ');
        if (score.textContent !== text) score.textContent = text;
        const mode = view.directing ? lab.restart && !lab.restart.throwing ? 'setKick' : 'keeper' : view.locked ? 'waiting' : view.defending ? 'defend' : 'attack';
        if (lastMode !== mode) {
          const defend = mode === 'defend';
          const keeper = mode === 'keeper';
          hud.classList.toggle('defending-pair', defend);
          hud.classList.toggle('keeper-pair', view.directing);
          view.passBtn.textContent = defend ? 'Tekan' : 'Oper';
          view.throughBtn.textContent = defend ? 'Ganti' : 'Terobos';
          const label = mode === 'setKick' ? 'Lambung' : keeper ? 'Lempar' : defend ? 'Tekel' : 'Tembak';
          kick.querySelector('span').textContent = label;
          kick.setAttribute('aria-label', label);
          kick.title = label + ' (Spasi)';
          for (const b of [kick, view.passBtn, view.throughBtn]) b.disabled = view.locked;
          document.getElementById('hint').textContent = view.directing
            ? 'WASD Arah · Tahan Spasi untuk jarak · J Oper cepat'
            : defend
            ? 'J Tekan · K Ganti · X Tekel · E Jurus ST · Z Perisai'
            : 'Shift Sprint · J Oper · K Terobos · Spasi Tembak · Q Jurus ST';
          lastMode = mode;
        }
        // A teammate knocked down by a charge needs to recover first.
        const noSwitch = mode === 'defend' && !lab.nextDefender();
        const disabled = view.locked || view.directing || noSwitch;
        if (view.throughBtn.disabled !== disabled) view.throughBtn.disabled = disabled;
      } else if (lastDrill !== lab.drill) {
        buttons.forEach((b, i) => b.setAttribute('aria-pressed', String(i === lab.drill)));
        lastDrill = lab.drill;
      }
      if (lastActor !== view.active) {
        cursor.textContent = pairs ? view.active.role + ' ' + view.active.number : lab.active === lab.team[0] ? '10' : '07';
        lastActor = view.active;
      }
      const message = lab.restart ? lab.message : view.directing ? (delivery ? 'Lepas untuk melempar' : 'Tahan ' + (document.body.classList.contains('touch') ? 'Lempar' : 'Spasi') + ' · Arahkan')
        : pairs && lab.started && !view.locked
        ? (view.defending ? 'Bertahan' : 'Menyerang')
        : lab.message + (!pairs && lab.completed ? ' · ' + lab.completed + ' sukses' : '');
      if (message !== lastMessage) {
        result.textContent = message;
        lastMessage = message;
      }
      if (lab.restart && !view.directing) cursor.hidden = true;
      else project(cursor, view.active.pos, lab.restart?.throwing ? 2.45 : 2.13, camera);
      if (delivery || trajectory.style.display !== 'none') showDelivery(camera, delivery);
      if (guide?.receiver && guide.target) {
        target.classList.toggle('risky', guide.risky);
        project(target, guide.target, .12, camera);
      } else if (view.defending && lab.mate && !lab.mate.reaction && !lab.mate.defending) {
        target.classList.remove('risky');
        project(target, lab.mate.pos, .08, camera);
      } else target.hidden = true;
    },
  };
  buttons.forEach((button, i) => button.addEventListener('click', () => {
    view.nextDrill = i;
    button.blur();
  }, { signal }));
  if (!pairs) window.addEventListener('keydown', e => {
    if (e.repeat || e.metaKey || e.ctrlKey || e.altKey) return;
    if (['1', '2', '3'].includes(e.key)) view.nextDrill = Number(e.key) - 1;
  }, { signal });
  signal.addEventListener('abort', () => {
    hud.classList.remove('practicing', 'team-play', 'defending-pair', 'keeper-pair');
    kick.disabled = false;
    kick.setAttribute('aria-label', kickLabel);
    kick.title = kickTitle;
    kick.querySelector('span')?.remove();
    reset.setAttribute('aria-label', resetLabel);
    reset.title = resetTitle;
    root.remove();
  }, { once: true });
  return view;
}
