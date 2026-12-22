/**
 * Shot geometry shared by the computer and AI opponents.
 *
 * The core idea is the "ghost ball": to send an object ball towards a pocket,
 * the cue ball must arrive at the point one ball-diameter behind the object
 * ball on the line from the pocket through the object ball. From the ghost
 * ball we get the aim angle, the cut angle (how thin the hit is) and the
 * speed needed for the object ball to reach the pocket.
 */
import { legalTargets, type GameState, type Seat } from '../eightball';
import {
  MAX_CUE_SPEED,
  powerForSpeed,
  rollDistance,
  speedForDistance,
} from '../physics';
import {
  BALL_DIAMETER,
  BALL_RADIUS,
  POCKETS,
  TABLE_HEIGHT,
  TABLE_WIDTH,
  type Pocket,
} from '../table';
import type { Ball, BallId } from '../types';

export interface CandidateShot {
  kind: 'direct' | 'bank' | 'safety' | 'break';
  targetId: BallId | null;
  pocketId: number | null;
  angle: number;
  power: number;
  /** Cut angle in radians (0 = straight in). */
  cut: number;
  /** Heuristic 0..1 chance of pocketing the ball with a perfect stroke. */
  quality: number;
  cueX: number;
  cueY: number;
}

/** Is the straight path of a ball centre from a to b clear of every other ball? */
export function pathClear(
  balls: Ball[],
  ax: number,
  ay: number,
  bx: number,
  by: number,
  ignore: BallId[],
  clearance = BALL_DIAMETER - 0.5,
): boolean {
  const dx = bx - ax;
  const dy = by - ay;
  const len2 = dx * dx + dy * dy;
  if (len2 === 0) return true;
  for (const b of balls) {
    if (b.pocketed || ignore.includes(b.id)) continue;
    let t = ((b.x - ax) * dx + (b.y - ay) * dy) / len2;
    if (t < 0) t = 0;
    else if (t > 1) t = 1;
    const px = ax + t * dx - b.x;
    const py = ay + t * dy - b.y;
    if (px * px + py * py < clearance * clearance) return false;
  }
  return true;
}

/** Cue speed needed so that, after travelling `cueTravel`, a cut of `cut` sends the object ball `objectTravel`. */
export function requiredCueSpeed(
  cueTravel: number,
  objectTravel: number,
  cut: number,
  margin = 350,
): number {
  const objectSpeed = speedForDistance(objectTravel + margin);
  const transfer = Math.max(0.12, Math.cos(cut)) * 0.975;
  const atContact = objectSpeed / transfer;
  return speedForDistance(rollDistance(atContact) + cueTravel);
}

function pocketEntryOk(pocket: Pocket, fromX: number, fromY: number): boolean {
  // Side pockets reject balls arriving at a shallow angle along the rail.
  if (pocket.id !== 1 && pocket.id !== 4) return true;
  const dx = pocket.aimX - fromX;
  const dy = pocket.aimY - fromY;
  const len = Math.hypot(dx, dy);
  const normalComponent = Math.abs(dy) / len;
  return normalComponent > 0.55;
}

/** All direct (no cushion) pocketing shots for the given cue position. */
export function directShots(
  state: GameState,
  seat: Seat,
  cueX: number,
  cueY: number,
): CandidateShot[] {
  const shots: CandidateShot[] = [];
  const balls = state.balls;
  for (const id of legalTargets(state, seat)) {
    const target = balls.find((b) => b.id === id)!;
    for (const pocket of POCKETS) {
      const ox = pocket.aimX - target.x;
      const oy = pocket.aimY - target.y;
      const objDist = Math.hypot(ox, oy);
      if (objDist < 1) continue;
      if (!pocketEntryOk(pocket, target.x, target.y)) continue;
      const ux = ox / objDist;
      const uy = oy / objDist;
      const gx = target.x - ux * BALL_DIAMETER;
      const gy = target.y - uy * BALL_DIAMETER;
      if (
        gx < BALL_RADIUS ||
        gx > TABLE_WIDTH - BALL_RADIUS ||
        gy < BALL_RADIUS ||
        gy > TABLE_HEIGHT - BALL_RADIUS
      ) {
        // Ghost ball would be inside a cushion: only reachable on very thin cuts; skip.
        continue;
      }
      const cx = gx - cueX;
      const cy = gy - cueY;
      const cueDist = Math.hypot(cx, cy);
      if (cueDist < 1) continue;
      const cosCut = (cx * ux + cy * uy) / cueDist;
      if (cosCut < 0.2) continue; // cuts beyond ~78° are not makeable
      const cut = Math.acos(Math.min(1, cosCut));
      if (
        !pathClear(balls, target.x, target.y, pocket.aimX, pocket.aimY, [0, id])
      )
        continue;
      if (!pathClear(balls, cueX, cueY, gx, gy, [0, id])) continue;
      const speed = requiredCueSpeed(cueDist, objDist, cut);
      if (speed > MAX_CUE_SPEED) continue;
      shots.push({
        kind: 'direct',
        targetId: id,
        pocketId: pocket.id,
        angle: Math.atan2(cy, cx),
        power: powerForSpeed(speed),
        cut,
        quality: directQuality(cut, cueDist, objDist, pocket),
        cueX,
        cueY,
      });
    }
  }
  return shots.sort((a, b) => b.quality - a.quality);
}

