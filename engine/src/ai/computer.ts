/**
 * The "computer" opponent: a classic rule-based player.
 *
 * It reasons like a club player using ghost-ball geometry: list every makeable
 * pot, rank them by cut angle and distance, and (from Medium up) sanity-check
 * the favourites with the physics engine. Higher levels add position play
 * (trying a few speed/spin variations and preferring the one that leaves a
 * good next shot) and, at Expert, safety play and multi-sample checks.
 *
 * Difficulty therefore changes *how much the bot thinks*, not only how
 * accurately it strokes the ball:
 *  - Easy: picks among its three best-looking pots, no checking, large stroke error.
 *  - Medium: takes the best-looking pot after a physics check (avoids obvious scratches).
 *  - Hard: tries speed and spin variations to control the cue ball for the next shot.
 *  - Expert: adds english, safety shots when nothing is on, and checks each option
 *    against several noisy executions before choosing.
 */
import { isValidPlacement, type GameState, type Seat } from '../eightball';
import type { Rng } from '../rng';
import type { ShotInput } from '../types';
import {
  breakShot,
  contactShots,
  safetyCandidates,
  toShotInput,
} from './common';
import {
  evaluateShot,
  perturb,
  positionValue,
  withCueAt,
  type ScoreWeights,
} from './evaluate';
import {
  directShots,
  placementCandidates,
  type CandidateShot,
} from './geometry';

export type ComputerDifficulty = 'easy' | 'medium' | 'hard' | 'expert';
export const COMPUTER_DIFFICULTIES: ComputerDifficulty[] = [
  'easy',
  'medium',
  'hard',
  'expert',
];

interface Profile {
  aimSigma: number;
  powerSigma: number;
  /** Choose randomly among this many of the best geometric shots (Easy only). */
  pickFromTop: number;
  /** How many top geometric shots to verify with the physics engine (0 = none). */
  verifyTop: number;
  speedVariants: number[];
  spinVariants: ShotInput['spin'][];
  weights: ScoreWeights;
  safety: boolean;
  samples: number;
  breakPower: number;
}

const PROFILES: Record<ComputerDifficulty, Profile> = {
  easy: {
    aimSigma: 0.02,
    powerSigma: 0.14,
    pickFromTop: 3,
    verifyTop: 0,
    speedVariants: [1],
    spinVariants: [{ side: 0, top: 0 }],
    weights: { position: 0, opponent: 0 },
    safety: false,
    samples: 0,
    breakPower: 0.7,
  },
  medium: {
    aimSigma: 0.0095,
    powerSigma: 0.08,
    pickFromTop: 1,
    verifyTop: 4,
    speedVariants: [1.1],
    spinVariants: [{ side: 0, top: 0 }],
    weights: { position: 0.2, opponent: 0 },
    safety: false,
    samples: 1,
    breakPower: 0.85,
  },
  hard: {
    aimSigma: 0.005,
    powerSigma: 0.045,
    pickFromTop: 1,
    verifyTop: 6,
    speedVariants: [1, 1.3, 1.7],
    spinVariants: [
      { side: 0, top: 0 },
      { side: 0, top: 0.5 },
      { side: 0, top: -0.55 },
    ],
    weights: { position: 1, opponent: 0.3 },
    safety: false,
    samples: 1,
    breakPower: 0.95,
  },
  expert: {
    aimSigma: 0.0028,
    powerSigma: 0.03,
    pickFromTop: 1,
    verifyTop: 7,
    speedVariants: [1, 1.3, 1.7],
    spinVariants: [
      { side: 0, top: 0 },
      { side: 0, top: 0.55 },
      { side: 0, top: -0.65 },
      { side: 0.45, top: 0 },
      { side: -0.45, top: 0 },
    ],
    weights: { position: 1, opponent: 0.8 },
    safety: true,
    samples: 3,
    breakPower: 1,
  },
};

export interface BotDecision {
  /** The shot the bot intended (no execution error). */
  planned: ShotInput;
  /** What it actually plays after execution error. */
  shot: ShotInput;
  reasoning: string;
}

