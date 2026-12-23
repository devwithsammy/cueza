/**
 * Deterministic pool physics.
 *
 * Why a custom solver instead of Matter.js / Planck.js: general rigid-body
 * engines are tuned for stacks of boxes, not billiards. They bleed energy in
 * ball-ball impacts, need extra work to avoid tunnelling at break speeds, and
 * their internal ordering makes server-side re-simulation harder to reason
 * about. Pool needs only circles against circles and line segments, so a small
 * purpose-built solver is simpler, faster (the AI runs thousands of shots) and
 * fully deterministic.
 *
 * Model
 * - Integration uses an adaptive time step chosen so that no ball travels more
 *   than 35% of its radius per step, which rules out tunnelling at any speed.
 *   Only +, -, *, / and sqrt are used inside the loop; these are exactly
 *   specified by IEEE-754, so the same input gives the same output on every
 *   JavaScript engine. (Trigonometry only runs once, to turn the shot angle
 *   into a velocity, and the server sends the authoritative result anyway.)
 * - Cloth friction: deceleration = ROLL_DECEL + LINEAR_DRAG * speed. The
 *   constant term makes balls stop in finite time; the linear term shortens
 *   very hard shots so a break does not run for half a minute.
 * - Ball–ball impacts: equal masses, impulse along the line of centres with a
 *   coefficient of restitution of 0.95. Overlaps are resolved positionally
 *   before velocities are exchanged, over several passes per step, which
 *   handles simultaneous impacts (the break, clusters) without balls sticking.
 * - Cushions: reflection along the contact normal with restitution 0.78 plus a
 *   little tangential loss.
 * - Spin (cue ball only):
 *   * Follow / draw is stored at impact and released over the next few
 *     hundredths of a second as an acceleration along the cue ball's original
 *     line, so the cue ball curves forward or back after contact. Draw wears
 *     off faster than follow while the cue ball slides to the object ball, so
 *     long draw shots draw less.
 *   * Side spin (english) adds velocity along the shooter's right/left when
 *     the cue ball comes off a cushion, and fades with each rail.
 *   * A small "squirt" deflects the cue ball opposite to the english.
 */
import {
  BALL_RADIUS,
  CUSHIONS,
  POCKETS,
  TABLE_HEIGHT,
  TABLE_WIDTH,
  type Segment,
} from './table';
import type {
  Ball,
  ShotInput,
  SimulationEvents,
  SimulationResult,
} from './types';

export const MAX_CUE_SPEED = 9000; // mm/s; a hard break on a real table is ~9–11 m/s
export const MIN_CUE_SPEED = 150;
const ROLL_DECEL = 180; // mm/s²
const LINEAR_DRAG = 0.45; // 1/s
const STOP_SPEED = 4; // mm/s - below this a ball is considered at rest
const MAX_DT = 1 / 200;
const BALL_RESTITUTION = 0.95;
const RAIL_RESTITUTION = 0.78;
const RAIL_TANGENT_KEEP = 0.94;
const COLLISION_PASSES = 4;

const FOLLOW_FACTOR = 0.72;
const DRAW_FACTOR = 0.9;
const SPIN_RELEASE_RATE = 9000; // mm/s² at which stored follow/draw is applied
const DRAW_LIFETIME = 0.9; // seconds of sliding before draw is gone
const FOLLOW_LIFETIME = 3.5;
const SIDE_FACTOR = 0.32;
const SIDE_LIFETIME = 2.5;
const SQUIRT = 0.012; // radians at full english

const R = BALL_RADIUS;
const TWO_R = 2 * R;
const TWO_R_SQ = TWO_R * TWO_R;
const EDGE_ZONE = R + 2;

export interface SimulateOptions {
  /** Record positions for animation at this frame rate. */
  recordFps?: number;
  /** Hard cap on simulated time, in seconds. */
  maxTime?: number;
}

