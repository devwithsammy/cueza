export * from './ai/common';
export * from './ai/computer';
export * from './ai/evaluate';
export * from './ai/geometry';
export * from './ai/strategic';
export * from './eightball';
export * from './physics';
export * from './rng';
export * from './table';
export * from './types';

import {
  chooseComputerShot,
  COMPUTER_DIFFICULTIES,
  type BotDecision,
  type ComputerDifficulty,
} from './ai/computer';
import { AI_DIFFICULTIES, AIPlayer, type AIDifficulty } from './ai/strategic';
import type { GameState, Seat } from './eightball';
import type { Rng } from './rng';

export type BotKind = 'computer' | 'ai';
export type BotDifficulty = ComputerDifficulty | AIDifficulty;

export function isBotDifficulty(
  kind: BotKind,
  difficulty: string,
): difficulty is BotDifficulty {
  return kind === 'computer'
    ? (COMPUTER_DIFFICULTIES as string[]).includes(difficulty)
    : (AI_DIFFICULTIES as string[]).includes(difficulty);
}

/** Single entry point the server uses to ask any bot for its next shot. */
export async function chooseBotShot(
  kind: BotKind,
  difficulty: BotDifficulty,
  state: GameState,
  seat: Seat,
  rng: Rng,
): Promise<BotDecision> {
  if (kind === 'computer')
    return chooseComputerShot(
      state,
      seat,
      difficulty as ComputerDifficulty,
      rng,
    );
  return new AIPlayer(difficulty as AIDifficulty).chooseShot(state, seat, rng);
}

/** Relative strength of each bot level on the rating scale, used for XP scaling. */
export const BOT_STRENGTH: Record<BotDifficulty, number> = {
  easy: 700,
  medium: 950,
  hard: 1250,
  expert: 1550,
  beginner: 800,
  intermediate: 1050,
  advanced: 1350,
  professional: 1650,
  master: 1900,
};
