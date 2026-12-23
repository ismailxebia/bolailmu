import * as THREE from 'three';
import { STOMP_HIT } from '../game/defense.js';
import { CELEB_DURATION, CELEB_POSE_END } from '../game/celebration.js';
import { SHIELD_CINEMA, SHIELD_ERUPT } from '../game/waterShield.js';
import { CHARGE_LOAD } from '../game/fireCharge.js';
import { FIRE_COIL, FIRE_HIT, FIRE_LEAP, FIRE_OUTRO, FIRE_SETTLE, FIRE_STOP } from '../game/fireTornado.js';
import { curve } from '../core/curve.js';
import { CUT_IN_TIME } from '../game/sharkShot.js';
import { CAST, castHead } from '../game/serpentPath.js';

const { smoothstep, lerp, degToRad, clamp } = THREE.MathUtils;

// How far behind the ball the lens stands as it runs into the goal: 0 is
// level with it, PI / 2 straight behind. Clear of the fin at the back of the
// ball, in front of the cords, and never looking past the near upright.
function besideBall(goal, pos, vel, range, turn = 0) {
  const side = Math.sign(vel.x) || 1;
  const across = Math.asin(clamp(vel.z / (Math.hypot(vel.x, vel.z) || 1), -1, 1));
  // Where the cords will have carried it, from the first metre on: the lens
  // takes its place early and has no post to dodge once the ball is in.
  const slope = (goal.goalDepthBottom - (goal.netDepthTop ?? goal.goalDepthTop)) / goal.goalHeight;
  const deep = goal.goalDepthBottom - slope * pos.y + 0.55;
  const z = pos.z + vel.z / Math.max(0.2, Math.abs(vel.x)) * Math.max(0, goal.halfLength + deep - side * pos.x);
  const room = Math.max(0.05, goal.goalHalfWidth - 0.44 - z);
  const least = Math.max(Math.asin(clamp((deep - 0.2) / range, 0, 1)), Math.atan2(deep, room) + 0.24);
  return Math.min(1.5, Math.max(clamp(1.08 + across, 0.5, 1.42) - turn, least));
}

// A temporary dolly over the regular tracking camera. Its pose is restored
// after rendering, so steering always uses the player's original camera axes.
// The Fire Tornado cast on its real-time clock. Azimuth turns from the
// profile of the body towards its face, lead runs towards the goal.
const FIRE_LENS = {
  azimuth: curve([[0, 0.90], [0.62, 0.74], [FIRE_COIL, 0.48], [1.22, 0.02], [1.50, 0.12], [FIRE_SETTLE, 0.24]]),
  dist: curve([[0, 4.75], [0.46, 4.10], [0.70, 3.40], [FIRE_COIL, 3.50], [FIRE_LEAP, 3.95], [1.26, 4.65], [1.50, 4.75], [FIRE_SETTLE, 4.70]]),
  height: curve([[0, 0.82], [0.46, 0.84], [0.70, 1.02], [FIRE_COIL, 0.80], [FIRE_LEAP, 1.02], [1.24, 1.56], [1.42, 1.84], [FIRE_SETTLE, 1.68]]),
  lead: curve([[0, 0.22], [0.62, 0.10], [FIRE_COIL, 0.22], [1.30, 0.20], [FIRE_SETTLE, 0.50]]),
  pitch: curve([[0, 0.10], [0.62, 0.0], [FIRE_COIL, 0.03], [1.20, -0.11], [1.50, -0.10], [FIRE_SETTLE, -0.04]]),
  fov: curve([[0, 33], [0.62, 30], [FIRE_COIL, 31], [1.20, 38], [FIRE_SETTLE, 36]]),
  width: curve([[0, 1.10], [0.62, 0.92], [FIRE_COIL, 0.98], [1.26, 1.56], [FIRE_SETTLE, 1.56]]),
  roll: curve([[0, 0], [0.62, 0.012], [FIRE_COIL, 0.045], [1.22, -0.06], [1.52, -0.035], [FIRE_SETTLE, -0.02]]),
};

export class ShotCamera {
  constructor() {
    this.base = new THREE.Vector3();
    this.rotation = new THREE.Quaternion();
    this.focus = new THREE.Vector3();
    this.eye = new THREE.Vector3();
    this.up = new THREE.Vector3(0,1,0);
    this.target = new THREE.Vector3();
    this.netView = { entry: null, offset: new THREE.Vector3(), eye: new THREE.Vector3() };
    this.duel = { center: new THREE.Vector3(), weight: 0, exit: 0 };
  }

