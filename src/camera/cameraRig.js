import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { FIELD } from '../config.js';

// Broadcast-style camera on the near touchline. With a `follow` target (the
// player) it tracks them like a match camera; without one, drag / arrow keys
// pan along the pitch and it drifts when idle. Wheel / pinch zooms. "free"
// mode hands over to OrbitControls (orbiting around the player).
//   followZ: how much of the player's depth the camera follows (0..1)
export const MODES = {
  side: { pitch: 27, dist: 36.5, fov: 34, focusZ: -5.5, followZ: 0.6, zMin: -18, zMax: 10, label: 'Samping' },
  high: { pitch: 52, dist: 60, fov: 36, focusZ: -3, followZ: 0.35, zMin: -12, zMax: 6, label: 'Atas' },
  low: { pitch: 17, dist: 12.5, fov: 44, focusZ: -2, followZ: 1, zMin: -19, zMax: 12, label: 'Dekat' },
  free: { label: 'Bebas' },
};
export const MODE_ORDER = ['side', 'high', 'low', 'free'];

const DEG = Math.PI / 180;
const ease = (t) => t * t * (3 - 2 * t);

export class CameraRig {
  // opts.signal removes the listeners (map switch); opts.limitX = half length
  // of the pitch the camera may pan along
  constructor(camera, dom, opts = {}) {
    this.camera = camera;
    this.dom = dom;
    this.signal = opts.signal;
    this.limitX = opts.limitX ?? FIELD.halfLength;
    this.mode = 'side';
    const m = MODES.side;
    this.goal = new THREE.Vector3(0, 0, m.focusZ);
    this.focus = this.goal.clone();
    this.cur = { pitch: m.pitch, dist: m.dist, fov: m.fov };
    this.zoom = 1;
    this.zoomGoal = 1;
    this.idle = 100;
    this.autoDrift = true;
    this.time = 0;
    this.velX = 0;
    this.velZ = 0;
    this.lastMoveT = 0;
    this.keys = new Set();
    this.pointers = new Map();
    this.pinchDist = 0;
    this.transition = null;
    this.onModeChange = null;
    // { pos: Vector3, vel: Vector3 } to track, or null for a free-roaming camera
    this.follow = null;
    this._lastFollow = null;

    this.controls = new OrbitControls(camera, dom);
    this.controls.enabled = false;
    this.controls.enableDamping = true;
    this.controls.dampingFactor = 0.08;
    this.controls.minDistance = 4;
    this.controls.maxDistance = 130;
    this.controls.maxPolarAngle = 1.47;
    this.controls.screenSpacePanning = false;

    this._bind();
    this._applyPose(1);
  }

  _bind() {
    const el = this.dom;
    const signal = this.signal;
    el.addEventListener('pointerdown', (e) => {
      if (this.mode === 'free') return;
      el.setPointerCapture(e.pointerId);
      this.pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
      this.idle = 0;
      this.velX = this.velZ = 0;
      this.lastMoveT = performance.now();
      if (this.pointers.size === 2) this.pinchDist = this._pinch();
    }, { signal });
    el.addEventListener('pointermove', (e) => {
      if (this.mode === 'free' || !this.pointers.has(e.pointerId)) return;
      const p = this.pointers.get(e.pointerId);
      const dx = e.clientX - p.x;
      const dy = e.clientY - p.y;
      p.x = e.clientX;
      p.y = e.clientY;
      this.idle = 0;
      if (this.pointers.size === 1) {
        if (this.follow) return; // one finger drives the player's joystick
        const wpp = (2 * this.cur.dist * this.zoom * Math.tan((this.cur.fov * DEG) / 2)) / Math.max(el.clientHeight, 1);
        const mx = -dx * wpp;
        const mz = (-dy * wpp) / Math.max(Math.sin(this.cur.pitch * DEG), 0.35);
        this.goal.x += mx;
        this.goal.z += mz;
        // time-based release velocity (smoothed), so inertia feels the same at any frame/event rate
        const now = performance.now();
        const step = THREE.MathUtils.clamp((now - this.lastMoveT) / 1000, 1 / 240, 0.1);
        this.lastMoveT = now;
        this.velX += (mx / step - this.velX) * 0.5;
        this.velZ += (mz / step - this.velZ) * 0.5;
        this._clampGoal();
      } else if (this.pointers.size === 2) {
        this.velX = this.velZ = 0;
        const d = this._pinch();
        if (this.pinchDist > 0) this.zoomGoal = THREE.MathUtils.clamp(this.zoomGoal * (this.pinchDist / d), 0.55, 1.7);
        this.pinchDist = d;
      }
    }, { signal });
    const end = (e) => {
      if (!this.pointers.has(e.pointerId)) return;
      this.pointers.delete(e.pointerId);
      this.pinchDist = this.pointers.size === 2 ? this._pinch() : 0;
      if (this.pointers.size > 0) {
        this.velX = this.velZ = 0;
        return;
      }
      // a finger that stopped before lifting should not fling the camera
      if (performance.now() - this.lastMoveT > 90) this.velX = this.velZ = 0;
      const sp = Math.hypot(this.velX, this.velZ);
      const MAX = 20;
      if (sp > MAX) {
        this.velX *= MAX / sp;
        this.velZ *= MAX / sp;
      }
    };
    el.addEventListener('pointerup', end, { signal });
    el.addEventListener('pointercancel', end, { signal });
    el.addEventListener(
      'wheel',
      (e) => {
        if (this.mode === 'free') return;
        e.preventDefault();
        this.idle = 0;
        this.zoomGoal = THREE.MathUtils.clamp(this.zoomGoal * Math.exp(e.deltaY * 0.0012), 0.55, 1.7);
      },
      { passive: false, signal }
    );
    window.addEventListener('keydown', (e) => {
      this.keys.add(e.key.toLowerCase());
      this.idle = 0;
    }, { signal });
    window.addEventListener('keyup', (e) => this.keys.delete(e.key.toLowerCase()), { signal });
    window.addEventListener('blur', () => this.keys.clear(), { signal });
  }

