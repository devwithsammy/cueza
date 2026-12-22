/**
 * 8-ball rules (based on the WPA rules, with documented simplifications).
 *
 * - The break: the cue ball is placed behind the head string. A legal break
 *   either pockets an object ball or drives at least four object balls to a
 *   cushion; otherwise it is a foul. Pocketing the 8 on the break is not a
 *   loss: the 8 is re-spotted on the foot spot. The table is always open
 *   after the break.
 * - Open table: the shooter may hit any object ball except the 8 first. The
 *   first object ball legally pocketed on a non-break shot decides the groups.
 * - Legal shot: the cue ball must first touch one of the shooter's balls (or
 *   the 8 once the group is cleared), and after that contact a ball must be
 *   pocketed or any ball must reach a cushion.
 * - Fouls: scratch, no contact, wrong ball first, no rail after contact, an
 *   illegal break, or running out of shot time. After any foul the opponent
 *   gets ball in hand anywhere on the table (behind the head string after a
 *   scratch on the break).
 * - The shooter keeps the turn after legally pocketing one of their own balls
 *   (any object ball on the break or on an open table).
 * - Winning: legally pocketing the 8 after clearing your group. Pocketing the 8
 *   early, or on a foul, loses the game.
 * - Simplification: pockets are not called. The 8 may go in any pocket.
 */
import { simulateShot, type SimulateOptions } from './physics';
import { createRng } from './rng';
import {
  BALL_DIAMETER,
  BALL_RADIUS,
  FOOT_SPOT,
  HEAD_SPOT,
  HEAD_STRING_X,
  PLAY_MAX_X,
  PLAY_MAX_Y,
  PLAY_MIN_X,
  PLAY_MIN_Y,
  TABLE_HEIGHT,
} from './table';
import type {
  Ball,
  BallGroup,
  BallId,
  ShotInput,
  SimulationResult,
} from './types';

export type Seat = 0 | 1;
export type BallInHand = null | 'kitchen' | 'anywhere';
export type FoulType =
  | 'scratch'
  | 'no-contact'
  | 'wrong-ball-first'
  | 'no-rail'
  | 'illegal-break'
  | 'timeout';

export interface ShotOutcome {
  shooter: Seat;
  fouls: FoulType[];
  pocketed: BallId[];
  continuesTurn: boolean;
  groupAssigned?: { seat: Seat; group: BallGroup };
  eightRespotted?: boolean;
  gameOver?: { winner: Seat; reason: string };
  summary: string;
}

export interface GameState {
  balls: Ball[];
  turn: Seat;
  groups: [BallGroup | null, BallGroup | null];
  isBreak: boolean;
  ballInHand: BallInHand;
  winner: Seat | null;
  winReason: string | null;
  shotCount: number;
  foulCount: [number, number];
  lastOutcome: ShotOutcome | null;
}

export const ballGroup = (id: BallId): BallGroup | 'eight' | 'cue' =>
  id === 0 ? 'cue' : id === 8 ? 'eight' : id < 8 ? 'solids' : 'stripes';

export const otherSeat = (seat: Seat): Seat => (seat === 0 ? 1 : 0);