export function chooseComputerShot(
  state: GameState,
  seat: Seat,
  difficulty: ComputerDifficulty,
  rng: Rng,
): BotDecision {
  const p = PROFILES[difficulty];
  if (state.isBreak) {
    const planned = breakShot(p.breakPower, (rng.next() - 0.5) * 200);
    return {
      planned,
      shot: perturb(planned, p.aimSigma / 2, p.powerSigma / 2, rng),
      reasoning: 'Break',
    };
  }

  let cueBall: { x: number; y: number } | undefined;
  let working = state;
  if (state.ballInHand) {
    cueBall = choosePlacement(state, seat, p);
    working = withCueAt(state, cueBall.x, cueBall.y);
  }
  const cue = working.balls.find((b) => b.id === 0)!;
  const pots = directShots(working, seat, cue.x, cue.y);

  let planned: ShotInput;
  let reasoning: string;
  if (pots.length > 0 && (pots[0].quality > 0.18 || !p.safety)) {
    if (p.verifyTop === 0) {
      const pick =
        pots[
          Math.min(
            pots.length - 1,
            rng.int(Math.min(p.pickFromTop, pots.length)),
          )
        ];
      planned = toShotInput(
        withSpeed(pick, p.speedVariants[0]),
        { side: 0, top: 0 },
        cueBall,
      );
      reasoning = `Pot the ${pick.targetId}`;
    } else {
      const best = bestByPhysics(
        state,
        seat,
        pots.slice(0, p.verifyTop),
        p,
        rng,
        cueBall,
      );
      planned = best.shot;
      reasoning = `Pot the ${best.candidate.targetId}${best.candidate.kind === 'direct' ? '' : ' (bank)'}`;
    }
  } else if (
    p.safety &&
    (pots.length > 0 ||
      safetyCandidates(working, seat, cue.x, cue.y).length > 0 ||
      contactShots(working, seat, cue.x, cue.y).length > 0)
  ) {
    const options = [
      ...pots.slice(0, 3),
      ...safetyCandidates(working, seat, cue.x, cue.y),
    ];
    const fallback = options.length
      ? options
      : contactShots(working, seat, cue.x, cue.y);
    const best = bestByPhysics(
      state,
      seat,
      fallback,
      { ...p, speedVariants: [1], spinVariants: [{ side: 0, top: 0 }] },
      rng,
      cueBall,
    );
    planned = best.shot;
    reasoning =
      best.candidate.kind === 'safety'
        ? 'Play safe'
        : `Pot the ${best.candidate.targetId}`;
  } else {
    const contacts = contactShots(working, seat, cue.x, cue.y);
    const pick = contacts.length ? contacts[rng.int(contacts.length)] : null;
    planned = pick
      ? toShotInput(pick, { side: 0, top: 0 }, cueBall)
      : {
          angle: rng.next() * Math.PI * 2,
          power: 0.5,
          spin: { side: 0, top: 0 },
          ...(cueBall ? { cueBall } : {}),
        };
    reasoning = 'Nothing on: just hit a ball';
  }

  const shot = perturb(planned, p.aimSigma, p.powerSigma, rng);
  if (cueBall) shot.cueBall = cueBall;
  return { planned, shot, reasoning };
}

function withSpeed(c: CandidateShot, factor: number): CandidateShot {
  return { ...c, power: Math.min(1, c.power * factor) };
}

function bestByPhysics(
  state: GameState,
  seat: Seat,
  candidates: CandidateShot[],
  p: Profile,
  rng: Rng,
  cueBall?: { x: number; y: number },
) {
  let best: {
    shot: ShotInput;
    score: number;
    candidate: CandidateShot;
  } | null = null;
  for (const c of candidates) {
    for (const factor of p.speedVariants) {
      for (const spin of p.spinVariants) {
        const shot = toShotInput(withSpeed(c, factor), spin, cueBall);
        let total = 0;
        const n = Math.max(1, p.samples);
        for (let i = 0; i < n; i++) {
          const trial =
            i === 0 ? shot : perturb(shot, p.aimSigma, p.powerSigma, rng);
          if (cueBall) trial.cueBall = cueBall;
          total += evaluateShot(state, seat, trial, p.weights);
        }
        const score = total / n + c.quality * 20;
        if (!best || score > best.score) best = { shot, score, candidate: c };
      }
    }
  }
  if (!best) {
    if (candidates.length === 0)
      throw new Error('bestByPhysics needs at least one candidate');
    const c = candidates[0];
    return {
      shot: toShotInput(c, { side: 0, top: 0 }, cueBall),
      score: 0,
      candidate: c,
    };
  }
  return best;
}

function choosePlacement(
  state: GameState,
  seat: Seat,
  p: Profile,
): { x: number; y: number } {
  const zone = state.ballInHand!;
  const valid = (x: number, y: number) =>
    isValidPlacement(state.balls, { x, y }, zone);
  const spots = placementCandidates(state, seat, valid);
  let best = spots[0] ?? findAnyValidSpot(valid);
  let bestScore = -Infinity;
  const limit = p.verifyTop === 0 ? 12 : spots.length;
  for (const s of spots.slice(0, limit)) {
    const score = positionValue(
      { ...withCueAt(state, s.x, s.y), ballInHand: null },
      seat,
    );
    if (score > bestScore) {
      bestScore = score;
      best = s;
    }
  }
  return best;
}

export function findAnyValidSpot(valid: (x: number, y: number) => boolean): {
  x: number;
  y: number;
} {
  for (let x = 300; x < 2400; x += 60) {
    for (let y = 200; y < 1100; y += 60) {
      if (valid(x, y)) return { x, y };
    }
  }
  return { x: 400, y: 635 };
}