  apply(rig, shot) {
    const cam = rig.camera;
    if (rig.mode === 'free' || !rig.follow) shot.cinematic = false;
    if (!shot.cinematic) return false;
    this.base.copy(cam.position);
    this.fov = cam.fov;
    this.rotation.copy(cam.quaternion);
    const windup = shot.stage === 'windup';
    const exit = shot.stage === 'outro';
    const amount = windup ? smoothstep(shot.age, 0, 0.38) : exit ? 1 - smoothstep(shot.age, 0.32, 1.02) : 1;
    const chase = smoothstep(shot.travel, 0, 5.2);
    // Arc slowly across the held pose, then give the water room to expand.
    const push = smoothstep(shot.holdTime, 0, shot.holdDuration ?? CUT_IN_TIME) * (1 - smoothstep(shot.travel, 0, 3.6));
    const breakWave = exit ? smoothstep(shot.age, 0, 0.53) : 0;
    const dir = shot.dir;
    // Push into the gloves while the keeper resists. Pan out over the
    // knockback instead of snapping three metres to the net in two frames.
    const clash = shot.clash;
    const release = shot.releaseAge;
    const close = shot.kind !== 'anaconda' && clash && clash.releasedAt !== 0
      ? smoothstep(clash.age, 0, 0.23) * (1 - smoothstep(release, 0, 0.34)) : 0;
    // Truck alongside the shark. For shots into the depth of the pitch,
    // arc to a three-quarter profile so both fins and the ball stay visible.
    const side = dir.x < 0 ? -1 : 1;
    const goal = shot.ball.goal;
    const coil = shot.kind === 'anaconda';
    // Descend before the last bend. Use distance along the shot so a
    // diagonal approach gets just as much time as a straight drive.
    const remaining = coil ? shot.origin.distanceTo(shot.target) - shot.travel : 0;
    const nearNet = coil ? 1 - smoothstep(remaining, 3.8, 15.6)
      : smoothstep(Math.abs(shot.position.x), goal.halfLength - 6.2, goal.halfLength + 0.7);
    // Keep the support boot to one side of the ball for either kicking foot.
    const approach = shot.player.strikeSide === side ? 0.5 : -0.4;
    const profile = lerp(approach * (1 - push * 0.56), -0.1, smoothstep(shot.travel, 0, 3.1));
    const arc = lerp(profile, 0.08, smoothstep(shot.travel, 3.1, 6)) - 0.76 * nearNet * Math.abs(dir.x) * chase;
    // On the near wing the tracking arc can put the eye behind the
    // near post. Stay pitch-side through the collision and the rebound.
    const track = -Math.asin(dir.z) + arc;
    const pitchSide = smoothstep(Math.abs(shot.position.x), goal.halfLength - 6, goal.halfLength - 1.7);
    const fieldView = lerp(track, Math.min(track, -0.48), pitchSide * chase);
    const gloves = THREE.MathUtils.clamp(-Math.asin(dir.z) - 0.25, -1.16, -0.18);
    const turn = side * lerp(fieldView, gloves, close * (1 - smoothstep(release, 0, 0.21))) * amount;
    const pitch = lerp(degToRad(rig.cur.pitch), lerp(0.268 - (coil ? 0.059 : 0.15) * push, coil ? 0.255 : 0.19, chase) + 0.14 * breakWave - 0.073 * close, amount);
    // Leave room for the orbit on both sides, with a little extra headroom
    // for the strip of artwork on narrow screens.
    this.wide = cam.aspect >= 1.23;
    const space = amount * (1 - smoothstep(shot.travel, 0, 3.5)) * (1 - close);
    const poseHeight = this.wide ? Math.max(3.02 - 0.22 * push, 3.92 / cam.aspect)
      : Math.max(3.61 - 0.15 * push, (coil ? 3.94 : 2.78 - 0.23 * push) / cam.aspect);
    const cast = shot.castTime ?? shot.age;
    const inspect = coil && windup && cast >= CAST.inspect && cast < CAST.load;
    const crack = coil && windup ? 1 - smoothstep(cast, 2.01, 3.06) : 0;
    // Pull back only in open play to show the ground already crossed
    // by the tail. Come back to the gloves for the save.
    const reveal = coil ? smoothstep(shot.travel,4.5,10.8)*(1-nearNet)*(1-close) : 0;
    const normalHeight = lerp(poseHeight + (this.wide ? 1.49 : .72) * crack, Math.max(3.7, (coil ? 8.70 + 4.51*reveal : 6.2) / cam.aspect), chase) + 1.55 * breakWave;
    const height = lerp(normalHeight, Math.max(2.48, 3.12 / cam.aspect), close);
    // Widen the lens on portrait screens instead of pulling the camera
    // behind the trees around the pitch.
    const fov = Math.max(this.fov, THREE.MathUtils.radToDeg(2 * Math.atan(height / 20)));
    cam.fov = lerp(this.fov, fov, amount);
    // Off-axis projection keeps the sideways view of the swing intact.
    // Pan back into the ball's path once it has left the boot.
    cam.updateProjectionMatrix();
    if (this.wide) cam.projectionMatrix.elements[8] += side * (coil ? 0.152 - .12*crack : 0.205) * space;
    cam.projectionMatrix.elements[9] += (this.wide ? 0.012 : 0.255) * space;
    cam.projectionMatrixInverse.copy(cam.projectionMatrix).invert();
    const dist = height * 0.5 / Math.tan(degToRad(fov * 0.5));
    const normal = this.base.distanceTo(rig.shadowFocus);
    const distance = normal * Math.pow(dist / normal, amount);
    // Keep the trailing arm in frame through the strike before tracking the fin.
    const followThrough = (coil ? .78 : 1.4) * smoothstep(shot.travel, 0.65, 4.1) * (1 - smoothstep(shot.travel, 4.1, 8.25));
    this.target.copy(shot.position).addScaledVector(dir, -(lerp(0.44, 1.08, chase) + followThrough) * (1 - 0.85 * breakWave));
    if (coil && !windup) {
      // Keep the lens gliding down the shot axis as the snake weaves
      // across it. Following every bend would conceal the S from view.
      const cross = (shot.position.x-shot.origin.x)*dir.z - (shot.position.z-shot.origin.z)*dir.x;
      const follow = chase * (1-nearNet);
      this.target.x -= dir.z*cross*.78*follow;
      this.target.z += dir.x*cross*.78*follow;
      this.target.addScaledVector(dir,-1.72*follow-2.03*reveal);
    }
    if (coil) this.target.addScaledVector(dir, -(.20 + .24*crack) * space);
    this.target.y += lerp(0.72, 0.33, chase) + 0.23 * breakWave;
    if (close > 0) {
      this.target.lerp(clash.point, close).addScaledVector(dir, close * (-0.12 + 0.92 * smoothstep(release, 0, 0.21)));
      this.target.y += 0.49 * close;
    }
    this.focus.lerpVectors(rig.shadowFocus, this.target, amount);
    this.eye.set(Math.sin(turn) * Math.cos(pitch), Math.sin(pitch), Math.cos(turn) * Math.cos(pitch));
    if (crack > 0) {
      // Frame the whole orbit. Lead the viewer around the pitch with a
      // small pan, without spinning the camera along with the head.
      castHead(cast,this.target);
      this.target.applyAxisAngle(this.up,Math.atan2(dir.x,dir.z));
      this.target.add(shot.castOrigin);
      this.target.y=.23;
      this.focus.lerp(this.target,.23*crack*amount);
      this.eye.applyAxisAngle(this.up,.31*crack*amount);
    }
    if (coil && windup && cast < .17) {
      // Look through the hand sign towards the bowed face. The angle
      // follows the player's turn on a running start, even from a wing.
      const t=smoothstep(cast,-CAST.seal,.17);
      const yaw=shot.player.yaw;
      this.focus.copy(shot.player.pos);
      this.focus.y+=1.26+.05*t;
      this.focus.addScaledVector(this.target.set(Math.sin(yaw),0,Math.cos(yaw)),.14);
      const angle=yaw-.29+.32*t;
      this.eye.set(Math.sin(angle),.095-.11*t,Math.cos(angle)).normalize();
      const range=Math.max(2.51-1.22*t,(1.64-.42*t)/cam.aspect);
      cam.position.copy(this.focus).addScaledVector(this.eye,range);
      cam.fov=39;
      cam.updateProjectionMatrix();
    } else if (inspect) {
      // A deliberate cut to the rearing animal after the portrait. Use
      // its actual skull centre and view it from the side of the eye.
      const yaw = Math.atan2(dir.x, dir.z);
      const t = smoothstep(cast, CAST.inspect, CAST.load);
      castHead(cast, this.target);
      this.target.z += .28;
      this.target.y -= .085;
      this.target.x -= .09;
      this.target.applyAxisAngle(this.up, yaw);
      this.focus.copy(shot.castOrigin).setY(0).add(this.target);
      const angle = yaw - 1.29 + .54*t;
      const range = Math.max(2.41 - .61*t, (2.21 - .21*t) / cam.aspect);
      this.eye.set(Math.sin(angle), .29 - .18*t, Math.cos(angle)).normalize();
      cam.position.copy(this.focus).addScaledVector(this.eye, range);
      cam.fov = 38;
      cam.updateProjectionMatrix();
    } else {
      if (coil) {
        // Separate the rising boot from the head in the near foreground.
        // Return to the tracking axis once the ball clears the striker.
        const wind = smoothstep(cast, 2.19, 3.56) * space;
        this.eye.applyAxisAngle(this.up, .56 * wind);
        this.focus.y += .13 * wind;
        const overhead = smoothstep(shot.travel,1.2,5.9) * (1-nearNet) * (1-close);
        this.eye.setY(this.eye.y + .71*crack*amount + .74*overhead*amount).normalize();
      }
      cam.position.copy(this.focus).addScaledVector(this.eye, distance);
      if (coil) this.frameAnaconda(cam, shot, remaining, amount);
      else this.frameShark(cam, shot, amount);
    }
    cam.lookAt(this.focus);
    cam.updateMatrixWorld();
    return true;
  }