  _pinch() {
    const [a, b] = [...this.pointers.values()];
    return Math.hypot(a.x - b.x, a.y - b.y) || 1;
  }

  _clampGoal() {
    const lim = this.limitX + 6;
    this.goal.x = THREE.MathUtils.clamp(this.goal.x, -lim, lim);
    this.goal.z = THREE.MathUtils.clamp(this.goal.z, -18, 8);
  }

  // jump straight to the framing the follow target asks for (no easing)
  snapToFollow() {
    if (!this.follow || this.mode === 'free') return;
    this.update(0);
    this.focus.copy(this.goal);
    this._applyPose(1);
  }

  setMode(mode) {
    if (mode === this.mode || !MODES[mode]) return;
    const cam = this.camera;
    const from = { pos: cam.position.clone(), target: this._currentTarget() };
    const prev = this.mode;
    this.mode = mode;
    this.zoomGoal = 1;
    this.velX = this.velZ = 0;
    if (mode === 'free') {
      this.controls.target.copy(this.focus);
      this.controls.enabled = true;
      this.controls.update();
    } else {
      this.controls.enabled = false;
      const m = MODES[mode];
      this.goal.z = m.focusZ;
      if (prev === 'free') {
        this.goal.x = THREE.MathUtils.clamp(this.controls.target.x, -this.limitX - 6, this.limitX + 6);
        this.focus.copy(this.goal);
        this.cur = { pitch: m.pitch, dist: m.dist, fov: m.fov };
        this.transition = { from, t: 0 };
      }
    }
    this.idle = 0;
    if (this.onModeChange) this.onModeChange(mode);
  }

  cycleMode() {
    const i = MODE_ORDER.indexOf(this.mode);
    this.setMode(MODE_ORDER[(i + 1) % MODE_ORDER.length]);
  }

  _currentTarget() {
    if (this.mode === 'free') return this.controls.target.clone();
    return this.focus.clone();
  }

  // where the rig looks at, also used to centre the shadow frustum
  get shadowFocus() {
    return this.mode === 'free' ? this.controls.target : this.focus;
  }

  _applyPose(k) {
    const cam = this.camera;
    const p = this.cur.pitch * DEG;
    const d = this.cur.dist * this.zoom;
    const desired = new THREE.Vector3(this.focus.x, d * Math.sin(p), this.focus.z + d * Math.cos(p));
    const look = this.focus.clone();
    if (this.transition) {
      const t = ease(Math.min(this.transition.t, 1));
      desired.lerpVectors(this.transition.from.pos, desired, t);
      look.lerpVectors(this.transition.from.target, look, t);
    }
    cam.position.lerp(desired, k);
    cam.lookAt(look);
    if (Math.abs(cam.fov - this.cur.fov) > 0.01) {
      cam.fov = this.cur.fov;
      cam.updateProjectionMatrix();
    }
  }