/**
 * Heuristic make-probability for a perfect stroke: thin cuts and long
 * distances magnify small aiming errors; side pockets are less forgiving.
 */
export function directQuality(
  cut: number,
  cueDist: number,
  objDist: number,
  pocket: Pocket,
): number {
  const cutTerm = Math.pow(Math.cos(cut), 1.6);
  const distTerm =
    1 /
    (1 +
      (cueDist / 2200) ** 2 +
      (objDist / 1600) ** 2 +
      (cueDist * objDist) / 4.5e6);
  const pocketTerm = pocket.id === 1 || pocket.id === 4 ? 0.85 : 1;
  return Math.max(0, Math.min(1, cutTerm * distTerm * pocketTerm));
}

/** One-cushion bank shots, found by mirroring the pocket across each rail. */
export function bankShots(
  state: GameState,
  seat: Seat,
  cueX: number,
  cueY: number,
): CandidateShot[] {
  const shots: CandidateShot[] = [];
  const balls = state.balls;
  const r = BALL_RADIUS;
  const rails = [
    { axis: 'y' as const, at: r },
    { axis: 'y' as const, at: TABLE_HEIGHT - r },
    { axis: 'x' as const, at: r },
    { axis: 'x' as const, at: TABLE_WIDTH - r },
  ];
  for (const id of legalTargets(state, seat)) {
    const target = balls.find((b) => b.id === id)!;
    for (const pocket of POCKETS) {
      for (const rail of rails) {
        const mx = rail.axis === 'x' ? 2 * rail.at - pocket.aimX : pocket.aimX;
        const my = rail.axis === 'y' ? 2 * rail.at - pocket.aimY : pocket.aimY;
        const dx = mx - target.x;
        const dy = my - target.y;
        // Where does the line from the target to the mirrored pocket cross the rail?
        const t =
          rail.axis === 'x'
            ? (rail.at - target.x) / dx
            : (rail.at - target.y) / dy;
        if (!Number.isFinite(t) || t <= 0.05 || t >= 0.95) continue;
        const hx = target.x + dx * t;
        const hy = target.y + dy * t;
        // The bank point must be on solid cushion, not in a pocket opening.
        if (POCKETS.some((p) => Math.hypot(p.aimX - hx, p.aimY - hy) < 180))
          continue;
        const objDist = Math.hypot(dx, dy);
        const ux = dx / objDist;
        const uy = dy / objDist;
        const gx = target.x - ux * BALL_DIAMETER;
        const gy = target.y - uy * BALL_DIAMETER;
        const cx = gx - cueX;
        const cy = gy - cueY;
        const cueDist = Math.hypot(cx, cy);
        const cosCut = (cx * ux + cy * uy) / cueDist;
        if (cosCut < 0.45) continue;
        const cut = Math.acos(Math.min(1, cosCut));
        if (!pathClear(balls, target.x, target.y, hx, hy, [0, id])) continue;
        if (!pathClear(balls, hx, hy, pocket.aimX, pocket.aimY, [0, id]))
          continue;
        if (!pathClear(balls, cueX, cueY, gx, gy, [0, id])) continue;
        // Cushions take energy: ask for extra distance.
        const speed = requiredCueSpeed(cueDist, objDist * 1.45, cut, 450);
        if (speed > MAX_CUE_SPEED) continue;
        shots.push({
          kind: 'bank',
          targetId: id,
          pocketId: pocket.id,
          angle: Math.atan2(cy, cx),
          power: powerForSpeed(speed),
          cut,
          quality:
            directQuality(cut, cueDist, objDist, POCKETS[pocket.id]) * 0.45,
          cueX,
          cueY,
        });
      }
    }
  }
  return shots.sort((a, b) => b.quality - a.quality);
}

/**
 * Candidate cue-ball placements when the bot has ball in hand: just behind
 * the ghost ball of the easiest shots, plus a few general positions.
 */
export function placementCandidates(
  state: GameState,
  seat: Seat,
  isValid: (x: number, y: number) => boolean,
) {
  const spots: { x: number; y: number }[] = [];
  const balls = state.balls;
  for (const id of legalTargets(state, seat)) {
    const target = balls.find((b) => b.id === id)!;
    for (const pocket of POCKETS) {
      const ox = pocket.aimX - target.x;
      const oy = pocket.aimY - target.y;
      const d = Math.hypot(ox, oy);
      if (d < 1) continue;
      const ux = ox / d;
      const uy = oy / d;
      for (const back of [180, 320, 520]) {
        for (const off of [0, 0.25, -0.25]) {
          // Rotate the line slightly so the cue ball is not always dead straight
          const ca = Math.cos(off);
          const sa = Math.sin(off);
          const rx = ux * ca - uy * sa;
          const ry = ux * sa + uy * ca;
          const x = target.x - rx * (BALL_DIAMETER + back);
          const y = target.y - ry * (BALL_DIAMETER + back);
          if (isValid(x, y)) spots.push({ x, y });
        }
      }
    }
  }
  for (let gx = 1; gx < 8; gx += 2) {
    for (let gy = 1; gy < 4; gy++) {
      const x = (TABLE_WIDTH * gx) / 8;
      const y = (TABLE_HEIGHT * gy) / 4;
      if (isValid(x, y)) spots.push({ x, y });
    }
  }
  return spots;
}