  // Keep the ball on the same side of the frame through pressure and
  // release. Interpolate range separately so an orbit never cuts a corner
  // through the boot, snake or near post.
  moveLens(cam, weight, yaw, pitch, distance, fov) {
    if (weight <= 0) return;
    const from = this.eye.subVectors(cam.position, this.focus).length();
    this.eye.normalize();
    this.focus.lerp(this.target, weight);
    this.target.set(Math.sin(yaw) * Math.cos(pitch), Math.sin(pitch), Math.cos(yaw) * Math.cos(pitch));
    this.eye.lerp(this.target, weight).normalize();
    cam.position.copy(this.focus).addScaledVector(this.eye, from * Math.pow(distance / from, weight));
    const shiftX = cam.projectionMatrix.elements[8], shiftY = cam.projectionMatrix.elements[9];
    cam.fov = lerp(cam.fov, fov, weight);
    cam.updateProjectionMatrix();
    cam.projectionMatrix.elements[8] = shiftX * (1 - weight);
    cam.projectionMatrix.elements[9] = shiftY * (1 - weight);
    cam.projectionMatrixInverse.copy(cam.projectionMatrix).invert();
  }

  frameAnaconda(cam, shot, remaining, amount) {
    const loading = shot.contactTime != null;
    if (!loading && shot.stage !== 'flight' && !shot.flightTime) return;
    const { dir, clash } = shot;
    const t = loading ? shot.compression : 1;
    const clearance = smoothstep(shot.flightTime, 0, .31);
    const intoBoot = smoothstep(t, 0, .53) * (1 - clearance) * amount;
    if (intoBoot > 0) {
      // Start above the instep, arc down to turf level and let the ball
      // lead the pullback. Keep the opposite foot behind the silhouette.
      const arc = smoothstep(t, .14, 1);
      const yaw = Math.atan2(-dir.z, dir.x) + .57 - .32 * arc;
      this.target.copy(shot.position).addScaledVector(dir, -.11 + .06 * arc);
      this.target.y += .11 - .058 * arc;
      this.moveLens(cam, intoBoot, yaw, .213 - .103 * arc,
        Math.max(1.99 - .48 * arc, (1.51 - .36 * arc) / cam.aspect), 33);
    }
    if (!clearance) return;

    // Get low before the last bend. Leave space in front of the nose so
    // the ball travels across the frame as the keeper comes into view.
    const parry = clash && !clash.through && clash.releasedAt != null;
    const approach = (1 - smoothstep(remaining, 3.8, 12.4)) * clearance * amount;
    if (approach > 0) {
      const age = clash?.age ?? 0;
      const press = smoothstep(age, 0, .38);
      const escape = smoothstep(shot.releaseAge, 0, parry ? .43 : .16);
      const recoil = .059 * Math.exp(-12 * age) * Math.sin(40 * age);
      // Arc behind the ball during the contest, looking through the gap
      // beside the keeper. Stay on the field side of the crossbar.
      const near = smoothstep(dir.z, 0, .30);
      const far = smoothstep(-dir.z, 0, .5);
      const angle = -.52 - .13 * near + .31 * far - (.56 - .18 * near - .28 * far) * press
        + (parry ? .28 : -(.40 + .1 * far) * (1 - near)) * escape;
      const pitch = .167 + (.15 + .1 * far) * press + (parry ? .03 : .15) * escape + recoil * .27;
      const height = 2.42 - .54 * press + (parry ? 1.62 : .51) * escape + recoil;
      const width = 3.46 - .99 * press + (parry ? 2.1 : .78) * escape;
      const fov = (this.wide ? 34 : clamp(26 / cam.aspect, 35, 53)) + 12 * press;
      const range = Math.max(height, width / cam.aspect) * .5 / Math.tan(degToRad(fov * .5));
      const lead = .74 * smoothstep(remaining, 1.6, 5.3);
      this.target.copy(shot.position).addScaledVector(dir, lead - .08 + .14 * press);
      // Let the ball outrun the camera, lifting over the falling shoulder.
      // Keep the gloves and the gap to the net in the same shot.
      if (clash?.through && clash.releasePoint) {
        const span = this.target.distanceTo(clash.releasePoint);
        this.target.lerp(clash.releasePoint, Math.min(.44, (this.wide ? .83 : .56) / Math.max(.01, span)));
      }
      if (parry) this.target.lerp(clash.point, 1 - smoothstep(shot.releaseAge, 0, .15))
        .lerp(shot.ball.pos, .54 * escape);
      this.target.y = .67 - .12 * press + .10 * escape + recoil;
      this.moveLens(cam, approach, angle, pitch, range, fov);
    }
    // The simulation reports the crossing one frame before the goal
    // director takes over. Carry that exact lens into the same entry.
    // A clean finish and a fingertip graze have no resistance interval.
    // Start clearing the post on approach even if neither glove connects.
    const line = 1 - smoothstep(remaining, .14, 2.93);
    const weight = Math.max(line, clash ? smoothstep(clash.age, .02, .39) : 0) * clearance;
    this.carryIntoNet(cam, shot, weight);
    if (weight > 0) {
      this.clearPost(cam, shot.ball, weight * amount * (parry ? 1 - smoothstep(shot.releaseAge, 0, .34) : 1));
    }
  }