  update(dt) {
    this.time += dt;
    this.idle += dt;

    if (this.mode === 'free') {
      if (this.follow) {
        // carry the orbit along with the player
        const p = this.follow.pos;
        if (this._lastFollow) {
          const dx = p.x - this._lastFollow.x;
          const dz = p.z - this._lastFollow.z;
          this.controls.target.x += dx;
          this.controls.target.z += dz;
          this.camera.position.x += dx;
          this.camera.position.z += dz;
        }
        this._lastFollow = (this._lastFollow || new THREE.Vector3()).copy(p);
      }
      const t = this.controls.target;
      t.x = THREE.MathUtils.clamp(t.x, -75, 75);
      t.z = THREE.MathUtils.clamp(t.z, -45, 45);
      t.y = THREE.MathUtils.clamp(t.y, 0, 12);
      this.controls.update();
      return;
    }

    this._lastFollow = null;
    const k = this.keys;
    if (k.has('+') || k.has('=')) this.zoomGoal = Math.max(0.55, this.zoomGoal * Math.exp(-dt * 1.2));
    if (k.has('-') || k.has('_')) this.zoomGoal = Math.min(1.7, this.zoomGoal * Math.exp(dt * 1.2));

    if (this.follow) {
      // match camera: lead the player a little in the direction they run
      const f = this.follow;
      const m = MODES[this.mode];
      const lim = this.limitX + (this.mode === 'low' ? 9 : 6);
      this.goal.x = THREE.MathUtils.clamp(f.pos.x + f.vel.x * 0.3, -lim, lim);
      this.goal.z = f.restart || f.save ? f.pos.z : THREE.MathUtils.clamp(m.focusZ + (f.pos.z - m.focusZ) * m.followZ, m.zMin, m.zMax);
      this.velX = this.velZ = 0;
    } else {
      // keyboard pan
      const speed = 16 * this.zoom;
      let kx = 0;
      let kz = 0;
      if (k.has('arrowleft') || k.has('a')) kx -= 1;
      if (k.has('arrowright') || k.has('d')) kx += 1;
      if (k.has('arrowup') || k.has('w')) kz -= 1;
      if (k.has('arrowdown') || k.has('s')) kz += 1;
      if (kx || kz) {
        this.goal.x += kx * speed * dt;
        this.goal.z += kz * speed * dt;
        this._clampGoal();
      }
    }

    // inertia after a drag
    if (!this.follow && this.pointers.size === 0 && (Math.abs(this.velX) > 0.01 || Math.abs(this.velZ) > 0.01)) {
      this.goal.x += this.velX * dt;
      this.goal.z += this.velZ * dt;
      const decay = Math.exp(-dt * 5);
      this.velX *= decay;
      this.velZ *= decay;
      this._clampGoal();
    }

    // idle drift, like a match camera following play
    if (this.autoDrift && !this.follow && this.idle > 6) {
      const w = Math.min((this.idle - 6) / 4, 1) * dt * 0.35;
      const tx = Math.sin(this.time * 0.045) * 14 + Math.sin(this.time * 0.11 + 1.3) * 5;
      const tz = MODES[this.mode].focusZ + Math.sin(this.time * 0.07) * 2;
      this.goal.x += (tx - this.goal.x) * w;
      this.goal.z += (tz - this.goal.z) * w;
    }

    const m = MODES[this.mode];
    const s = 1 - Math.exp(-dt * 2.6);
    this.cur.pitch += (m.pitch - this.cur.pitch) * s;
    // The landing point moves faster than an outfielder as power builds.
    // Widen the view early enough to keep the bounce marker on screen.
    const aiming = this.follow?.aiming;
    // Keep the save camera on the field, in front of foreground trees.
    // Widen the vertical lens on phones for the same horizontal framing.
    const save = this.follow?.save;
    const view = save ? THREE.MathUtils.clamp(2 * Math.atan(this.follow.width / (22 * this.camera.aspect)) / DEG, m.fov, 95) : m.fov;
    const framing = 1 - Math.exp(-dt * (save ? 10 : 6));
    this.cur.fov += (view - this.cur.fov) * framing;
    let distance = m.dist;
    if ((this.mode === 'side' || aiming) && this.follow?.width) {
      const span = 2 * Math.tan(this.cur.fov * DEG * .5) * this.camera.aspect;
      distance = aiming
        ? THREE.MathUtils.clamp(this.follow.width / span + (save ? .8 : 4), save ? 11 : this.follow.restart ? 13 : Math.max(23, m.dist * .64), 116)
        : THREE.MathUtils.clamp(this.follow.width / span + 3, 23, 75);
      if (!dt) this.cur.dist = distance;
    }
    this.cur.dist += (distance - this.cur.dist) * (aiming ? 1 - Math.exp(-dt * 9) : s);
    this.zoom += (this.zoomGoal - this.zoom) * (1 - Math.exp(-dt * 6));
    this.focus.lerp(this.goal, 1 - Math.exp(-dt * (aiming ? 10 : 5)));

    if (this.transition) {
      this.transition.t += dt / 1.3;
      if (this.transition.t >= 1) this.transition = null;
    }
    this._applyPose(1);
  }
}