/** Cue speed for a power value in 0..1. Slightly curved for finer control on soft shots. */
export function speedForPower(power: number): number {
  const p = Math.min(1, Math.max(0, power));
  return MIN_CUE_SPEED + (MAX_CUE_SPEED - MIN_CUE_SPEED) * Math.pow(p, 1.35);
}

/** Inverse of speedForPower, used by the bots. */
export function powerForSpeed(speed: number): number {
  const s = Math.min(MAX_CUE_SPEED, Math.max(MIN_CUE_SPEED, speed));
  return Math.pow(
    (s - MIN_CUE_SPEED) / (MAX_CUE_SPEED - MIN_CUE_SPEED),
    1 / 1.35,
  );
}

/**
 * Distance a ball travels on the cloth from an initial speed, ignoring
 * collisions. Closed form of dv/dt = -(a + k v): used by the bots to size
 * their shots.
 */
export function rollDistance(speed: number): number {
  if (speed <= 0) return 0;
  const a = ROLL_DECEL;
  const k = LINEAR_DRAG;
  // v(t) = (v0 + a/k) e^{-kt} - a/k ; stops at T = ln((v0 + a/k)/(a/k)) / k
  const c = a / k;
  const T = Math.log((speed + c) / c) / k;
  return ((speed + c) / k) * (1 - Math.exp(-k * T)) - c * T;
}

/** Initial speed needed for a ball to travel `distance` and then stop. */
export function speedForDistance(distance: number): number {
  let lo = 0;
  let hi = MAX_CUE_SPEED * 1.5;
  for (let i = 0; i < 40; i++) {
    const mid = (lo + hi) / 2;
    if (rollDistance(mid) < distance) lo = mid;
    else hi = mid;
  }
  return hi;
}

function closestPointOnSegment(
  s: Segment,
  px: number,
  py: number,
): [number, number] {
  const dx = s.bx - s.ax;
  const dy = s.by - s.ay;
  const len2 = dx * dx + dy * dy;
  let t = ((px - s.ax) * dx + (py - s.ay) * dy) / len2;
  if (t < 0) t = 0;
  else if (t > 1) t = 1;
  return [s.ax + t * dx, s.ay + t * dy];
}

export function cloneBalls(balls: Ball[]): Ball[] {
  return balls.map((b) => ({ ...b }));
}