/** Standard triangle rack: 8 in the middle, one solid and one stripe in the back corners. */
export function rackBalls(seed: number): Ball[] {
  const rng = createRng(seed);
  const rowStep = BALL_DIAMETER * Math.cos(Math.PI / 6) + 0.2;
  const colStep = BALL_DIAMETER + 0.2;
  const spots: { x: number; y: number }[] = [];
  for (let row = 0; row < 5; row++) {
    for (let k = 0; k <= row; k++) {
      spots.push({
        x: FOOT_SPOT.x + row * rowStep,
        y: FOOT_SPOT.y + (k - row / 2) * colStep,
      });
    }
  }
  // Spot 4 is the middle of row three; spots 10 and 14 are the back corners.
  const solids = shuffle([1, 2, 3, 4, 5, 6, 7], rng.next);
  const stripes = shuffle([9, 10, 11, 12, 13, 14, 15], rng.next);
  const solidCornerLeft = rng.next() < 0.5;
  const order: number[] = new Array(15);
  order[4] = 8;
  order[10] = solidCornerLeft ? solids.pop()! : stripes.pop()!;
  order[14] = solidCornerLeft ? stripes.pop()! : solids.pop()!;
  const rest = shuffle([...solids, ...stripes], rng.next);
  for (let i = 0; i < 15; i++)
    if (order[i] === undefined) order[i] = rest.pop()!;

  const balls: Ball[] = [
    { id: 0, x: HEAD_SPOT.x, y: HEAD_SPOT.y, pocketed: false },
  ];
  for (let i = 0; i < 15; i++)
    balls.push({ id: order[i], x: spots[i].x, y: spots[i].y, pocketed: false });
  return balls.sort((a, b) => a.id - b.id);
}

function shuffle<T>(items: T[], next: () => number): T[] {
  for (let i = items.length - 1; i > 0; i--) {
    const j = Math.floor(next() * (i + 1));
    [items[i], items[j]] = [items[j], items[i]];
  }
  return items;
}

export function createGame(seed: number, breaker: Seat = 0): GameState {
  return {
    balls: rackBalls(seed),
    turn: breaker,
    groups: [null, null],
    isBreak: true,
    ballInHand: 'kitchen',
    winner: null,
    winReason: null,
    shotCount: 0,
    foulCount: [0, 0],
    lastOutcome: null,
  };
}

const remaining = (balls: Ball[], group: BallGroup) =>
  balls.filter((b) => !b.pocketed && ballGroup(b.id) === group);

/** Ball ids the shooter may legally hit first. */
export function legalTargets(
  state: GameState,
  seat: Seat = state.turn,
): BallId[] {
  const onTable = state.balls.filter((b) => !b.pocketed && b.id !== 0);
  if (state.isBreak) return onTable.map((b) => b.id);
  const group = state.groups[seat];
  if (!group) return onTable.filter((b) => b.id !== 8).map((b) => b.id);
  const mine = remaining(state.balls, group);
  return mine.length > 0 ? mine.map((b) => b.id) : [8];
}

export function isOnEight(state: GameState, seat: Seat): boolean {
  const group = state.groups[seat];
  return !!group && remaining(state.balls, group).length === 0;
}

/** Is `pos` a legal place to put the cue ball? */
export function isValidPlacement(
  balls: Ball[],
  pos: { x: number; y: number },
  zone: Exclude<BallInHand, null>,
): boolean {
  if (!Number.isFinite(pos.x) || !Number.isFinite(pos.y)) return false;
  if (
    pos.x < PLAY_MIN_X ||
    pos.x > PLAY_MAX_X ||
    pos.y < PLAY_MIN_Y ||
    pos.y > PLAY_MAX_Y
  )
    return false;
  if (zone === 'kitchen' && pos.x > HEAD_STRING_X) return false;
  for (const b of balls) {
    if (b.pocketed || b.id === 0) continue;
    const dx = b.x - pos.x;
    const dy = b.y - pos.y;
    if (dx * dx + dy * dy < BALL_DIAMETER * BALL_DIAMETER) return false;
  }
  return true;
}

/** Validate a shot request against the current state. Returns an error message or null. */
export function validateShot(
  state: GameState,
  seat: Seat,
  shot: ShotInput,
): string | null {
  if (state.winner !== null) return 'The game is over.';
  if (state.turn !== seat) return 'It is not your turn.';
  if (!shot || typeof shot !== 'object') return 'Invalid shot.';
  if (!Number.isFinite(shot.angle)) return 'Invalid aim.';
  if (!Number.isFinite(shot.power) || shot.power < 0.01 || shot.power > 1)
    return 'Invalid shot power.';
  const side = shot.spin?.side ?? 0;
  const top = shot.spin?.top ?? 0;
  if (
    !Number.isFinite(side) ||
    !Number.isFinite(top) ||
    side * side + top * top > 1.0001
  ) {
    return 'Invalid spin.';
  }
  if (state.ballInHand) {
    if (!shot.cueBall) return 'Place the cue ball first.';
    if (!isValidPlacement(state.balls, shot.cueBall, state.ballInHand))
      return 'You cannot place the cue ball there.';
  } else if (shot.cueBall) {
    return 'You do not have ball in hand.';
  }
  return null;
}

