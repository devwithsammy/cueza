/**
 * The "AI" opponent: a search-based planner built from swappable parts.
 *
 *   ShotGenerator  -> proposes candidate shots (direct pots, banks, safeties, kicks)
 *   VariantPolicy  -> expands each candidate into speed / spin variations
 *   Evaluator      -> scores the table after a simulated shot (win/loss, run-out
 *                     chances for us, chances left for the opponent)
 *   SearchStrategy -> Monte Carlo search: each variation is simulated several
 *                     times with the bot's own execution error, so it learns
 *                     which shots are robust rather than merely possible.
 *                     The strongest level adds a second ply: for the best
 *                     options it plans and simulates its *next* shot too.
 *
 * Unlike the rule-based computer, every decision is grounded in simulated
 * outcomes, including pocketing probability (fraction of noisy samples that
 * keep the turn), cue-ball position and the opponent's reply.
 *
 * Search is cooperative: it yields to the event loop every few simulations,
 * so running it on the game server does not stall other matches.
 */
import {
  applyRules,
  isValidPlacement,
  otherSeat,
  type GameState,
  type Seat,
} from '../eightball';
import { simulateShot } from '../physics';
import type { Rng } from '../rng';
import type { ShotInput, Spin } from '../types';
import {
  breakShot,
  contactShots,
  safetyCandidates,
  toShotInput,
} from './common';
import { findAnyValidSpot, type BotDecision } from './computer';
import {
  perturb,
  positionValue,
  scoreOutcome,
  withCueAt,
  type ScoreWeights,
} from './evaluate';
import {
  bankShots,
  directShots,
  placementCandidates,
  type CandidateShot,
} from './geometry';

export type AIDifficulty =
  'beginner' | 'intermediate' | 'advanced' | 'professional' | 'master';
export const AI_DIFFICULTIES: AIDifficulty[] = [
  'beginner',
  'intermediate',
  'advanced',
  'professional',
  'master',
];

export interface SearchContext {
  state: GameState;
  seat: Seat;
  cueX: number;
  cueY: number;
}

export interface ShotGenerator {
  name: string;
  generate(ctx: SearchContext): CandidateShot[];
}

export const generators = {
  direct: {
    name: 'direct',
    generate: (c: SearchContext) =>
      directShots(c.state, c.seat, c.cueX, c.cueY),
  },
  bank: {
    name: 'bank',
    generate: (c: SearchContext) => bankShots(c.state, c.seat, c.cueX, c.cueY),
  },
  safety: {
    name: 'safety',
    generate: (c: SearchContext) =>
      safetyCandidates(c.state, c.seat, c.cueX, c.cueY),
  },
} satisfies Record<string, ShotGenerator>;

export interface AIProfile {
  generators: ShotGenerator[];
  maxCandidates: number;
  speeds: number[];
  spins: Spin[];
  samples: number;
  aimSigma: number;
  powerSigma: number;
  weights: ScoreWeights;
  lookahead: number;
  placementsToTry: number;
  breakPower: number;
}

const STRAIGHT: Spin = { side: 0, top: 0 };

