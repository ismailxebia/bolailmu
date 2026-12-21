import * as THREE from 'three';

const clamp = THREE.MathUtils.clamp;
const smoothstep = THREE.MathUtils.smoothstep;

// Timings (real seconds) — mirrors Defense/SharkShot's bullet-time cast cadence.
export const SHIELD_ERUPT = 0.68;
export const SHIELD_CAST = 1.28;
export const SHIELD_CINEMA = 1.72;
export const SHIELD_ACTIVE = 5.0;
export const SHIELD_COLLAPSE = 0.78;
export const SHIELD_CD = 14.0;

// Curved hydro-barrier dimensions (shared with waterShieldEffect.js so swept
// ball collision matches the rendered 3D curved water dome-wall exactly).
export const SHIELD_SPAN = 4.55;
export const SHIELD_HEIGHT = 2.48;
export const SHIELD_OFFSET = 1.55;
export const SHIELD_CURVE = 0.88;
export const SHIELD_RISE = 0.34;
export const SHIELD_THICKNESS = 0.24;

// Coordinates the ally goalkeeper's cinematic Water Shield ("Perisai Air"):
//  - Dual trigger: manual tactical call (Z / HUD button) OR smart autonomous
//    reflex when an opponent fires a dangerous on-frame shot at the left goal.
//  - Slow-mo gather (0..0.68s) -> explosive hydro-wall eruption (0.68s) ->
//    5.0s active curved liquid barrier with swept CCD deflection & impact ripples
//    -> graceful collapse leaving wet puddles on the grass.
export class WaterShield {
  constructor(keeper, duel, field) {
    this.keeper = keeper;
    this.duel = duel;
    this.field = field;
    this.center = new THREE.Vector3();
    this.impactPos = new THREE.Vector3();
    this.onCast = null;
    this.onCancelCast = null;
    this.onErupt = null;
    this.onBlock = null;
    this.onCollapse = null;
    this.reset();
  }

  get outDir() {
    // Faces out onto the pitch (+1 for left-goal keeper, -1 for right-goal keeper).
    return -this.keeper.side;
  }

  reset() {
    if (this.casting && this.eruptAge < 0) this.onCancelCast?.();
    this.castTime = -1;
    this.cinemaTime = -1;
    this.eruptAge = -1;
    this.cd = 0;
    this.cinematic = false;
    this.autoTriggered = false;
    this.impactAge = 99;
    this.impactStrength = 0;
    this.blockCD = 0;
    this.blocks = 0;
    this.casts = 0;
    this._collapsedNotified = false;
    this.center.set(this.keeper.side * (this.field.halfLength - SHIELD_OFFSET), 0, 0);
    this.impactPos.copy(this.center).setY(1.0);
  }

  get casting() {
    return this.castTime >= 0;
  }

  get active() {
    return this.eruptAge >= 0 && this.eruptAge < SHIELD_ACTIVE + SHIELD_COLLAPSE;
  }

  get barrierUp() {
    return this.eruptAge >= 0.04 && this.eruptAge < SHIELD_ACTIVE + 0.20;
  }

  get visible() {
    return this.casting || this.active;
  }

  get cinemaActive() {
    return this.cinematic && this.cinemaTime >= 0 && this.cinemaTime < SHIELD_CINEMA;
  }

  get available() {
    const play = this.duel.playState;
    return this.cd <= 0
      && !this.casting
      && !this.active
      && play === 'live'
      && !this.keeper.holdingBall
      && this.keeper.state !== 'dive'
      && this.keeper.state !== 'knockback'
      && this.keeper.state !== 'recover'
      && this.keeper.state !== 'slump'
      && this.keeper.state !== 'retrieve_goal';
  }

  // Dramatic bullet-time during the keeper's crossed-arms gather so fast shots
  // freeze inches from the erupting water wall, then ease smoothly back to 1x.
  get rate() {
    if (!this.casting || !this.cinematic) return 1;
    return 1 - 0.84 * smoothstep(this.castTime, 0, 0.16) * (1 - smoothstep(this.castTime, SHIELD_ERUPT + 0.06, SHIELD_CAST));
  }

  // Exact curved wall X coordinate at a given world Z.
  surfaceX(z) {
    const half = SHIELD_SPAN * 0.5;
    const u = clamp((z - this.center.z) / half, -1, 1);
    return this.center.x + this.outDir * SHIELD_CURVE * Math.cos(u * Math.PI * 0.5);
  }

