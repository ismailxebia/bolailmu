import test from 'node:test';
import assert from 'node:assert/strict';
import { Object3D, Vector3 } from 'three';
import { Ball } from '../src/game/ball.js';
import { DuelSystem } from '../src/game/duel.js';
import { goalColliders } from '../src/game/colliders.js';
import { parkMap } from '../src/maps/park.js';
import { kampungMap } from '../src/maps/kampung.js';

for (const map of [parkMap, kampungMap]) {
  const f = map.field;
  const { halfLength: line, goalHeight: bar, goalHalfWidth: post } = f;
  function setup() {
    const mesh = new Object3D();
    const ball = new Ball(mesh, goalColliders([], f, f.barR), map.bounds, f);
    const duel = new DuelSystem({}, { player: {} }, ball);
    return { ball, duel };
  }

  test(map.id + ': only a full front crossing can score, including a fast corner shot', () => {
    const { ball: b, duel } = setup();
    for (const s of [-1, 1]) {
      b.reset();
      b.pos.set(s * (line - 0.05), b.R, 0);
      b.vel.x = s * 1.5;
      b.update(0.1);
      assert.ok(s * b.pos.x > line);
      assert.equal(duel.playState, 'live');
      b.vel.x *= -1;
      b.update(0.15);
      assert.equal(b.goalSide, 0, 'a partial crossing can roll back into play');
      b.vel.x = s * 1.5;
      for (let i = 0; i < 60 && !b.goalSide; i++) b.update(1 / 60);
      assert.equal(b.goalSide, s);
      assert.ok(s * b.pos.x - b.R >= line + f.lineHalf);
      for (const fps of [20, 60, 120]) {
        b.reset();
        b.pos.set(s * (line - 0.38), bar - 0.29, -post + 0.33);
        b.vel.set(37 * s, 0, -0.4);
        for (let i = 0; i < fps; i++) b.update(1 / fps);
        assert.equal(duel.playState, s < 0 ? 'goal_left' : 'goal_right');
        b.reset();
        assert.equal(duel.playState, 'live');
      }
    }
  });

  test(map.id + ': roof, rear, side net, woodwork and reverse entries never award a goal', () => {
    const { ball: b, duel } = setup();
    for (const s of [-1, 1]) for (const fps of [20, 60, 120]) {
      for (const [name, x, y, z, vx, vy, vz] of [
        ['lob over bar', -0.38, bar + 0.43, 0, 4.2, -1.2, 0],
        ['roof drop', f.goalDepthTop * 0.75, bar + 0.5, 0, 0, -2, 0],
        ['back rebound', f.goalDepthBottom + 0.9, b.R, 0, -12, 0, 0],
        ['side net', 0.55, b.R, post + 1.5, 0, 0, -11],
        ['reverse', 0.47, b.R, 0, -6, 0, 0],
        ['wide', -1.3, b.R, post + 0.5, 12, 0, 0],
        ['crossbar', -1, bar, 0, 20, 0, 0],
        ['post', -1, b.R, post, 20, 0, 0],
      ]) {
        b.reset();
        b.pos.set(s * (line + x), y, z);
        b.vel.set(s * vx, vy, vz);
        let touched = false;
        for (let i = 0; i < fps * 2; i++) {
          b.update(1 / fps);
          touched ||= !!b.impact;
          assert.equal(b.goalSide, 0, name + ' at ' + fps + ' fps');
          assert.ok(!duel.playState.startsWith('goal'));
          if (name === 'roof drop' && s * b.pos.x <= line + f.goalDepthTop) {
            assert.ok(b.pos.y >= bar + b.R - 1e-6, 'do not snap below the roof');
          }
        }
        if (!['wide', 'reverse'].includes(name)) assert.ok(touched, name);
      }
    }
  });

  test(map.id + ': account for a dribble touch and order swept saves against the line', () => {
    const { ball: b } = setup();
    for (const s of [-1, 1]) {
      b.reset();
      const prev = new Vector3(s * (line - 0.05), b.R, 0);
      b.pos.set(s * (line + 0.24), b.R, 0);
      b.update(1 / 60, true, prev);
      assert.equal(b.goalSide, s);
      assert.equal(b.interceptAt(s * (line + 0.23)), false);
      assert.equal(b.interceptAt(s * (line - 0.2)), true);
      assert.equal(b.goalSide, 0);
      b.pos.copy(prev);
      b.vel.x = 16 * s;
      b.update(0.05);
      b.update(0.05);
      assert.equal(b.interceptAt(s * (line - 0.2)), false, 'cannot erase a goal a frame later');
      assert.equal(b.goalSide, s);
    }
  });
}
