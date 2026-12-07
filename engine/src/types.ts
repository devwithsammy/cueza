/** Ball ids: 0 is the cue ball, 1–7 solids, 8 the eight ball, 9–15 stripes. */
export type BallId = number;

export interface Ball {
  id: BallId;
  x: number;
  y: number;
  pocketed: boolean;
}

export type BallGroup = 'solids' | 'stripes';

export interface Spin {
  /** Side spin (english): -1 = full left, 1 = full right. */
  side: number;
  /** Vertical spin: -1 = full draw (backspin), 1 = full follow (topspin). */
  top: number;
}

/** What a player chooses for one shot. Everything else is decided by physics. */
export interface ShotInput {
  /** Direction of the cue in radians (0 = +x, π/2 = +y). */
  angle: number;
  /** 0..1 fraction of the maximum cue speed. */
  power: number;
  spin: Spin;
  /** Required when the shooter has ball in hand: where the cue ball is placed. */
  cueBall?: { x: number; y: number };
}

export interface PocketEvent {
  ballId: BallId;
  pocketId: number;
  /** Simulation time in seconds when the ball dropped. */
  t: number;
}

export interface SimulationEvents {
  /** First object ball the cue ball touched, or null if it touched nothing. */
  firstContact: BallId | null;
  /** True if any ball touched a cushion after the cue ball's first contact. */
  railAfterContact: boolean;
  /** Number of distinct object balls that touched a cushion (used to judge the break). */
  objectBallsToRail: number;
  pocketed: PocketEvent[];
  cueBallPocketed: boolean;
  /** Ball-ball collision count; handy for sound effects and analytics. */
  collisions: number;
}

/** Positions sampled at a fixed rate for animation: frames[i] = [x0, y0, x1, y1, ...] in 0.1 mm units. */
export interface Trajectory {
  fps: number;
  frames: number[][];
  /** Which balls are on the table at each frame is derived from pocket events. */
}

export interface SimulationResult {
  balls: Ball[];
  events: SimulationEvents;
  duration: number;
  trajectory?: Trajectory;
}