  // Outward unit normal (nx, nz) on the curved hydro-wall at world Z.
  surfaceNormal(z) {
    const half = SHIELD_SPAN * 0.5;
    const u = clamp((z - this.center.z) / half, -1, 1);
    const nx = this.outDir;
    const nz = (SHIELD_CURVE * Math.PI / SHIELD_SPAN) * Math.sin(u * Math.PI * 0.5);
    const l = Math.hypot(nx, nz) || 1;
    return { nx: nx / l, nz: nz / l };
  }

  get currentHeight() {
    if (!this.active) return 0;
    const rise = smoothstep(this.eruptAge, 0, SHIELD_RISE);
    const slump = 1 - smoothstep(this.eruptAge, SHIELD_ACTIVE, SHIELD_ACTIVE + SHIELD_COLLAPSE);
    return SHIELD_HEIGHT * rise * slump;
  }

  _anchorPosition() {
    const s = this.keeper.side;
    const maxZ = Math.max(0.35, this.field.goalHalfWidth - 1.35);
    const z = clamp(this.keeper.pos.z * 0.55, -maxZ, maxZ);
    const x = s * (this.field.halfLength - SHIELD_OFFSET);
    this.center.set(x, 0, z);
  }

  request(cinematic = true, auto = false) {
    if (!this.available) return false;
    this._anchorPosition();
    this.castTime = 0;
    this.cinemaTime = cinematic ? 0 : -1;
    this.eruptAge = -1;
    this.cd = SHIELD_CD;
    this.cinematic = !!cinematic;
    this.autoTriggered = !!auto;
    this.impactAge = 99;
    this.impactStrength = 0;
    this.blockCD = 0;
    this._collapsedNotified = false;
    this.casts++;
    this.keeper.state = 'water_shield';
    this.keeper.stateTime = 0;
    this.onCast?.();
    return true;
  }

  // Only ordinary shots can spend the keeper's cooldown automatically.
  maybeAutoTrigger(ball, cinematic = true, fireActive = false) {
    if (fireActive || !this.available || !ball || ball.vel.x * this.keeper.side < 8.5) return false;
    const pred = this.keeper._predictGoalCross(ball, false);
    if (!pred) return false;
    if (pred.t > 0.65 || pred.dx > 15.0) return false;
    const absDz = Math.abs(pred.z - this.keeper.pos.z);
    const dangerous = ball.speed >= 12.0 || absDz > 0.70 || pred.y > 1.15;
    if (!dangerous) return false;
    return this.request(cinematic, true);
  }

  tick(realDt) {
    this.cd = Math.max(0, this.cd - realDt);
    this.blockCD = Math.max(0, this.blockCD - realDt);
    this.impactAge += realDt;

    if (this.cinemaTime >= 0) {
      this.cinemaTime += realDt;
      if (this.cinemaTime >= SHIELD_CINEMA) {
        this.cinemaTime = -1;
        this.cinematic = false;
      }
    }

    if (this.eruptAge >= 0) {
      const prev = this.eruptAge;
      this.eruptAge += realDt;
      if (prev < SHIELD_ACTIVE && this.eruptAge >= SHIELD_ACTIVE && !this._collapsedNotified) {
        this._collapsedNotified = true;
        this.onCollapse?.(this.center);
      }
      if (this.eruptAge >= SHIELD_ACTIVE + SHIELD_COLLAPSE) {
        this.eruptAge = -1;
      }
    }

    // Abort only on goal/out-of-play during cast.
    if (this.casting && this.duel.playState !== 'live') {
      if (this.eruptAge < 0) this.onCancelCast?.();
      this.castTime = -1;
      this.cinemaTime = -1;
      this.cinematic = false;
      if (this.keeper.state === 'water_shield') this.keeper.state = 'guard';
    }
  }

  // Advances the keeper's real-time Water Shield cast animation and triggers the
  // wall eruption at SHIELD_ERUPT even on slow frames.
  castStep(realDt, ball) {
    if (!this.casting) return;
    const prev = this.castTime;
    this.castTime = Math.min(SHIELD_CAST, prev + realDt);
    const erupt = prev < SHIELD_ERUPT && this.castTime >= SHIELD_ERUPT;
    const t = erupt ? SHIELD_ERUPT : this.castTime;
    this.keeper.updateWaterShieldPose(realDt, t / SHIELD_CAST, ball);
    if (erupt) {
      this.eruptAge = this.castTime - SHIELD_ERUPT;
      this.onErupt?.(this.center);
    }
    if (this.castTime >= SHIELD_CAST) {
      this.castTime = -1;
      if (this.keeper.state === 'water_shield') this.keeper.state = 'guard';
    }
  }

