/**
 * Position evaluation and outcome scoring shared by both bot families.
 */
import {
  applyRules,
  isValidPlacement,
  otherSeat,
  type GameState,
  type Seat,
  type ShotOutcome,
} from '../eightball';
import { clamp, simulateShot } from '../physics';
import type { Rng } from '../rng';
import type { ShotInput } from '../types';
import { directShots } from './geometry';

export interface ScoreWeights {
  /** Reward leaving yourself a good next shot. */
  position: number;
  /** Penalise leaving the opponent a good shot. */
  opponent: number;
}

/** 0..1: how good is the best shot `seat` would have from this position? */
export function positionValue(state: GameState, seat: Seat): number {
  if (state.winner !== null) return state.winner === seat ? 1 : 0;
  if (state.ballInHand && state.turn === seat) return 0.9;
  const cue = state.balls.find((b) => b.id === 0)!;
  if (cue.pocketed) return 0.9;
  const shots = directShots(state, seat, cue.x, cue.y);
  if (shots.length === 0) return 0;
  // Best shot dominates; having alternatives adds a little robustness.
  return clamp(
    shots[0].quality + Math.min(0.15, (shots.length - 1) * 0.02),
    0,
    1,
  );
}

export function scoreOutcome(
  next: GameState,
  seat: Seat,
  outcome: ShotOutcome,
  weights: ScoreWeights,
): number {
  if (next.winner !== null) return next.winner === seat ? 1000 : -1000;
  if (outcome.continuesTurn) {
    return (
      100 +
      outcome.pocketed.length * 6 +
      weights.position * 80 * positionValue(next, seat)
    );
  }
  const base = outcome.fouls.length ? -140 : -25;
  return base - weights.opponent * 90 * positionValue(next, otherSeat(seat));
}

/** Simulate a shot and score the result. */
export function evaluateShot(
  state: GameState,
  seat: Seat,
  shot: ShotInput,
  weights: ScoreWeights,
): number {
  const sim = simulateShot(state.balls, shot);
  const { state: next, outcome } = applyRules(state, seat, shot, sim);
  return scoreOutcome(next, seat, outcome, weights);
}

/** Apply human-like execution error to a planned shot. */
export function perturb(
  shot: ShotInput,
  aimSigma: number,
  powerSigma: number,
  rng: Rng,
): ShotInput {
  const spinSigma = aimSigma * 4;
  let side = shot.spin.side + rng.gaussian() * spinSigma;
  let top = shot.spin.top + rng.gaussian() * spinSigma;
  const mag = Math.hypot(side, top);
  if (mag > 1) {
    side /= mag;
    top /= mag;
  }
  return {
    ...shot,
    angle: shot.angle + rng.gaussian() * aimSigma,
    power: clamp(shot.power * (1 + rng.gaussian() * powerSigma), 0.02, 1),
    spin: { side, top },
  };
}

export function validPlacementFn(state: GameState) {
  return (x: number, y: number) =>
    state.ballInHand !== null &&
    isValidPlacement(state.balls, { x, y }, state.ballInHand);
}

/** State as seen from a candidate cue-ball placement (ball in hand). */
export function withCueAt(state: GameState, x: number, y: number): GameState {
  return {
    ...state,
    balls: state.balls.map((b) =>
      b.id === 0 ? { ...b, x, y, pocketed: false } : b,
    ),
  };
}
