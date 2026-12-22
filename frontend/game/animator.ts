import { POCKETS, type Ball, type Trajectory } from '@tamatsuki/engine';

export interface Playback {
  trajectory: Trajectory;
  ballIds: number[];
  pockets: Map<number, number>; // ballId -> pocketId
  startedAt: number;
  durationMs: number;
}

export function createPlayback(
  trajectory: Trajectory,
  ballIds: number[],
  pocketed: { ballId: number; pocketId: number }[],
  now: number,
): Playback {
  const durationMs = ((trajectory.frames.length - 1) / trajectory.fps) * 1000;
  return {
    trajectory,
    ballIds,
    pockets: new Map(pocketed.map((p) => [p.ballId, p.pocketId])),
    startedAt: now,
    durationMs,
  };
}

const SINK_MS = 260;

/**
 * Ball positions at time `now`, interpolated between the server's recorded
 * frames, plus balls that are mid-drop into a pocket.
 */
export function sample(pb: Playback, now: number) {
  const { frames, fps } = pb.trajectory;
  const t = Math.max(0, now - pb.startedAt) / 1000;
  const f = Math.min(frames.length - 1, t * fps);
  const i = Math.floor(f);
  const k = f - i;
  const a = frames[i];
  const b = frames[Math.min(frames.length - 1, i + 1)];
  const balls: Ball[] = [];
  const sinking = new Map<number, { x: number; y: number; p: number }>();
  pb.ballIds.forEach((id, n) => {
    const ax = a[n * 2];
    const ay = a[n * 2 + 1];
    const bx = b[n * 2];
    const by = b[n * 2 + 1];
    if (ax < 0) {
      // Already gone: show a short drop animation right after it disappeared
      const goneAt = firstGoneFrame(frames, n);
      const sinceMs = ((f - goneAt) / fps) * 1000;
      const pocket = POCKETS[pb.pockets.get(id) ?? 0];
      if (sinceMs >= 0 && sinceMs < SINK_MS && goneAt > 0) {
        const last = frames[goneAt - 1];
        const p = sinceMs / SINK_MS;
        sinking.set(id, {
          x: last[n * 2] / 10 + (pocket.x - last[n * 2] / 10) * p,
          y: last[n * 2 + 1] / 10 + (pocket.y - last[n * 2 + 1] / 10) * p,
          p,
        });
      }
      balls.push({ id, x: 0, y: 0, pocketed: true });
      return;
    }
    const x = bx < 0 ? ax : ax + (bx - ax) * k;
    const y = by < 0 ? ay : ay + (by - ay) * k;
    balls.push({ id, x: x / 10, y: y / 10, pocketed: false });
  });
  return { balls, sinking, done: now - pb.startedAt >= pb.durationMs };
}

const goneCache = new WeakMap<number[][], Map<number, number>>();
function firstGoneFrame(frames: number[][], n: number) {
  let cache = goneCache.get(frames);
  if (!cache) goneCache.set(frames, (cache = new Map()));
  const hit = cache.get(n);
  if (hit !== undefined) return hit;
  let lo = 0;
  while (lo < frames.length && frames[lo][n * 2] >= 0) lo++;
  cache.set(n, lo);
  return lo;
}