  // One continuous move from the open grass to the cords. The lens drops to
  // the water just ahead of the ball, the fin bears down on it, overtakes and
  // runs on to the goal while the lens turns after it. It presses in on the
  // gloves, then runs beside the ball into the goal, low and level with it, so
  // the fin stays in profile behind it and the cords bulge away in profile
  // ahead. The angle only ever turns one way: left and right stay put.
  frameShark(cam, shot, amount) {
    if (shot.stage !== 'flight') return;
    const { dir, clash } = shot;
    const side = dir.x < 0 ? -1 : 1;
    const low = smoothstep(shot.travel, 0.25, 2.7);
    if (low > 0) {
      const passed = smoothstep(shot.travel / Math.max(1, shot.travel + shot.remaining - 2.6), 0.16, 1);
      const angle = -Math.asin(dir.z) + Math.atan2(lerp(2.3, -1.75, passed), 3.05);
      const fov = this.wide ? 42 : clamp(34 / cam.aspect, 44, 62);
      const blow = 0.05 * Math.exp(-6 * shot.travel) * Math.sin(17 * shot.travel);
      const range = Math.max(2.6, 4.3 / cam.aspect) * 0.5 / Math.tan(degToRad(fov * 0.5));
      this.target.copy(shot.position).addScaledVector(dir, lerp(-0.5, -0.1, passed));
      this.target.y = 0.66 + blow;
      this.moveLens(cam, low * amount, side * clamp(angle, -0.95, 0.95), lerp(-0.035, 0.03, passed), range, fov);
    }
    const near = Math.max(smoothstep(shot.swell, 0.02, 0.9), clash ? smoothstep(clash.age, 0, 0.2) : 0);
    if (near <= 0) return;
    const age = clash?.age ?? 0;
    const press = clash ? smoothstep(age, 0, 0.36) : 0;
    const parry = clash && !clash.through && clash.releasedAt != null;
    const escape = smoothstep(shot.releaseAge, 0, parry ? 0.45 : 0.34);
    const entering = parry ? 0 : clash ? escape : 1 - smoothstep(shot.remaining, 0, 2.4);
    // the blow travels through the camera, once at the gloves and once free
    const recoil = clash ? 0.05 * Math.exp(-11 * age) * Math.sin(42 * age)
      + (shot.releaseAge > 0 ? 0.05 * Math.exp(-9 * shot.releaseAge) * Math.sin(38 * shot.releaseAge) : 0) : 0;
    // Keep the same angle to the line of the shot from either wing, so the
    // fin stands behind the ball and never between it and the lens.
    const pitch = 0.17 + 0.05 * press + 0.1 * escape + recoil * 0.3;
    const fov = (this.wide ? 34 : clamp(26 / cam.aspect, 36, 54)) + 7 * press;
    const height = 3.25 - 0.24 * press + (parry ? 1.1 : 0.5) * escape + recoil;
    const width = 4.3 - 1.0 * press + (parry ? 1.4 : 0.5) * escape;
    const range = Math.max(height, width / cam.aspect) * 0.5 / Math.tan(degToRad(fov * 0.5));
    const past = -besideBall(shot.ball.goal, shot.position, shot.ball.goalEntry?.vel ?? shot.ball.vel, range * Math.cos(pitch));
    // Start the turn while the keeper still holds it, unless the fin is
    // about to come in between: on a tight angle it lies along the lens.
    const hold = clamp(-Math.asin(dir.z) - 0.46, -0.84, -0.06);
    const edge = Math.min(hold - 0.15 * press, 0.74 - Math.PI / 2 - Math.asin(dir.z));
    const angle = lerp(Math.max(hold - 0.3 * press, edge), past, entering);
    this.target.copy(shot.position).addScaledVector(dir, lerp(-0.15, 0.2, press));
    if (clash?.releasedAt != null) {
      // Hold the keeper in the frame while the ball draws the lens on.
      this.target.lerp(clash.point, parry ? 1 - 0.5 * escape : 0.36 * smoothstep(shot.releaseAge, 0, 0.12) * (1 - escape));
    }
    this.target.y = 0.74 + 0.05 * press * (1 - escape) + recoil;
    this.moveLens(cam, near * amount, side * angle, pitch, range, fov);
    this.carryIntoNet(cam, shot, 0);
    // Only a ball coming back out can still have the upright in front of it.
    if (parry) this.clearPost(cam, shot.ball, (1 - smoothstep(shot.remaining, 0.1, 2.6)) * escape * (1 - escape) * near * amount);
  }

  // The goal director takes over on the frame after the crossing. Hand it
  // the exact lens relative to the ball.
  carryIntoNet(cam, shot, postWeight) {
    if (!shot.ball.goalEntry?.carried) return;
    const view = this.netView;
    view.entry = shot.ball.goalEntry;
    view.offset.subVectors(this.focus, shot.ball.pos);
    view.eye.subVectors(cam.position, this.focus);
    view.fov = cam.fov;
    view.postWeight = postWeight;
  }

  // Fit the lens inside the near upright as the keeper gives way.
  // Compensate with FOV so the ball keeps its apparent size across maps.
  clearPost(cam, ball, weight) {
    const v = this.eye.subVectors(cam.position, this.focus);
    const room = ball.goal.goalHalfWidth - .11 - this.focus.z;
    if (v.z <= room || weight <= 0) return;
    const distance = v.length();
    // The near upright constrains the lateral rail only. Keep the height
    // and the pitch-side standoff as the ball runs towards the corner.
    v.z = lerp(v.z, room, weight);
    cam.position.copy(this.focus).add(v);
    cam.fov = Math.min(100, 2 * THREE.MathUtils.radToDeg(Math.atan(Math.tan(degToRad(cam.fov * .5)) * distance / v.length())));
    cam.updateProjectionMatrix();
  }

