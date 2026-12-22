import { describe, expect, it } from 'vitest';
import {
  AI_DIFFICULTIES,
  chooseBotShot,
  COMPUTER_DIFFICULTIES,
  createGame,
  createRng,
  directShots,
  playShot,
  validateShot,
  type BotDifficulty,
  type BotKind,
  type GameState,
} from '../src';

async function playOut(
  a: [BotKind, BotDifficulty],
  b: [BotKind, BotDifficulty],
  seed: number,
) {
  let state: GameState = createGame(seed, (seed % 2) as 0 | 1);
  const rng = createRng(seed * 31 + 7);
  let shots = 0;
  while (state.winner === null && shots < 160) {
    const [kind, diff] = state.turn === 0 ? a : b;
    const { shot } = await chooseBotShot(kind, diff, state, state.turn, rng);
    expect(validateShot(state, state.turn, shot)).toBeNull();
    state = playShot(state, state.turn, shot).state;
    shots++;
  }
  return { state, shots };
}

describe('bots', () => {
  it('every computer difficulty produces only legal shot requests through a whole game', async () => {
    for (const d of COMPUTER_DIFFICULTIES) {
      const { state } = await playOut(['computer', d], ['computer', d], 3);
      expect(state.winner).not.toBeNull();
    }
  }, 60_000);

  it('every AI difficulty produces only legal shot requests', async () => {
    for (const d of AI_DIFFICULTIES) {
      const { state } = await playOut(['ai', d], ['computer', 'medium'], 4);
      expect(state.winner).not.toBeNull();
    }
  }, 120_000);

  it('chooses the obvious straight-in shot over a hard cut', () => {
    const state: GameState = {
      ...createGame(1),
      isBreak: false,
      ballInHand: null,
      groups: ['solids', 'stripes'],
      balls: [
        { id: 0, x: 700, y: 700, pocketed: false },
        { id: 1, x: 400, y: 400, pocketed: false },
        { id: 2, x: 1900, y: 1000, pocketed: false },
        { id: 8, x: 1270, y: 200, pocketed: false },
        ...[3, 4, 5, 6, 7, 9, 10, 11, 12, 13, 14, 15].map((id) => ({
          id,
          x: 0,
          y: 0,
          pocketed: true,
        })),
      ],
    };
    const shots = directShots(state, 0, 700, 700);
    expect(shots[0].targetId).toBe(1);
    expect(shots[0].cut).toBeLessThan(0.05);
  });

  it('stronger difficulties win more often (fixed seeds)', async () => {
    let strongWins = 0;
    for (let seed = 1; seed <= 4; seed++) {
      const { state } = await playOut(
        ['computer', 'easy'],
        ['ai', 'advanced'],
        seed,
      );
      if (state.winner === 1) strongWins++;
    }
    expect(strongWins).toBeGreaterThanOrEqual(3);
  }, 120_000);
});

describe('bot fallbacks', () => {
  it('still produces a valid shot when nothing can be hit directly (snookered)', async () => {
    // Cue ball boxed in by opponent balls: no pot, no safety, no clear line to any legal ball.
    const R = 28.575 * 2 + 1;
    const cx = 1270;
    const cy = 635;
    const ring = [9, 10, 11, 12, 13, 14, 15, 8].map((id, i) => {
      const a = (i / 8) * Math.PI * 2;
      return {
        id,
        x: cx + Math.cos(a) * R,
        y: cy + Math.sin(a) * R,
        pocketed: false,
      };
    });
    const state: GameState = {
      ...createGame(1),
      isBreak: false,
      ballInHand: null,
      groups: ['solids', 'stripes'],
      balls: [
        { id: 0, x: cx, y: cy, pocketed: false },
        { id: 1, x: 200, y: 200, pocketed: false },
        ...ring,
        ...[2, 3, 4, 5, 6, 7].map((id) => ({ id, x: 0, y: 0, pocketed: true })),
      ],
    };
    for (const kind of ['computer', 'ai'] as const) {
      for (const d of kind === 'computer'
        ? ['easy', 'expert']
        : ['beginner', 'master']) {
        const { shot } = await chooseBotShot(
          kind,
          d as BotDifficulty,
          state,
          0,
          createRng(1),
        );
        expect(validateShot(state, 0, shot)).toBeNull();
      }
    }
  }, 60_000);
});
