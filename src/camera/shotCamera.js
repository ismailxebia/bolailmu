import * as THREE from 'three';
import { CAST_END, STOMP_HIT } from '../game/defense.js';
import { CUT_IN_TIME } from '../game/sharkShot.js';

const { smoothstep, lerp, degToRad } = THREE.MathUtils;

// A temporary dolly over the regular tracking camera. Its pose is restored
// after rendering, so steering always uses the player's original camera axes.
export class ShotCamera {
  constructor() {
    this.base = new THREE.Vector3();
    this.rotation = new THREE.Quaternion();
    this.focus = new THREE.Vector3();
    this.eye = new THREE.Vector3();
    this.target = new THREE.Vector3();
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
    const push = smoothstep(shot.holdTime, 0, CUT_IN_TIME) * (1 - smoothstep(shot.travel, 0, 3.6));
    const breakWave = exit ? smoothstep(shot.age, 0, 0.53) : 0;
    const dir = shot.dir;
    // Push into the gloves while the keeper resists. Pan out over the
    // knockback instead of snapping three metres to the net in two frames.
    const clash = shot.clash;
    const release = shot.releaseAge;
    const close = clash && clash.releasedAt !== 0
      ? smoothstep(clash.age, 0, 0.23) * (1 - smoothstep(release, 0, 0.34)) : 0;
    // Truck alongside the shark. For shots into the depth of the pitch,
    // arc to a three-quarter profile so both fins and the ball stay visible.
    const side = dir.x < 0 ? -1 : 1;
    const goal = shot.ball.goal;
    const nearNet = smoothstep(Math.abs(shot.position.x), goal.halfLength - 6.2, goal.halfLength + 0.7);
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
    const pitch = lerp(degToRad(rig.cur.pitch), lerp(0.268 - 0.059 * push, 0.255, chase) + 0.14 * breakWave - 0.073 * close, amount);
    // Leave room for the orbit on both sides, with a little extra headroom
    // for the strip of artwork on narrow screens.
    this.wide = cam.aspect >= 1.23;
    const space = amount * (1 - smoothstep(shot.travel, 0, 3.5)) * (1 - close);
    const poseHeight = this.wide ? Math.max(3.02 - 0.22 * push, 3.92 / cam.aspect)
      : Math.max(3.61 - 0.15 * push, (2.78 - 0.23 * push) / cam.aspect);
    const normalHeight = lerp(poseHeight, Math.max(3.7, 6.2 / cam.aspect), chase) + 1.55 * breakWave;
    const height = lerp(normalHeight, Math.max(2.48, 3.12 / cam.aspect), close);
    // Widen the lens on portrait screens instead of pulling the camera
    // behind the trees around the pitch.
    const fov = Math.max(this.fov, THREE.MathUtils.radToDeg(2 * Math.atan(height / 20)));
    cam.fov = lerp(this.fov, fov, amount);
    // Off-axis projection keeps the sideways view of the swing intact.
    // Pan back into the ball's path once it has left the boot.
    cam.updateProjectionMatrix();
    if (this.wide) cam.projectionMatrix.elements[8] += side * 0.205 * space;
    cam.projectionMatrix.elements[9] += (this.wide ? 0.012 : 0.255) * space;
    cam.projectionMatrixInverse.copy(cam.projectionMatrix).invert();
    const dist = height * 0.5 / Math.tan(degToRad(fov * 0.5));
    const normal = this.base.distanceTo(rig.shadowFocus);
    const distance = normal * Math.pow(dist / normal, amount);
    // Keep the trailing arm in frame through the strike before tracking the fin.
    const followThrough = 1.4 * smoothstep(shot.travel, 0.65, 4.1) * (1 - smoothstep(shot.travel, 4.1, 8.25));
    this.target.copy(shot.position).addScaledVector(dir, -(lerp(0.44, 1.08, chase) + followThrough) * (1 - 0.85 * breakWave));
    this.target.y += lerp(0.72, 0.33, chase) + 0.23 * breakWave;
    if (close > 0) {
      this.target.lerp(clash.point, close).addScaledVector(dir, close * (-0.12 + 0.92 * smoothstep(release, 0, 0.21)));
      this.target.y += 0.49 * close;
    }
    this.focus.lerpVectors(rig.shadowFocus, this.target, amount);
    this.eye.set(Math.sin(turn) * Math.cos(pitch), Math.sin(pitch), Math.cos(turn) * Math.cos(pitch));
    cam.position.copy(this.focus).addScaledVector(this.eye, distance);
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
    const weight = smoothstep(t, 0, 0.42) * (1 - smoothstep(t, STOMP_HIT + 0.18, CAST_END));
    const hit = smoothstep(t, STOMP_HIT - 0.08, STOMP_HIT + 0.27);
    // Approach from the right boot side and crane up as the wave spreads.
    const yaw = defense.player.yaw;
    // Interpolate in orbit space. A turn toward -X would otherwise
    // travel directly through the player when switching touchlines.
    const start = this.eye.subVectors(this.base, rig.shadowFocus);
    const far = Math.max(0.1, start.length());
    const azimuth = Math.atan2(start.x, start.z);
    const turn = yaw - 1.66 - azimuth;
    const angle = azimuth + weight * (Math.atan2(Math.sin(turn), Math.cos(turn)) + 0.52 * smoothstep(t, 0, STOMP_HIT));
    const pitch = lerp(Math.asin(start.y / far), 0.19 + hit * 0.48, weight);
    const height = Math.max(2.88, 2.22 / cam.aspect) + hit * 2.3;
    const closeFov = Math.max(42, THREE.MathUtils.radToDeg(2 * Math.atan(height / 16)));
    const distance = 0.5 * height / Math.tan(degToRad(closeFov * 0.5));
    this.target.copy(defense.pos).lerp(defense.center, 0.26 + hit * 0.6);
    this.target.y = 0.93 - 0.38 * hit;
    this.eye.set(Math.sin(angle) * Math.cos(pitch), Math.sin(pitch), Math.cos(angle) * Math.cos(pitch));
    this.focus.lerpVectors(rig.shadowFocus, this.target, weight);
    cam.position.copy(this.focus).addScaledVector(this.eye, far * Math.pow(distance / far, weight));
    cam.fov = lerp(this.fov, closeFov, weight);
    cam.updateProjectionMatrix();
    cam.lookAt(this.focus);
    cam.updateMatrixWorld();
    return true;
  }

  restore(camera) {
    camera.fov = this.fov;
    camera.updateProjectionMatrix();
    camera.position.copy(this.base);
    camera.quaternion.copy(this.rotation);
    camera.updateMatrixWorld();
  }
}