/** Run the physics for a validated shot and apply the rules. */
export function playShot(
  state: GameState,
  seat: Seat,
  shot: ShotInput,
  options: SimulateOptions = {},
): { state: GameState; outcome: ShotOutcome; sim: SimulationResult } {
  const error = validateShot(state, seat, shot);
  if (error) throw new Error(error);
  const sim = simulateShot(state.balls, shot, options);
  const { state: next, outcome } = applyRules(state, seat, shot, sim);
  return { state: next, outcome, sim };
}

/** Pure rules step: given the state before the shot and the physics result, produce the next state. */
export function applyRules(
  before: GameState,
  seat: Seat,
  _shot: ShotInput,
  sim: SimulationResult,
): { state: GameState; outcome: ShotOutcome } {
  const ev = sim.events;
  const pocketedIds = ev.pocketed.map((p) => p.ballId);
  const objectPocketed = pocketedIds.filter((id) => id !== 0);
  const eightPocketed = objectPocketed.includes(8);
  const myGroup = before.groups[seat];
  const wasOnEight = isOnEight(before, seat);
  const fouls: FoulType[] = [];

  if (ev.cueBallPocketed) fouls.push('scratch');
  if (ev.firstContact === null) {
    fouls.push('no-contact');
  } else if (!before.isBreak) {
    const first = ev.firstContact;
    if (!myGroup) {
      if (first === 8) fouls.push('wrong-ball-first');
    } else if (wasOnEight) {
      if (first !== 8) fouls.push('wrong-ball-first');
    } else if (ballGroup(first) !== myGroup) {
      fouls.push('wrong-ball-first');
    }
    if (objectPocketed.length === 0 && !ev.railAfterContact)
      fouls.push('no-rail');
  }
  if (
    before.isBreak &&
    objectPocketed.length === 0 &&
    ev.objectBallsToRail < 4 &&
    ev.firstContact !== null
  ) {
    fouls.push('illegal-break');
  }

  const balls = sim.balls.map((b) => ({ ...b }));
  const groups: [BallGroup | null, BallGroup | null] = [
    before.groups[0],
    before.groups[1],
  ];
  const outcome: ShotOutcome = {
    shooter: seat,
    fouls,
    pocketed: objectPocketed,
    continuesTurn: false,
    summary: '',
  };

  const next: GameState = {
    ...before,
    balls,
    groups,
    isBreak: false,
    shotCount: before.shotCount + 1,
    foulCount: [before.foulCount[0], before.foulCount[1]],
    lastOutcome: outcome,
  };
  if (fouls.length) next.foulCount[seat]++;

  if (eightPocketed) {
    if (before.isBreak) {
      respotEight(balls);
      outcome.eightRespotted = true;
    } else if (wasOnEight && fouls.length === 0) {
      return finish(next, outcome, seat, 'Pocketed the 8 ball');
    } else {
      const reason = fouls.length
        ? 'Fouled while pocketing the 8 ball'
        : 'Pocketed the 8 ball too early';
      return finish(next, outcome, otherSeat(seat), reason);
    }
  }

  // Group assignment on an open table
  let ownGroup = myGroup;
  if (!myGroup && !before.isBreak && fouls.length === 0) {
    const first = ev.pocketed.find((p) => p.ballId !== 0 && p.ballId !== 8);
    if (first) {
      ownGroup = ballGroup(first.ballId) as BallGroup;
      groups[seat] = ownGroup;
      groups[otherSeat(seat)] = ownGroup === 'solids' ? 'stripes' : 'solids';
      outcome.groupAssigned = { seat, group: ownGroup };
    }
  }

  let pottedOwn: boolean;
  if (before.isBreak || !ownGroup)
    pottedOwn = objectPocketed.some((id) => id !== 8);
  else pottedOwn = objectPocketed.some((id) => ballGroup(id) === ownGroup);

  outcome.continuesTurn = fouls.length === 0 && pottedOwn;
  next.turn = outcome.continuesTurn ? seat : otherSeat(seat);
  next.ballInHand = fouls.length
    ? before.isBreak && ev.cueBallPocketed
      ? 'kitchen'
      : 'anywhere'
    : null;
  if (next.ballInHand && ev.cueBallPocketed) {
    // Park the cue ball on the head spot until the next shooter places it.
    const cue = balls.find((b) => b.id === 0)!;
    cue.x = HEAD_SPOT.x;
    cue.y = HEAD_SPOT.y;
  }

  outcome.summary = describe(outcome);
  return { state: next, outcome };
}

