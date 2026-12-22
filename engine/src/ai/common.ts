import { legalTargets, type GameState, type Seat } from '../eightball';
import { simulateShot } from '../physics';
import { FOOT_SPOT, HEAD_STRING_X, TABLE_HEIGHT } from '../table';
import type { ShotInput } from '../types';
import { pathClear, type CandidateShot } from './geometry';

/** A firm break straight at the head ball of the rack. */
export function breakShot(power: number, offset = 0): ShotInput {
  const cueBall = { x: HEAD_STRING_X - 40, y: TABLE_HEIGHT / 2 + offset };
  return {
    angle: Math.atan2(FOOT_SPOT.y - cueBall.y, FOOT_SPOT.x - cueBall.x),
    power,
    spin: { side: 0, top: -0.1 },
    cueBall,
  };
}

/**
 * When there is no pocketing shot: find shots that at least hit a legal ball
 * first. Straight-at-the-ball shots when the path is clear, otherwise a sweep
 * of angles checked with the physics engine (kicks off cushions).
 */
export function contactShots(
  state: GameState,
  seat: Seat,
  cueX: number,
  cueY: number,
  sweep = 72,
): CandidateShot[] {
  const out: CandidateShot[] = [];
  const legal = new Set(legalTargets(state, seat));
  for (const id of legal) {
    const b = state.balls.find((x) => x.id === id)!;
    if (pathClear(state.balls, cueX, cueY, b.x, b.y, [0, id])) {
      for (const power of [0.3, 0.45]) {
        out.push({
          kind: 'safety',
          targetId: id,
          pocketId: null,
          angle: Math.atan2(b.y - cueY, b.x - cueX),
          power,
          cut: 0,
          quality: 0,
          cueX,
          cueY,
        });
      }
    }
  }
  if (out.length > 0) return out;
  const balls = state.balls.map((b) =>
    b.id === 0 ? { ...b, x: cueX, y: cueY, pocketed: false } : b,
  );
  for (let i = 0; i < sweep; i++) {
    const angle = (i / sweep) * Math.PI * 2;
    const shot: ShotInput = { angle, power: 0.55, spin: { side: 0, top: 0 } };
    const sim = simulateShot(balls, shot, { maxTime: 6 });
    const fc = sim.events.firstContact;
    if (fc !== null && legal.has(fc) && !sim.events.cueBallPocketed) {
      out.push({
        kind: 'safety',
        targetId: fc,
        pocketId: null,
        angle,
        power: 0.55,
        cut: 0,
        quality: 0,
        cueX,
        cueY,
      });
    }
  }
  return out;
}

/** Thin and full hits on each legal ball at gentle speeds: raw material for safety play. */
export function safetyCandidates(
  state: GameState,
  seat: Seat,
  cueX: number,
  cueY: number,
): CandidateShot[] {
  const out: CandidateShot[] = [];
  for (const id of legalTargets(state, seat)) {
    const b = state.balls.find((x) => x.id === id)!;
    const base = Math.atan2(b.y - cueY, b.x - cueX);
    const dist = Math.hypot(b.x - cueX, b.y - cueY);
    if (!pathClear(state.balls, cueX, cueY, b.x, b.y, [0, id], 40)) continue;
    const thin = Math.asin(Math.min(0.95, 50 / Math.max(dist, 60)));
    for (const off of [-thin, -thin / 2, 0, thin / 2, thin]) {
      for (const power of [0.22, 0.34]) {
        out.push({
          kind: 'safety',
          targetId: id,
          pocketId: null,
          angle: base + off,
          power,
          cut: 0,
          quality: 0,
          cueX,
          cueY,
        });
      }
    }
  }
  return out;
}

export function toShotInput(
  c: CandidateShot,
  spin = { side: 0, top: 0 },
  cueBall?: { x: number; y: number },
): ShotInput {
  return {
    angle: c.angle,
    power: c.power,
    spin,
    ...(cueBall ? { cueBall } : {}),
  };
}