  // Keep screen left/right and the original input camera. A defender
  // closing from the depth axis needs a higher angle to reveal the ball.
  applyFireCharge(rig, opponent, player, ball, dt, allowed) {
    const shot = this.duel;
    if (!allowed || !rig.follow || rig.mode === 'free') {
      shot.weight = 0;
      return false;
    }
    const a = opponent.charge;
    const cam = rig.camera;
    if (a && !a.travel && !a.brake) {
      const p = player.pos, n = opponent.pos, b = ball.pos;
      const x0 = Math.min(p.x, n.x, b.x), x1 = Math.max(p.x, n.x, b.x);
      const z0 = Math.min(p.z, n.z, b.z), z1 = Math.max(p.z, n.z, b.z);
      const push = smoothstep(a.t, 0.3, CHARGE_LOAD);
      shot.center.set((x0 + x1) / 2, 0.89, (z0 + z1) / 2);
      const depthLane = Math.abs(a.dir.z);
      const close = 1 - smoothstep(z1 - z0, 0.85, 2.6);
      shot.pitch = 0.41 - 0.10 * push + (0.58 + 0.39 * close) * depthLane;
      // Include headroom, space behind the boots and the side controls.
      shot.width = (x1 - x0 + 1.35) * 1.34;
      shot.height = 3.95 - 0.4 * push + (z1 - z0) * Math.sin(shot.pitch);
      shot.depth = (z1 - z0) * 0.5 * Math.cos(shot.pitch);
      shot.weight = smoothstep(a.t, 0, 0.64);
      shot.exit = 0;
    } else if (shot.weight > 0) {
      // Hold the two-shot through contact instead of whipping the lens
      // after the 23 m/s dash. A cancelled cast gives control back sooner.
      if (!shot.exit) shot.launched = !!a?.travel;
      shot.exit += dt;
    }
    if (!shot.weight) return false;
    const fade = shot.launched ? smoothstep(shot.exit, 0.17, 0.82) : smoothstep(shot.exit, 0, 0.36);
    if (fade >= 1) {
      shot.weight = 0;
      return false;
    }
    const weight = shot.weight * (1 - fade);
    this.base.copy(cam.position);
    this.rotation.copy(cam.quaternion);
    this.fov = cam.fov;
    const offset = this.eye.subVectors(this.base, rig.shadowFocus);
    const far = Math.max(0.1, offset.length());
    const pitch = lerp(Math.asin(clamp(offset.y / far, -1, 1)), shot.pitch, weight);
    const azimuth = Math.atan2(offset.x, offset.z);
    const height = Math.max(shot.height, shot.width / cam.aspect);
    const near = 0.5 * height / Math.tan(degToRad(21)) + shot.depth;
    this.focus.lerpVectors(rig.shadowFocus, shot.center, weight);
    this.eye.set(Math.sin(azimuth) * Math.cos(pitch), Math.sin(pitch), Math.cos(azimuth) * Math.cos(pitch));
    cam.position.copy(this.focus).addScaledVector(this.eye, far * Math.pow(near / far, weight));
    cam.fov = lerp(this.fov, 42, weight);
    cam.updateProjectionMatrix();
    cam.lookAt(this.focus);
    cam.updateMatrixWorld();
    return true;
  }

  applyStomp(rig, defense) {
    if (!defense.cinematic || !defense.casting || !rig.follow || rig.mode === 'free') return false;
    const cam = rig.camera;
    this.base.copy(cam.position);
    this.rotation.copy(cam.quaternion);
    this.fov = cam.fov;
    const t = defense.castTime;
    const pullback = defense.quake ? .64 : .18;
    const weight = smoothstep(t, 0, 0.42) * (1 - smoothstep(t, STOMP_HIT + pullback, defense.castEnd));
    const hit = defense.quake
      ? smoothstep(t, STOMP_HIT - .09, STOMP_HIT + .42)
      : smoothstep(t, STOMP_HIT - .08, STOMP_HIT + .27);
    // Approach from the right boot side and crane up as the wave spreads.
    const yaw = defense.player.yaw;
    // Interpolate in orbit space. A turn toward -X would otherwise
    // travel directly through the player when switching touchlines.
    const start = this.eye.subVectors(this.base, rig.shadowFocus);
    const far = Math.max(0.1, start.length());
    const azimuth = Math.atan2(start.x, start.z);
    const turn = yaw - 1.66 - azimuth;
    const angle = azimuth + weight * (Math.atan2(Math.sin(turn), Math.cos(turn)) + 0.52 * smoothstep(t, 0, STOMP_HIT));
    const pitch = lerp(Math.asin(start.y / far), 0.19 + hit * (defense.quake ? .45 : .48), weight);
    const height = Math.max(2.88, 2.22 / cam.aspect) + hit * (defense.quake ? Math.max(2.82, 3.32 / cam.aspect) : 2.3);
    const closeFov = Math.max(42, THREE.MathUtils.radToDeg(2 * Math.atan(height / 16)));
    const distance = 0.5 * height / Math.tan(degToRad(closeFov * 0.5));
    this.target.copy(defense.pos).lerp(defense.center, 0.26 + hit * 0.6);
    this.target.y = 0.93 - 0.38 * hit;
    if (defense.quake && defense.quakeAge >= 0) {
      const victim = defense.duel.opponent.pos;
      const toward = Math.min(.36, 1.12 / Math.max(.01, victim.distanceTo(defense.center))) * hit;
      this.target.x += (victim.x - this.target.x) * toward;
      this.target.z += (victim.z - this.target.z) * toward;
      const age = defense.quakeAge;
      const tremor = .061 * Math.exp(-age * 8);
      this.target.y += tremor * Math.sin(age * 64);
      this.target.x += tremor * .55 * Math.sin(age * 43);
    }
    this.eye.set(Math.sin(angle) * Math.cos(pitch), Math.sin(pitch), Math.cos(angle) * Math.cos(pitch));
    this.focus.lerpVectors(rig.shadowFocus, this.target, weight);
    cam.position.copy(this.focus).addScaledVector(this.eye, far * Math.pow(distance / far, weight));
    cam.fov = lerp(this.fov, closeFov, weight);
    cam.updateProjectionMatrix();
    cam.lookAt(this.focus);
    cam.updateMatrixWorld();
    return true;
  }

