'use client';

import { create } from 'zustand';

/** Every turn starts at half power. */
export const DEFAULT_POWER = 0.5;
/** The softest shot a player can take. */
export const MIN_POWER = 0.02;

export const clampPower = (power: number) =>
  Math.max(MIN_POWER, Math.min(1, power));

/** The local player's shot being prepared. Nothing here is authoritative; it becomes a shot request. */
interface AimStore {
  angle: number;
  power: number;
  spin: { side: number; top: number };
  /** Cue-ball position while placing with ball in hand. */
  cueBall: { x: number; y: number } | null;
  placed: boolean;
  charging: boolean;
  set(patch: Partial<Omit<AimStore, 'set' | 'resetForTurn'>>): void;
  resetForTurn(): void;
}

export const useAim = create<AimStore>((set) => ({
  angle: 0,
  power: DEFAULT_POWER,
  spin: { side: 0, top: 0 },
  cueBall: null,
  placed: false,
  charging: false,
  set: (patch) => set(patch),
  resetForTurn: () =>
    set({
      power: DEFAULT_POWER,
      spin: { side: 0, top: 0 },
      cueBall: null,
      placed: false,
      charging: false,
    }),
}));