/** Run one shot to completion. Pure: the input balls are not modified. */
export function simulateShot(
  input: Ball[],
  shot: ShotInput,
  options: SimulateOptions = {},
): SimulationResult {
  const n = input.length;
  const ids = input.map((b) => b.id);
  const x = new Float64Array(n);
  const y = new Float64Array(n);
  const vx = new Float64Array(n);
  const vy = new Float64Array(n);
  const active = new Uint8Array(n);
  const touchedRail = new Uint8Array(n);
  let cue = -1;
  for (let i = 0; i < n; i++) {
    x[i] = input[i].x;
    y[i] = input[i].y;
    active[i] = input[i].pocketed ? 0 : 1;
    if (ids[i] === 0) cue = i;
  }
  if (cue < 0) throw new Error('Cue ball missing');
  if (shot.cueBall) {
    x[cue] = shot.cueBall.x;
    y[cue] = shot.cueBall.y;
    active[cue] = 1;
  }

  const side = clamp(shot.spin?.side ?? 0, -1, 1);
  const top = clamp(shot.spin?.top ?? 0, -1, 1);
  const speed = speedForPower(shot.power);
  const angle = shot.angle - side * SQUIRT * Math.min(1, shot.power * 1.5);
  vx[cue] = Math.cos(angle) * speed;
  vy[cue] = Math.sin(angle) * speed;

  // Spin state of the cue ball
  let verticalSpin = top; // decays while sliding until first contact
  let sideSpin = side;
  let pendingSpin = 0; // velocity still to be released after first contact (signed)
  let spinDirX = 0;
  let spinDirY = 0;

  const events: SimulationEvents = {
    firstContact: null,
    railAfterContact: false,
    objectBallsToRail: 0,
    pocketed: [],
    cueBallPocketed: false,
    collisions: 0,
  };

  const recordFps = options.recordFps ?? 0;
  const frames: number[][] = [];
  const frameDt = recordFps > 0 ? 1 / recordFps : Infinity;
  let nextFrame = 0;
  const pushFrame = () => {
    const f = new Array<number>(n * 2);
    for (let i = 0; i < n; i++) {
      f[i * 2] = active[i] ? Math.round(x[i] * 10) : -1;
      f[i * 2 + 1] = active[i] ? Math.round(y[i] * 10) : -1;
    }
    frames.push(f);
  };

  const maxTime = options.maxTime ?? 40;
  let t = 0;
  if (recordFps > 0) {
    pushFrame();
    nextFrame = frameDt;
  }

  while (t < maxTime) {
    let maxSpeedSq = 0;
    for (let i = 0; i < n; i++) {
      if (!active[i]) continue;
      const s2 = vx[i] * vx[i] + vy[i] * vy[i];
      if (s2 > maxSpeedSq) maxSpeedSq = s2;
    }
    if (maxSpeedSq < STOP_SPEED * STOP_SPEED && pendingSpin === 0) break;
    const maxSpeed = Math.sqrt(maxSpeedSq);
    const dt = maxSpeed > 0 ? Math.min(MAX_DT, (0.35 * R) / maxSpeed) : MAX_DT;

    // Spin bookkeeping for the cue ball
    if (events.firstContact === null && verticalSpin !== 0) {
      const life = verticalSpin < 0 ? DRAW_LIFETIME : FOLLOW_LIFETIME;
      const decay = dt / life;
      if (verticalSpin > 0) verticalSpin = Math.max(0, verticalSpin - decay);
      else verticalSpin = Math.min(0, verticalSpin + decay);
    }
    if (sideSpin !== 0) {
      const decay = dt / SIDE_LIFETIME;
      sideSpin =
        sideSpin > 0
          ? Math.max(0, sideSpin - decay)
          : Math.min(0, sideSpin + decay);
    }
    if (pendingSpin !== 0 && active[cue]) {
      const step = SPIN_RELEASE_RATE * dt;
      const applied =
        Math.abs(pendingSpin) <= step
          ? pendingSpin
          : Math.sign(pendingSpin) * step;
      vx[cue] += spinDirX * applied;
      vy[cue] += spinDirY * applied;
      pendingSpin -= applied;
      if (Math.abs(pendingSpin) < 1e-6) pendingSpin = 0;
    } else if (!active[cue]) {
      pendingSpin = 0;
    }

    // Friction and movement
    for (let i = 0; i < n; i++) {
      if (!active[i]) continue;
      const s2 = vx[i] * vx[i] + vy[i] * vy[i];
      if (s2 === 0) continue;
      const s = Math.sqrt(s2);
      const decel = (ROLL_DECEL + LINEAR_DRAG * s) * dt;
      if (decel >= s) {
        vx[i] = 0;
        vy[i] = 0;
      } else {
        const k = (s - decel) / s;
        vx[i] *= k;
        vy[i] *= k;
      }
      x[i] += vx[i] * dt;
      y[i] += vy[i] * dt;
    }

    // Collisions: several passes so chains of contacts settle within one step
    for (let pass = 0; pass < COLLISION_PASSES; pass++) {
      let any = false;
      for (let i = 0; i < n; i++) {
        if (!active[i]) continue;
        for (let j = i + 1; j < n; j++) {
          if (!active[j]) continue;
          const dx = x[j] - x[i];
          const dy = y[j] - y[i];
          const d2 = dx * dx + dy * dy;
          if (d2 >= TWO_R_SQ) continue;
          any = true;
          let d = Math.sqrt(d2);
          let nx: number;
          let ny: number;
          if (d < 1e-9) {
            nx = 1;
            ny = 0;
            d = 0;
          } else {
            nx = dx / d;
            ny = dy / d;
          }
          const push = (TWO_R - d) / 2;
          x[i] -= nx * push;
          y[i] -= ny * push;
          x[j] += nx * push;
          y[j] += ny * push;
          const vn = (vx[j] - vx[i]) * nx + (vy[j] - vy[i]) * ny;
          if (vn < 0) {
            const isCueHit =
              (i === cue || j === cue) && events.firstContact === null;
            let cueSpeedBefore = 0;
            if (isCueHit) {
              cueSpeedBefore = Math.sqrt(vx[cue] * vx[cue] + vy[cue] * vy[cue]);
              if (cueSpeedBefore > 0) {
                spinDirX = vx[cue] / cueSpeedBefore;
                spinDirY = vy[cue] / cueSpeedBefore;
              }
            }
            const delta = ((1 + BALL_RESTITUTION) / 2) * vn;
            vx[i] += delta * nx;
            vy[i] += delta * ny;
            vx[j] -= delta * nx;
            vy[j] -= delta * ny;
            events.collisions++;
            if (isCueHit) {
              events.firstContact = ids[i === cue ? j : i];
              // Fuller hits transfer more of the stored spin into the cue ball's new path
              const fullness = Math.abs(spinDirX * nx + spinDirY * ny);
              const factor = verticalSpin >= 0 ? FOLLOW_FACTOR : DRAW_FACTOR;
              pendingSpin = verticalSpin * factor * cueSpeedBefore * fullness;
            }
          }
        }
      }

      for (let i = 0; i < n; i++) {
        if (!active[i]) continue;
        // Broad phase: cushions only matter within one ball of the cloth edge.
        if (
          x[i] > EDGE_ZONE &&
          x[i] < TABLE_WIDTH - EDGE_ZONE &&
          y[i] > EDGE_ZONE &&
          y[i] < TABLE_HEIGHT - EDGE_ZONE
        )
          continue;
        for (const s of CUSHIONS) {
          const [cx, cy] = closestPointOnSegment(s, x[i], y[i]);
          const dx = x[i] - cx;
          const dy = y[i] - cy;
          const d2 = dx * dx + dy * dy;
          if (d2 >= R * R || d2 < 1e-12) continue;
          any = true;
          const d = Math.sqrt(d2);
          const nx = dx / d;
          const ny = dy / d;
          x[i] = cx + nx * R;
          y[i] = cy + ny * R;
          const vn = vx[i] * nx + vy[i] * ny;
          if (vn < 0) {
            const inSpeed = Math.sqrt(vx[i] * vx[i] + vy[i] * vy[i]);
            const dirX = inSpeed > 0 ? vx[i] / inSpeed : 0;
            const dirY = inSpeed > 0 ? vy[i] / inSpeed : 0;
            const tx = vx[i] - vn * nx;
            const ty = vy[i] - vn * ny;
            vx[i] = tx * RAIL_TANGENT_KEEP - RAIL_RESTITUTION * vn * nx;
            vy[i] = ty * RAIL_TANGENT_KEEP - RAIL_RESTITUTION * vn * ny;
            if (i === cue && sideSpin !== 0) {
              // Shooter's right of the incoming direction (canvas coordinates, y down)
              const rx = -dirY;
              const ry = dirX;
              const kick = sideSpin * SIDE_FACTOR * -vn;
              vx[i] += rx * kick;
              vy[i] += ry * kick;
              sideSpin *= 0.55;
            }
            if (events.firstContact !== null) events.railAfterContact = true;
            if (i !== cue && !touchedRail[i]) {
              touchedRail[i] = 1;
              events.objectBallsToRail++;
            }
          }
        }
      }
      if (!any) break;
    }

    // Pockets
    for (let i = 0; i < n; i++) {
      if (!active[i]) continue;
      if (
        x[i] > 80 &&
        x[i] < TABLE_WIDTH - 80 &&
        y[i] > 80 &&
        y[i] < TABLE_HEIGHT - 80
      )
        continue;
      const pocket = findPocket(x[i], y[i]);
      if (pocket >= 0) {
        active[i] = 0;
        vx[i] = 0;
        vy[i] = 0;
        events.pocketed.push({ ballId: ids[i], pocketId: pocket, t });
        if (i === cue) {
          events.cueBallPocketed = true;
          pendingSpin = 0;
        }
      }
    }

    t += dt;
    if (recordFps > 0) {
      while (t >= nextFrame) {
        pushFrame();
        nextFrame += frameDt;
      }
    }
  }

  // A ball that came to rest inside a pocket opening (past the rail line) drops.
  for (let i = 0; i < n; i++) {
    if (!active[i]) continue;
    if (
      x[i] < R - 1 ||
      x[i] > TABLE_WIDTH - R + 1 ||
      y[i] < R - 1 ||
      y[i] > TABLE_HEIGHT - R + 1
    ) {
      active[i] = 0;
      events.pocketed.push({
        ballId: ids[i],
        pocketId: nearestPocket(x[i], y[i]),
        t,
      });
      if (i === cue) events.cueBallPocketed = true;
    }
  }

  separateOverlaps(x, y, active);

  if (recordFps > 0) pushFrame();

  const balls: Ball[] = ids.map((id, i) => ({
    id,
    x: active[i] ? x[i] : input[i].pocketed ? input[i].x : x[i],
    y: active[i] ? y[i] : input[i].pocketed ? input[i].y : y[i],
    pocketed: !active[i],
  }));

  return {
    balls,
    events,
    duration: t,
    trajectory: recordFps > 0 ? { fps: recordFps, frames } : undefined,
  };
}