/** A shot clock expiry counts as a foul: the opponent gets ball in hand. */
export function applyTimeout(
  state: GameState,
  seat: Seat,
): { state: GameState; outcome: ShotOutcome } {
  const outcome: ShotOutcome = {
    shooter: seat,
    fouls: ['timeout'],
    pocketed: [],
    continuesTurn: false,
    summary: 'Shot clock expired',
  };
  const next: GameState = {
    ...state,
    balls: state.balls.map((b) => ({ ...b })),
    turn: otherSeat(seat),
    ballInHand: state.isBreak ? 'kitchen' : 'anywhere',
    foulCount: [state.foulCount[0], state.foulCount[1]],
    lastOutcome: outcome,
  };
  next.foulCount[seat]++;
  return { state: next, outcome };
}

/** End the game early (forfeit, abandonment, concession). */
export function forfeit(
  state: GameState,
  loser: Seat,
  reason: string,
): GameState {
  return { ...state, winner: otherSeat(loser), winReason: reason };
}

function finish(
  state: GameState,
  outcome: ShotOutcome,
  winner: Seat,
  reason: string,
) {
  outcome.gameOver = { winner, reason };
  outcome.continuesTurn = false;
  outcome.summary = reason;
  state.winner = winner;
  state.winReason = reason;
  state.ballInHand = null;
  return { state, outcome };
}

function respotEight(balls: Ball[]) {
  const eight = balls.find((b) => b.id === 8)!;
  eight.pocketed = false;
  let x = FOOT_SPOT.x;
  const y = FOOT_SPOT.y;
  const blocked = (px: number) =>
    balls.some(
      (b) =>
        !b.pocketed &&
        b.id !== 8 &&
        (b.x - px) ** 2 + (b.y - y) ** 2 < BALL_DIAMETER ** 2,
    );
  while (blocked(x) && x < PLAY_MAX_X) x += 2;
  if (blocked(x)) {
    x = FOOT_SPOT.x;
    while (blocked(x) && x > HEAD_STRING_X) x -= 2;
  }
  eight.x = x;
  eight.y = Math.min(Math.max(y, BALL_RADIUS), TABLE_HEIGHT - BALL_RADIUS);
}

const FOUL_TEXT: Record<FoulType, string> = {
  scratch: 'Scratch',
  'no-contact': 'Missed every ball',
  'wrong-ball-first': 'Hit the wrong ball first',
  'no-rail': 'No ball reached a cushion',
  'illegal-break': 'Illegal break',
  timeout: 'Shot clock expired',
};

function describe(o: ShotOutcome): string {
  if (o.fouls.length)
    return `Foul: ${o.fouls.map((f) => FOUL_TEXT[f]).join(', ')}`;
  if (o.groupAssigned) return `Takes ${o.groupAssigned.group}`;
  if (o.continuesTurn)
    return o.pocketed.length > 1
      ? `Pocketed ${o.pocketed.length} balls`
      : 'Pocketed a ball';
  return 'No ball pocketed';
}

export function foulText(f: FoulType): string {
  return FOUL_TEXT[f];
}