export const AI_PROFILES: Record<AIDifficulty, AIProfile> = {
  beginner: {
    generators: [generators.direct],
    maxCandidates: 5,
    speeds: [1.15],
    spins: [STRAIGHT],
    samples: 1,
    aimSigma: 0.016,
    powerSigma: 0.1,
    weights: { position: 0, opponent: 0 },
    lookahead: 0,
    placementsToTry: 4,
    breakPower: 0.8,
  },
  intermediate: {
    generators: [generators.direct],
    maxCandidates: 8,
    speeds: [1, 1.35],
    spins: [STRAIGHT, { side: 0, top: -0.5 }],
    samples: 2,
    aimSigma: 0.0085,
    powerSigma: 0.065,
    weights: { position: 0.6, opponent: 0.2 },
    lookahead: 0,
    placementsToTry: 8,
    breakPower: 0.9,
  },
  advanced: {
    generators: [generators.direct, generators.bank, generators.safety],
    maxCandidates: 10,
    speeds: [1, 1.3, 1.7],
    spins: [STRAIGHT, { side: 0, top: 0.5 }, { side: 0, top: -0.6 }],
    samples: 3,
    aimSigma: 0.0048,
    powerSigma: 0.04,
    weights: { position: 1, opponent: 0.6 },
    lookahead: 0,
    placementsToTry: 12,
    breakPower: 0.97,
  },
  professional: {
    generators: [generators.direct, generators.bank, generators.safety],
    maxCandidates: 9,
    speeds: [1, 1.3, 1.7],
    spins: [
      STRAIGHT,
      { side: 0, top: 0.55 },
      { side: 0, top: -0.7 },
      { side: 0.45, top: 0 },
      { side: -0.45, top: 0 },
    ],
    samples: 3,
    aimSigma: 0.0027,
    powerSigma: 0.028,
    weights: { position: 1, opponent: 1 },
    lookahead: 0,
    placementsToTry: 16,
    breakPower: 1,
  },
  master: {
    generators: [generators.direct, generators.bank, generators.safety],
    maxCandidates: 10,
    speeds: [1, 1.35, 1.8],
    spins: [
      STRAIGHT,
      { side: 0, top: 0.55 },
      { side: 0, top: -0.75 },
      { side: 0.5, top: 0.2 },
      { side: -0.5, top: 0.2 },
    ],
    samples: 4,
    aimSigma: 0.0016,
    powerSigma: 0.02,
    weights: { position: 1.1, opponent: 1.1 },
    lookahead: 3,
    placementsToTry: 20,
    breakPower: 1,
  },
};

const yieldToLoop = () =>
  new Promise<void>((resolve) => setTimeout(resolve, 0));

interface Scored {
  shot: ShotInput;
  candidate: CandidateShot;
  score: number;
  makeRate: number;
}

export class AIPlayer {
  private sims = 0;

  constructor(
    readonly difficulty: AIDifficulty,
    private readonly profile: AIProfile = AI_PROFILES[difficulty],
    private readonly yieldEvery = 30,
  ) {}

  private async tick() {
    this.sims++;
    if (this.sims % this.yieldEvery === 0) await yieldToLoop();
  }

  async chooseShot(
    state: GameState,
    seat: Seat,
    rng: Rng,
  ): Promise<BotDecision> {
    const p = this.profile;
    if (state.isBreak) {
      const planned = breakShot(p.breakPower, (rng.next() - 0.5) * 160);
      return {
        planned,
        shot: perturb(planned, p.aimSigma / 2, p.powerSigma / 2, rng),
        reasoning: 'Break',
      };
    }

    let cueBall: { x: number; y: number } | undefined;
    if (state.ballInHand) cueBall = await this.choosePlacement(state, seat);
    const working = cueBall ? withCueAt(state, cueBall.x, cueBall.y) : state;
    const cue = working.balls.find((b) => b.id === 0)!;
    const ctx: SearchContext = {
      state: working,
      seat,
      cueX: cue.x,
      cueY: cue.y,
    };

    let candidates = this.generate(ctx);
    if (candidates.length === 0)
      candidates = contactShots(working, seat, cue.x, cue.y);
    if (candidates.length === 0) {
      const planned: ShotInput = {
        angle: rng.next() * Math.PI * 2,
        power: 0.5,
        spin: STRAIGHT,
        ...(cueBall ? { cueBall } : {}),
      };
      return {
        planned,
        shot: perturb(planned, p.aimSigma, p.powerSigma, rng),
        reasoning: 'No legal contact found',
      };
    }

    const ranked = await this.search(state, seat, candidates, rng, cueBall);
    let choice = ranked[0];
    if (p.lookahead > 0)
      choice = await this.lookahead(
        state,
        seat,
        ranked.slice(0, p.lookahead),
        rng,
        cueBall,
      );

    const shot = perturb(choice.shot, p.aimSigma, p.powerSigma, rng);
    if (cueBall) shot.cueBall = cueBall;
    const pct = Math.round(choice.makeRate * 100);
    const reasoning =
      choice.candidate.kind === 'safety'
        ? 'Safety: leave the opponent nothing'
        : `${choice.candidate.kind === 'bank' ? 'Bank' : 'Pot'} the ${choice.candidate.targetId} (${pct}% in simulation)`;
    return { planned: choice.shot, shot, reasoning };
  }

