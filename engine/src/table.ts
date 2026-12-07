/**
 * Table geometry.
 *
 * Units are millimetres and seconds. The playing surface of a 9-foot table is
 * 2540 x 1270 mm; the origin is the top-left corner of the cloth, x grows to
 * the right and y grows downwards (the same orientation as a canvas).
 *
 * Cushions are modelled as line segments. Each rail stops short of the pocket
 * openings and a short "jaw" segment angles away from the cloth into the
 * pocket, so balls can rattle in the jaws like on a real table. Segment end
 * points behave as rounded knuckles because ball–segment collisions use the
 * closest point on the segment.
 */

export const TABLE_WIDTH = 2540;
export const TABLE_HEIGHT = 1270;
export const BALL_RADIUS = 28.575; // 57.15 mm diameter (standard pool ball)
export const BALL_DIAMETER = BALL_RADIUS * 2;

/** The head string: the cue ball must be placed left of this line for the break. */
export const HEAD_STRING_X = TABLE_WIDTH / 4;
/** The foot spot: the apex ball of the rack sits here. */
export const FOOT_SPOT = { x: TABLE_WIDTH * 0.75, y: TABLE_HEIGHT / 2 };
export const HEAD_SPOT = { x: HEAD_STRING_X, y: TABLE_HEIGHT / 2 };

export interface Segment {
  ax: number;
  ay: number;
  bx: number;
  by: number;
}

export interface Pocket {
  id: number;
  x: number;
  y: number;
  /** A ball whose centre comes within this distance of (x, y) drops. */
  captureRadius: number;
  /** Point in the middle of the pocket mouth: what a shooter aims at. */
  aimX: number;
  aimY: number;
}

/** Distance from a corner, along each rail, where the corner pocket opening starts. */
const CORNER_GAP = 100;
/** Half the width of the side pocket opening, measured along the rail. */
const SIDE_HALF_GAP = 65;
const JAW = 45;

const W = TABLE_WIDTH;
const H = TABLE_HEIGHT;

export const POCKETS: Pocket[] = [
  { id: 0, x: -8, y: -8, captureRadius: 72, aimX: 22, aimY: 22 },
  { id: 1, x: W / 2, y: -30, captureRadius: 52, aimX: W / 2, aimY: 4 },
  { id: 2, x: W + 8, y: -8, captureRadius: 72, aimX: W - 22, aimY: 22 },
  { id: 3, x: -8, y: H + 8, captureRadius: 72, aimX: 22, aimY: H - 22 },
  { id: 4, x: W / 2, y: H + 30, captureRadius: 52, aimX: W / 2, aimY: H - 4 },
  { id: 5, x: W + 8, y: H + 8, captureRadius: 72, aimX: W - 22, aimY: H - 22 },
];

function seg(ax: number, ay: number, bx: number, by: number): Segment {
  return { ax, ay, bx, by };
}

export const CUSHIONS: Segment[] = [
  // Top rail, left and right of the side pocket
  seg(CORNER_GAP, 0, W / 2 - SIDE_HALF_GAP, 0),
  seg(W / 2 + SIDE_HALF_GAP, 0, W - CORNER_GAP, 0),
  // Bottom rail
  seg(CORNER_GAP, H, W / 2 - SIDE_HALF_GAP, H),
  seg(W / 2 + SIDE_HALF_GAP, H, W - CORNER_GAP, H),
  // Left and right rails (no side pockets on the short rails)
  seg(0, CORNER_GAP, 0, H - CORNER_GAP),
  seg(W, CORNER_GAP, W, H - CORNER_GAP),

  // Corner pocket jaws (angled at 45° into the pocket)
  seg(CORNER_GAP, 0, CORNER_GAP - JAW, -JAW),
  seg(0, CORNER_GAP, -JAW, CORNER_GAP - JAW),
  seg(W - CORNER_GAP, 0, W - CORNER_GAP + JAW, -JAW),
  seg(W, CORNER_GAP, W + JAW, CORNER_GAP - JAW),
  seg(CORNER_GAP, H, CORNER_GAP - JAW, H + JAW),
  seg(0, H - CORNER_GAP, -JAW, H - CORNER_GAP + JAW),
  seg(W - CORNER_GAP, H, W - CORNER_GAP + JAW, H + JAW),
  seg(W, H - CORNER_GAP, W + JAW, H - CORNER_GAP + JAW),

  // Side pocket jaws (slightly narrowing into the pocket)
  seg(W / 2 - SIDE_HALF_GAP, 0, W / 2 - SIDE_HALF_GAP + 8, -JAW),
  seg(W / 2 + SIDE_HALF_GAP, 0, W / 2 + SIDE_HALF_GAP - 8, -JAW),
  seg(W / 2 - SIDE_HALF_GAP, H, W / 2 - SIDE_HALF_GAP + 8, H + JAW),
  seg(W / 2 + SIDE_HALF_GAP, H, W / 2 + SIDE_HALF_GAP - 8, H + JAW),
];

/** Inclusive limits for a ball centre that is resting on the cloth. */
export const PLAY_MIN_X = BALL_RADIUS;
export const PLAY_MAX_X = W - BALL_RADIUS;
export const PLAY_MIN_Y = BALL_RADIUS;
export const PLAY_MAX_Y = H - BALL_RADIUS;