  applyGoalCelebration(rig, celebration) {
    if (!celebration?.active || !celebration.cinematic || rig.mode === 'free' || !rig.follow) return false;
    const cam = rig.camera;
    this.base.copy(cam.position);
    this.rotation.copy(cam.quaternion);
    this.fov = cam.fov;
    this.wide = cam.aspect >= 1.23;

    const t = celebration.age;
    const p = celebration.player;
    const goal = celebration.field;
    // Cut between the net, the scorer and kickoff. Interpolating through
    // the park to the gameplay camera can pass through the tree canopy.
    const side = celebration.side;
    const inHero = t >= celebration.heroStart;
    let fx, fy, fz, ex, ey, ez, targetFov, shiftY;
    const view = this.netView;
    const carry = !inHero && view.entry && view.entry === celebration.impact?.ball.goalEntry;

    if (!inHero && celebration.impact) {
      const { ball, cameraSide, arrival } = celebration.impact;
      // Stay on the shooting side through the elastic stretch, then
      // sweep around the bulge as the spinning ball comes to rest.
      const u = Math.max(0, t - arrival);
      const sweep = smoothstep(u, .02, .69);
      const push = smoothstep(u, 0, .47);
      const pull = smoothstep(u, .94, celebration.heroStart - arrival);
      const corner = carry ? 1 - smoothstep(goal.goalHalfWidth - celebration.impact.center.z, .18, 1.62) : 0;
      // The wave breaks in the net behind the ball. Stand back from it until
      // it has climbed the cords, then move up to the ball as it wrings its
      // water out, and drop with it into the pool.
      const wave = carry && view.entry.carried === 'shark';
      const settle = wave ? smoothstep(u, .46, 1.6) : 0;
      const radius = wave ? (this.wide ? 3.55 : 4.9) - (this.wide ? 1.2 : 1.6) * settle : 1.48 - .51 * push + .69 * pull;
      const azimuth = wave ? Math.PI / 2 + besideBall(goal, celebration.impact.center,
        view.entry.vel, radius, .16 * settle)
        : carry ? 1.89 + 1.25 * corner + .58 * smoothstep(u, .51, 1.49)
          : 1.42 - .98 * smoothstep(t, .12, celebration.heroStart);
      fx = ball.pos.x;
      fy = ball.pos.y;
      fz = ball.pos.z;
      ex = fx + side * radius * Math.cos(azimuth);
      ez = fz + (carry ? 1 : cameraSide) * radius * Math.sin(azimuth);
      ey = wave ? fy + .62 - .1 * settle
        : fy + .32 - .16 * push + .38 * pull + .34 * (1 - smoothstep(fy, .13, .55));
      targetFov = this.wide ? (wave ? 38 : 33) : clamp(26 / cam.aspect, 38, 58);
      shiftY = this.wide ? .19 : .12;
      if (carry) {
        const follow = smoothstep(t, 0, arrival + .57);
        const offset = view.offset;
        const start = this.eye.copy(view.eye);
        // Leave headroom for the splash while it stands, and take the blow.
        const lift = wave ? .66 * (1 - settle) + .055 * Math.exp(-7 * u) * Math.sin(44 * u) : 0;
        const end = this.target.set(ex - fx, ey - fy - lift, ez - fz);
        const range = start.length() * Math.pow(end.length() / start.length(), sweep);
        start.normalize().lerp(end.normalize(), sweep).normalize();
        fx += (1 - follow) * offset.x;
        fy += (1 - follow) * offset.y + lift * sweep;
        fz += (1 - follow) * offset.z;
        ex = fx + start.x * range;
        ey = fy + start.y * range;
        ez = fz + start.z * range;
        targetFov = lerp(view.fov, targetFov, sweep) + (wave ? 7 * Math.exp(-5 * u) * (1 - Math.exp(-30 * u)) : 0);
        shiftY *= sweep;
      }
    } else if (!inHero) {
      const portrait = cam.aspect < 0.90;
      fx = side * (goal.halfLength - (portrait ? 0.18 : 0.82));
      fy = 0.85;
      fz = THREE.MathUtils.clamp(celebration.goalPos.z * 0.55, -2.2, 2.2);
      ex = fx - side * 6.8;
      ey = 2.05;
      ez = fz + (this.wide ? 7.6 : 9.4);
      targetFov = portrait ? THREE.MathUtils.clamp(23 / cam.aspect, 36, 57) : 36;
      shiftY = 0;
    } else {
      const slideU = celebration.slideProgress;
      const isKnee = celebration.template.slide;
      // Let the runner gain on the camera. Wait for the knees to drop
      // before closing in, and keep a raised fist clear of the top bar.
      const approach = smoothstep(t, celebration.heroStart, celebration.heroStart + 1.65);
      const orbit = (isKnee ? 0.40 : 0.28) * smoothstep(slideU, 0, 0.95);
      const sweep = celebration.ultimate ? .56 * (1 - smoothstep(t, celebration.heroStart, 3.27)) : 0;
      // Finish head-on in portrait so the near teammate stays in the shot.
      const group = p.mates?.length ? smoothstep(t, 2.62, 3.92) : 0;
      const portrait = group * (1 - smoothstep(cam.aspect, .58, 1.16));
      const angle = celebration.camYaw + side * ((isKnee ? -0.55 : 0.06) + orbit + 0.08 * (1 - approach) - sweep)
        * (1 - portrait);
      const close = smoothstep(slideU, 0.05, isKnee ? 0.45 : 0.61);
      const pullback = 0.58 * smoothstep(t, CELEB_POSE_END, CELEB_DURATION);
      const distance = lerp(6.25 - 0.50 * approach, isKnee ? 3.92 : 5.17, close);
      const framing = celebration.ultimate ? distance - .77 - .25 * close + pullback : distance;
      // Leave room above the scorer for teammates' raised arms as they arrive.
      const heroDist = (this.wide ? framing : Math.max(framing, (2.08 + 1.45 * portrait) / cam.aspect))
        + pullback + .52 * group;
      const heroHeight = lerp(1.40, isKnee ? 0.84 : 1.23, close) - sweep * 1.16;
      const hFocusY = lerp(0.92, isKnee ? 0.64 : 0.94, close);
      targetFov = this.wide ? 35 : Math.min(50, Math.max(40, 32 / Math.max(cam.aspect, 0.45)));

      fx = p.pos.x;
      fy = hFocusY + .14 * group;
      fz = p.pos.z;
      ex = fx + Math.sin(angle) * heroDist;
      ey = Math.max(0.65, heroHeight + .12 * group);
      ez = fz + Math.cos(angle) * heroDist;
      if (celebration.bounds) {
        ex = THREE.MathUtils.clamp(ex, Math.max(celebration.bounds.x0 + 1.5, -goal.halfLength + 0.6),
          Math.min(celebration.bounds.x1 - 1.5, goal.halfLength - 0.6));
        ez = THREE.MathUtils.clamp(ez, celebration.bounds.z0 + 1.8, celebration.bounds.z1 - 1.8);
      }
      shiftY = this.wide ? 0.16 : 0.13;
    }

    this.focus.set(fx, fy, fz);
    cam.position.set(ex, ey, ez);
    cam.fov = targetFov;
    cam.updateProjectionMatrix();
    if (carry) {
      const weight = lerp(this.netView.postWeight, 1, smoothstep(t, 0, .25));
      // The wave shot already stands where the upright cannot get in between.
      const hold = view.entry.carried === 'shark' ? 0 : 1 - smoothstep(t, .36, .83);
      this.clearPost(cam, celebration.impact.ball, weight * hold);
    }
    cam.projectionMatrix.elements[9] -= shiftY;
    cam.projectionMatrixInverse.copy(cam.projectionMatrix).invert();
    cam.lookAt(this.focus);
    cam.updateMatrixWorld();
    return true;
  }