  private generate(ctx: SearchContext): CandidateShot[] {
    const p = this.profile;
    const pots: CandidateShot[] = [];
    const safeties: CandidateShot[] = [];
    for (const g of p.generators) {
      for (const c of g.generate(ctx))
        (c.kind === 'safety' ? safeties : pots).push(c);
    }
    pots.sort((a, b) => b.quality - a.quality);
    // Keep the best pots; add a handful of safeties so the search can compare.
    return [
      ...pots.slice(0, p.maxCandidates),
      ...safeties.slice(0, Math.max(0, p.maxCandidates - pots.length) + 4),
    ];
  }

  private async search(
    state: GameState,
    seat: Seat,
    candidates: CandidateShot[],
    rng: Rng,
    cueBall?: { x: number; y: number },
  ): Promise<Scored[]> {
    const p = this.profile;
    const results: Scored[] = [];
    for (const c of candidates) {
      const speeds = c.kind === 'safety' ? [1] : p.speeds;
      const spins = c.kind === 'safety' ? [STRAIGHT] : p.spins;
      for (const factor of speeds) {
        for (const spin of spins) {
          const shot = toShotInput(
            { ...c, power: Math.min(1, c.power * factor) },
            spin,
            cueBall,
          );
          let total = 0;
          let kept = 0;
          for (let i = 0; i < p.samples; i++) {
            const trial = perturb(shot, p.aimSigma, p.powerSigma, rng);
            if (cueBall) trial.cueBall = cueBall;
            const sim = simulateShot(state.balls, trial);
            const { state: next, outcome } = applyRules(
              state,
              seat,
              trial,
              sim,
            );
            total += scoreOutcome(next, seat, outcome, p.weights);
            if (outcome.continuesTurn || next.winner === seat) kept++;
            await this.tick();
          }
          results.push({
            shot,
            candidate: c,
            score: total / p.samples,
            makeRate: kept / p.samples,
          });
        }
      }
    }
    return results.sort((a, b) => b.score - a.score);
  }

  /** Second ply: from the expected result of each top option, plan and simulate the next shot as well. */
  private async lookahead(
    state: GameState,
    seat: Seat,
    options: Scored[],
    rng: Rng,
    cueBall?: { x: number; y: number },
  ): Promise<Scored> {
    let best = options[0];
    let bestValue = -Infinity;
    for (const o of options) {
      const shot = cueBall ? { ...o.shot, cueBall } : o.shot;
      const sim = simulateShot(state.balls, shot);
      const { state: next, outcome } = applyRules(state, seat, shot, sim);
      await this.tick();
      let followUp = 0;
      if (next.winner === null && outcome.continuesTurn) {
        const cue = next.balls.find((b) => b.id === 0)!;
        const pots = directShots(next, seat, cue.x, cue.y).slice(0, 3);
        for (const c of pots) {
          const s2 = toShotInput(c);
          const sim2 = simulateShot(next.balls, s2);
          const r2 = applyRules(next, seat, s2, sim2);
          followUp = Math.max(
            followUp,
            scoreOutcome(r2.state, seat, r2.outcome, this.profile.weights),
          );
          await this.tick();
        }
      } else if (next.winner === null) {
        followUp = -90 * positionValue(next, otherSeat(seat));
      }
      const value = o.score + 0.35 * followUp;
      if (value > bestValue) {
        bestValue = value;
        best = o;
      }
    }
    return best;
  }

  private async choosePlacement(
    state: GameState,
    seat: Seat,
  ): Promise<{ x: number; y: number }> {
    const zone = state.ballInHand!;
    const valid = (x: number, y: number) =>
      isValidPlacement(state.balls, { x, y }, zone);
    const spots = placementCandidates(state, seat, valid);
    if (spots.length === 0) return findAnyValidSpot(valid);
    // Rank spots by the geometry of the best shot from there, then keep the top few.
    const scored = spots
      .map((s) => ({
        s,
        v: positionValue(
          { ...withCueAt(state, s.x, s.y), ballInHand: null },
          seat,
        ),
      }))
      .sort((a, b) => b.v - a.v);
    await this.tick();
    return scored.slice(0, this.profile.placementsToTry)[0].s;
  }
}
