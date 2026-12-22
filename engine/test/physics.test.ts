import { describe, expect, it } from 'vitest';
import {
  BALL_DIAMETER,
  BALL_RADIUS,
  createGame,
  createRng,
  POCKETS,
  rollDistance,
  simulateShot,
  speedForDistance,
  TABLE_HEIGHT,
  TABLE_WIDTH,
  type Ball,
} from '../src';

const ball = (id: number, x: number, y: number): Ball => ({
  id,
  x,
  y,
  pocketed: false,
});
const noSpin = { side: 0, top: 0 };

function assertNoOverlap(balls: Ball[]) {
  const on = balls.filter((b) => !b.pocketed);
  for (let i = 0; i < on.length; i++) {
    for (let j = i + 1; j < on.length; j++) {
      expect(
        Math.hypot(on[i].x - on[j].x, on[i].y - on[j].y),
      ).toBeGreaterThanOrEqual(BALL_DIAMETER - 0.01);
    }
    expect(on[i].x).toBeGreaterThanOrEqual(BALL_RADIUS - 0.01);
    expect(on[i].x).toBeLessThanOrEqual(TABLE_WIDTH - BALL_RADIUS + 0.01);
    expect(on[i].y).toBeGreaterThanOrEqual(BALL_RADIUS - 0.01);
    expect(on[i].y).toBeLessThanOrEqual(TABLE_HEIGHT - BALL_RADIUS + 0.01);
  }
}

describe('physics', () => {
  it('a lone ball rolls in a straight line and comes to rest', () => {
    const r = simulateShot([ball(0, 600, 635)], {
      angle: 0,
      power: 0.3,
      spin: noSpin,
    });
    const cue = r.balls[0];
    expect(cue.pocketed).toBe(false);
    expect(cue.y).toBeCloseTo(635, 6);
    expect(cue.x).toBeGreaterThan(700);
    expect(r.duration).toBeLessThan(15);
  });

  it('closed-form roll distance matches the simulation', () => {
    const speed = speedForDistance(1000);
    expect(rollDistance(speed)).toBeCloseTo(1000, 0);
  });

  it('a head-on hit transfers almost all speed to the object ball (stun shot)', () => {
    const r = simulateShot([ball(0, 600, 635), ball(1, 900, 635)], {
      angle: 0,
      power: 0.35,
      spin: noSpin,
    });
    const [cue, one] = r.balls;
    expect(r.events.firstContact).toBe(1);
    expect(cue.x).toBeLessThan(900 - BALL_DIAMETER + 40); // cue ball stops near the contact point
    expect(one.x).toBeGreaterThan(1100);
  });

  it('follow and draw change where the cue ball ends up', () => {
    // Measure the cue ball's furthest / nearest x before the object ball can come back off the far rail.
    const setup = [ball(0, 600, 635), ball(1, 1000, 635)];
    const cueXs = (top: number) =>
      simulateShot(
        setup,
        { angle: 0, power: 0.4, spin: { side: 0, top } },
        { recordFps: 20 },
      )
        .trajectory!.frames.slice(0, 15)
        .map((f) => f[0] / 10);
    const stun = Math.max(...cueXs(0));
    const follow = Math.max(...cueXs(0.8));
    const draw = Math.min(...cueXs(-0.8).slice(3));
    expect(follow).toBeGreaterThan(stun + 100);
    expect(draw).toBeLessThan(stun - 100);
  });

  it('a straight shot at a corner pocket goes in', () => {
    const r = simulateShot([ball(0, 700, 700), ball(1, 400, 400)], {
      angle: Math.atan2(-1, -1),
      power: 0.4,
      spin: noSpin,
    });
    expect(r.events.pocketed.map((p) => p.ballId)).toContain(1);
    expect(r.events.pocketed.find((p) => p.ballId === 1)!.pocketId).toBe(
      POCKETS[0].id,
    );
  });

  it('balls bounce off cushions and stay on the table', () => {
    const r = simulateShot([ball(0, 900, 300)], {
      angle: Math.PI / 2,
      power: 0.5,
      spin: noSpin,
    });
    expect(r.balls[0].y).toBeLessThan(1240);
    expect(r.balls[0].pocketed).toBe(false);
    assertNoOverlap(r.balls);
  });

  it('is deterministic: identical inputs give identical outputs', () => {
    const balls = createGame(7).balls;
    const shot = {
      angle: 0.01,
      power: 1,
      spin: { side: 0.2, top: -0.1 },
      cueBall: { x: 600, y: 640 },
    };
    const a = simulateShot(balls, shot, { recordFps: 30 });
    const b = simulateShot(balls, shot, { recordFps: 30 });
    expect(a.balls).toEqual(b.balls);
    expect(a.events).toEqual(b.events);
    expect(a.trajectory).toEqual(b.trajectory);
  });

  it('never leaves overlapping or escaped balls, even after many random hard shots', () => {
    const rng = createRng(99);
    let balls = createGame(3).balls;
    for (let i = 0; i < 60; i++) {
      const shot = {
        angle: rng.next() * Math.PI * 2,
        power: 0.3 + rng.next() * 0.7,
        spin: { side: rng.next() - 0.5, top: rng.next() - 0.5 },
      };
      const cue = balls.find((b) => b.id === 0)!;
      const r = simulateShot(
        balls,
        cue.pocketed ? { ...shot, cueBall: { x: 400, y: 635 } } : shot,
      );
      assertNoOverlap(r.balls);
      for (const b of r.balls) {
        expect(Number.isFinite(b.x) && Number.isFinite(b.y)).toBe(true);
      }
      balls = r.balls;
      if (balls.filter((b) => !b.pocketed && b.id !== 0).length === 0)
        balls = createGame(i).balls;
    }
  });

  it('handles simultaneous collisions on the break without sticking', () => {
    const balls = createGame(11).balls;
    const r = simulateShot(
      balls,
      { angle: 0, power: 1, spin: noSpin, cueBall: { x: 600, y: 635 } },
      { recordFps: 60 },
    );
    expect(r.events.collisions).toBeGreaterThan(10);
    expect(r.duration).toBeLessThan(30);
    assertNoOverlap(r.balls);
    const frames = r.trajectory!.frames;
    expect(frames.length).toBeGreaterThan(10);
    expect(frames[0]).toHaveLength(32);
  });
});