  applyWaterShield(rig, shield) {
    if (!shield?.cinemaActive || rig.mode === 'free' || !rig.follow) return false;
    const cam = rig.camera;
    this.base.copy(cam.position);
    this.rotation.copy(cam.quaternion);
    this.fov = cam.fov;
    this.wide = cam.aspect >= 1.23;

    const t = shield.cinemaTime;
    const weight = smoothstep(t, 0, 0.28) * (1 - smoothstep(t, 1.22, SHIELD_CINEMA));
    const erupt = smoothstep(t, SHIELD_ERUPT - 0.08, SHIELD_ERUPT + 0.34);
    const out = shield.outDir; // +1 for left goal (camera sits pitch-side in +X)

    // Focus shifts from keeper's crossed gloves onto the towering curved hydro-wall.
    const k = shield.keeper.pos;
    const cx = lerp(k.x + out * 0.25, shield.center.x + out * 0.55, erupt);
    const cy = lerp(1.06, 1.26, erupt);
    const cz = lerp(k.z, shield.center.z, erupt);

    // Dramatic low 3/4 hero lens pitch-side of the left goal, pulling wider as wall surges up.
    const sideSign = k.z > 0.6 ? -1 : 1;
    const distScale = this.wide ? 1 : 1.18;
    const sweep = smoothstep(t, 0, SHIELD_ERUPT) * 0.55;
    const ex = cx + out * lerp(3.85, 5.85, erupt) * distScale;
    const ey = Math.max(0.85, lerp(1.18 - 0.14 * sweep, 1.92, erupt));
    const ez = cz + sideSign * lerp(2.55 + 0.45 * sweep, 4.15, erupt) * distScale;
    const targetFov = this.wide ? lerp(32, 36, erupt) : Math.min(52, Math.max(42, 34 / Math.max(cam.aspect, 0.45)));

    this.target.set(cx, cy, cz);
    this.focus.lerpVectors(rig.shadowFocus, this.target, weight);
    cam.position.lerpVectors(this.base, this.eye.set(ex, ey, ez), weight);
    cam.fov = lerp(this.fov, targetFov, weight);
    cam.updateProjectionMatrix();
    cam.lookAt(this.focus);
    cam.updateMatrixWorld();
    return true;
  }

  // The user's own cast shares the frame with the portrait.
  leaveCutInSpace(cam, fire, age) {
    if (fire.side < 0) return;
    const space = smoothstep(age, 0, 0.19) * (1 - smoothstep(age, 1.06, 1.52));
    if (this.wide) cam.projectionMatrix.elements[8] += 0.28 * space;
    else cam.projectionMatrix.elements[9] += 0.23 * space;
    cam.projectionMatrixInverse.copy(cam.projectionMatrix).invert();
  }

  // Every lens of the cast in turn, so the set can be cleared before it starts.
  fireLenses(cam, fire, visit) {
    const lens = this.scout ??= new THREE.PerspectiveCamera();
    const focus = this.focus.clone();
    const x = Math.sin(fire.targetYaw), z = Math.cos(fire.targetYaw);
    lens.aspect = cam.aspect;
    for (let age = 0; age < FIRE_HIT + 0.1; age += 0.13) {
      this.frameFireCast(lens, fire, age, Math.atan2(-fire.side * z, fire.side * x), x, z);
      lens.updateProjectionMatrix();
      lens.lookAt(this.focus);
      this.leaveCutInSpace(lens, fire, age);
      lens.updateMatrixWorld();
      visit(lens);
    }
    this.focus.copy(focus);
  }