  // Swept segment collision against the curved liquid barrier so even 38 m/s
  // shots deflect cleanly with live 3D impact ripples and zero tunneling.
  collideBall(ball, prevBallPos, adversary = null) {
    if (!this.barrierUp || !ball) return false;
    const halfSpan = SHIELD_SPAN * 0.5 + ball.R;
    const maxH = this.currentHeight + ball.R;
    const out = this.outDir;

    // Gentle hydro pushback if an opposing outfielder tries to dribble straight through.
    if (adversary) {
      const az = adversary.pos.z - this.center.z;
      if (Math.abs(az) < SHIELD_SPAN * 0.5 + adversary.radius) {
        const wallX = this.surfaceX(adversary.pos.z);
        const signed = (adversary.pos.x - wallX) * out;
        if (signed < adversary.radius + 0.12 && signed > -0.8) {
          adversary.pos.x = wallX + out * (adversary.radius + 0.14);
          if (adversary.vel.x * out < 0) adversary.vel.x = out * 1.4;
        }
      }
    }

    if (this.blockCD > 0) return false;
    const p0 = prevBallPos || ball.pos;
    const p1 = ball.pos;
    const minX = Math.min(p0.x, p1.x);
    const maxX = Math.max(p0.x, p1.x);
    const wallMinX = Math.min(this.center.x, this.center.x + out * SHIELD_CURVE) - SHIELD_THICKNESS - ball.R;
    const wallMaxX = Math.max(this.center.x, this.center.x + out * SHIELD_CURVE) + SHIELD_THICKNESS + ball.R;
    if (maxX < wallMinX || minX > wallMaxX) return false;

    const steps = Math.max(1, Math.ceil(p0.distanceTo(p1) / 0.16));
    let hit = null;
    for (let i = 0; i <= steps; i++) {
      const f = i / steps;
      const x = p0.x + (p1.x - p0.x) * f;
      const y = p0.y + (p1.y - p0.y) * f;
      const z = p0.z + (p1.z - p0.z) * f;
      if (y > maxH || Math.abs(z - this.center.z) > halfSpan) continue;
      const wallX = this.surfaceX(z);
      const signed = (x - wallX) * out;
      if (signed <= ball.R + SHIELD_THICKNESS * 0.5 && signed >= -(SHIELD_THICKNESS + 0.65)) {
        const incoming = ball.vel.x * out < 0.8 || (p1.x - p0.x) * out < -1e-4;
        if (incoming) {
          hit = { x: wallX + out * (ball.R + 0.08), y: Math.max(ball.R, y), z, wallX };
          break;
        }
      }
    }
    if (!hit || !ball.interceptAt(hit.x)) return false;

    const { nx, nz } = this.surfaceNormal(hit.z);
    const speed = Math.hypot(ball.vel.x, ball.vel.y, ball.vel.z);
    const vn = ball.vel.x * nx + ball.vel.z * nz;
    if (vn < 0) {
      const e = 0.62;
      ball.vel.x -= (1 + e) * vn * nx;
      ball.vel.z -= (1 + e) * vn * nz;
    }
    const minOut = clamp(speed * 0.52, 6.2, 14.0);
    if (ball.vel.x * out < minOut) {
      ball.vel.x = nx * minOut;
      ball.vel.z = nz * minOut + ball.vel.z * 0.35;
    }
    ball.vel.y = clamp(Math.max(ball.vel.y * 0.55, 2.0 + speed * 0.13), 1.9, 5.2);
    ball.pos.set(hit.x, hit.y, hit.z);
    ball.impact = ball.pos.clone();
    if (adversary && adversary.hasBall) {
      adversary.hasBall = false;
      adversary.touchPlan = null;
      adversary.touchCD = 0.45;
    }
    this.impactPos.set(hit.wallX, clamp(hit.y, 0.25, SHIELD_HEIGHT - 0.25), hit.z);
    this.impactAge = 0;
    this.impactStrength = clamp(speed / 15, 0.6, 1.45);
    this.blockCD = 0.22;
    this.blocks++;
    this.onBlock?.(this.impactPos, speed);
    return true;
  }

  stamps(out) {
    if (!this.visible) return out;
    const strength = this.active
      ? (1 - smoothstep(this.eruptAge, SHIELD_ACTIVE, SHIELD_ACTIVE + SHIELD_COLLAPSE))
      : smoothstep(this.castTime, 0, SHIELD_ERUPT) * 0.7;
    if (strength <= 0.02) return out;
    out.push({
      x: this.center.x + this.outDir * (SHIELD_CURVE * 0.55),
      z: this.center.z,
      radius: 2.55,
      strength: 0.92 * strength,
      outward: 1,
    });
    return out;
  }
}