function findPocket(px: number, py: number): number {
  for (const p of POCKETS) {
    const dx = px - p.x;
    const dy = py - p.y;
    if (dx * dx + dy * dy < p.captureRadius * p.captureRadius) return p.id;
  }
  // Fallback: anything that escaped the cloth went through a pocket opening.
  if (px < -R || px > TABLE_WIDTH + R || py < -R || py > TABLE_HEIGHT + R) {
    return nearestPocket(px, py);
  }
  return -1;
}

function nearestPocket(px: number, py: number): number {
  let best = 0;
  let bestD = Infinity;
  for (const p of POCKETS) {
    const d = (px - p.x) ** 2 + (py - p.y) ** 2;
    if (d < bestD) {
      bestD = d;
      best = p.id;
    }
  }
  return best;
}

/** Final safety net: no two resting balls may overlap. */
function separateOverlaps(
  x: Float64Array,
  y: Float64Array,
  active: Uint8Array,
) {
  for (let pass = 0; pass < 8; pass++) {
    let moved = false;
    for (let i = 0; i < x.length; i++) {
      if (!active[i]) continue;
      for (let j = i + 1; j < x.length; j++) {
        if (!active[j]) continue;
        const dx = x[j] - x[i];
        const dy = y[j] - y[i];
        const d2 = dx * dx + dy * dy;
        if (d2 >= TWO_R_SQ - 1e-6) continue;
        const d = Math.sqrt(d2) || 1e-6;
        const push = (TWO_R - d) / 2 + 0.01;
        const nx = d2 > 0 ? dx / d : 1;
        const ny = d2 > 0 ? dy / d : 0;
        x[i] -= nx * push;
        y[i] -= ny * push;
        x[j] += nx * push;
        y[j] += ny * push;
        moved = true;
      }
      x[i] = clamp(x[i], R, TABLE_WIDTH - R);
      y[i] = clamp(y[i], R, TABLE_HEIGHT - R);
    }
    if (!moved) break;
  }
}

export function clamp(v: number, lo: number, hi: number): number {
  return v < lo ? lo : v > hi ? hi : v;
}