  applyFireTornado(rig, fire) {
    if (!fire?.active || !fire.cinematic || rig.mode === 'free' || !rig.follow) return false;
    const cam = rig.camera;
    this.base.copy(cam.position);
    this.rotation.copy(cam.quaternion);
    this.fov = cam.fov;
    this.wide = cam.aspect >= 1.23;

    const windup = fire.stage === 'windup';
    const exit = fire.stage === 'outro';
    // Cut across the touchline instead of flying the camera over the
    // striker and momentarily inverting the screen at the zenith.
    if (exit && fire.age >= FIRE_OUTRO - 0.14) return false;
    const side = fire.side;
    const after = windup ? 0 : Math.max(0, fire.flightTime - FIRE_STOP);
    const chase = exit ? 1 : smoothstep(after, 0, 0.42);
    // The ball departs from the right of the body. Its final aim correction
    // must not move the camera on the frame the boot reaches the ball.
    const forwardX = Math.sin(fire.targetYaw), forwardZ = Math.cos(fire.targetYaw);
    const profile = Math.atan2(-side * forwardZ, side * forwardX);
    let roll = 0;
    if (chase < 1) {
      this.frameFireCast(cam, fire, windup ? fire.age : FIRE_HIT, profile, forwardX, forwardZ);
      roll = FIRE_LENS.roll(windup ? fire.age : FIRE_HIT) * (1 - chase);
    }
    if (chase > 0) {
      const { position: eye } = cam;
      const from = this.eye.copy(eye), focus = this.focus.clone(), lens = cam.fov;
      this.frameFireFlight(cam, fire, profile, forwardX, forwardZ, exit);
      cam.position.lerpVectors(from, cam.position, chase);
      this.focus.lerpVectors(focus, this.focus, chase);
      cam.fov = lerp(lens, cam.fov, chase);
    }
    cam.position.y = Math.max(0.85, cam.position.y);
    cam.updateProjectionMatrix();
    cam.lookAt(this.focus);
    if (roll) cam.rotateZ(roll);
    // Two blows travel through the lens: the push off the grass and the
    // strike. The second is the harder one and dies away over the stop.
    const leap = windup ? Math.max(0, fire.age - FIRE_LEAP) : 1;
    const kick = windup ? 0 : fire.flightTime;
    const jolt = windup ? (leap > 0 ? 0.011 * Math.exp(-13 * leap) : 0) : exit ? 0 : 0.021 * Math.exp(-10 * kick);
    if (jolt > 1e-4) {
      const beat = windup ? leap : kick;
      cam.rotateX(jolt * Math.sin(beat * 88));
      cam.rotateY(0.7 * jolt * Math.sin(beat * 71));
    }
    if (windup) this.leaveCutInSpace(cam, fire, fire.age);
    cam.updateMatrixWorld();
    return true;
  }

  // The cast is one move of the lens. It starts in front of him at chest
  // height while he breathes, sinks with the crouch, is left behind by the
  // leap and looks up at the turn, then creeps in on the ball.
  frameFireCast(cam, fire, age, profile, forwardX, forwardZ) {
    const t = Math.min(age, FIRE_SETTLE);
    const lead = FIRE_LENS.lead(t);
    this.focus.set(fire.launchPos.x + forwardX * lead, FIRE_LENS.height(t), fire.launchPos.z + forwardZ * lead);
    const fov = this.wide ? FIRE_LENS.fov(t) : clamp(37 / cam.aspect, 39, 52);
    const fit = FIRE_LENS.width(t) / (Math.tan(degToRad(fov / 2)) * cam.aspect);
    const dist = Math.max(FIRE_LENS.dist(t), fit);
    // Orbit around the player at tight near-post angles. Clamping just
    // the eye's X coordinate would crop the foot and head on the wing.
    const pitch = FIRE_LENS.pitch(t);
    const maxAngle = Math.asin(clamp((fire.field.halfLength - fire.side * this.focus.x - 1.25) / (dist * Math.cos(pitch)), -1, 1));
    // See the striking boot from the same side of the body for both teams.
    const turn = (fire.side < 0 ? Math.PI : 0) + Math.min(profile + FIRE_LENS.azimuth(t), maxAngle);
    cam.position.set(Math.sin(turn) * Math.cos(pitch), Math.sin(pitch), Math.cos(turn) * Math.cos(pitch))
      .multiplyScalar(dist).add(this.focus);
    cam.position.y = Math.max(0.85, cam.position.y);
    cam.fov = fov;
    if (age > FIRE_SETTLE) {
      // Move along the sightline of the ball. It stays on its spot in the
      // frame until the boot arrives while everything else grows around it.
      const creep = 1 - 0.17 * smoothstep(age, FIRE_SETTLE, FIRE_HIT + 0.08);
      this.target.copy(fire.volleyMark);
      cam.position.sub(this.target).multiplyScalar(creep).add(this.target);
      this.focus.sub(this.target).multiplyScalar(creep).add(this.target);
    }
  }

  // Follow the ball into the box with both gloves in the same shot.
  frameFireFlight(cam, fire, profile, forwardX, forwardZ, exit) {
    const side = fire.side;
    const keeper = (side > 0 ? fire.duel.keeper : fire.duel.allyKeeper).pos;
    const ball = exit ? fire.burstPos : fire.position;
    const gap = Math.hypot(ball.x - keeper.x, ball.z - keeper.z);
    const approach = 1 - smoothstep(gap, 9.5, 14);
    const close = approach * (1 - smoothstep(gap, 1.3, 5));
    // Keep the ball and both gloves in one shot. Pan into the goal as
    // the gap closes instead of cutting to a second camera for the wall.
    const frame = approach * lerp(0.48, 0.30, close);
    this.target.copy(ball);
    this.target.x = lerp(this.target.x, keeper.x, frame);
    this.target.z = lerp(this.target.z, keeper.z, frame);
    this.target.y = lerp(this.target.y, 1.04, frame) - approach * (1 - close) * 0.22;
    this.focus.copy(this.target);
    // Approach in profile so the live flame trail stays clear of the
    // keeper's face and both gloves are visible through the contest.
    const azimuth = lerp(profile + 0.24, -0.53 + .16 * close, approach);
    const pitch = 0.25 - 0.10 * close;
    const fov = this.wide ? 36 : clamp(37 / cam.aspect, 39, 52);
    // An angled drive brings one end of the shot closer to the lens.
    // Leave room for the keeper's outstretched glove on the near post.
    const width = lerp(1.56, 1.24 + Math.min(5.70, gap * 0.50) + 0.36 * Math.abs(forwardZ), approach);
    const fit = width / (Math.tan(degToRad(fov / 2)) * cam.aspect);
    const pullBack = exit ? smoothstep(fire.age, 0.31, FIRE_OUTRO) : 0;
    const dist = Math.max(6.95 - 2.31 * close, fit) + pullBack * 1.55;
    const maxAngle = Math.asin(clamp((fire.field.halfLength - side * this.target.x - 1.25) / (dist * Math.cos(pitch)), -1, 1));
    const turn = (side < 0 ? Math.PI : 0) + Math.min(azimuth, maxAngle);
    cam.position.set(Math.sin(turn) * Math.cos(pitch), Math.sin(pitch), Math.cos(turn) * Math.cos(pitch))
      .multiplyScalar(dist).add(this.target);
    cam.fov = fov;
  }

  restore(camera) {
    camera.fov = this.fov;
    camera.updateProjectionMatrix();
    camera.position.copy(this.base);
    camera.quaternion.copy(this.rotation);
    camera.updateMatrixWorld();
  }
}
