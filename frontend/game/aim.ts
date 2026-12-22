import {
  BALL_RADIUS,
  TABLE_HEIGHT,
  TABLE_WIDTH,
  type Ball,
} from '@tamatsuki/engine';
import type { AimGuide } from './render';

/**
 * Where does the aiming line first hit something? A ray from the cue ball is
 * tested against every ball (as a circle of radius 2R around its centre) and
 * the cushion lines. Used only for the on-screen guide; the server decides
 * what really happens.
 */
export function computeAim(
  balls: Ball[],
  cx: number,
  cy: number,
  angle: number,
  power: number,
  legalIds: number[],
  showGuide: boolean,
): AimGuide {
  const dx = Math.cos(angle);
  const dy = Math.sin(angle);
  let bestT = Infinity;
  let target: Ball | null = null;
  const twoR = BALL_RADIUS * 2;
  for (const b of balls) {
    if (b.pocketed || b.id === 0) continue;
    const fx = cx - b.x;
    const fy = cy - b.y;
    const bq = fx * dx + fy * dy;
    const c = fx * fx + fy * fy - twoR * twoR;
    const disc = bq * bq - c;
    if (disc < 0) continue;
    const t = -bq - Math.sqrt(disc);
    if (t > 0 && t < bestT) {
      bestT = t;
      target = b;
    }
  }
  // Distance to the cushion rectangle (ball centre limits)
  const lim = (p: number, d: number, lo: number, hi: number) =>
    d > 0 ? (hi - p) / d : d < 0 ? (lo - p) / d : Infinity;
  const tWall = Math.min(
    lim(cx, dx, BALL_RADIUS, TABLE_WIDTH - BALL_RADIUS),
    lim(cy, dy, BALL_RADIUS, TABLE_HEIGHT - BALL_RADIUS),
  );

  if (target && bestT < tWall) {
    const gx = cx + dx * bestT;
    const gy = cy + dy * bestT;
    const objAngle = Math.atan2(target.y - gy, target.x - gx);
    const nx = Math.cos(objAngle);
    const ny = Math.sin(objAngle);
    const dot = dx * nx + dy * ny;
    let tx = dx - dot * nx;
    let ty = dy - dot * ny;
    const tl = Math.hypot(tx, ty) || 1;
    tx /= tl;
    ty /= tl;
    return {
      angle,
      power,
      showGuide,
      hit: {
        ghostX: gx,
        ghostY: gy,
        targetId: target.id,
        objAngle,
        cueAngle: Math.atan2(ty, tx),
      },
      endX: gx,
      endY: gy,
      legal: legalIds.includes(target.id),
    };
  }
  return {
    angle,
    power,
    showGuide,
    hit: null,
    endX: cx + dx * tWall,
    endY: cy + dy * tWall,
    legal: true,
  };
}
