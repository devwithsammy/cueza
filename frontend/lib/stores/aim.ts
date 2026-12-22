'use client';

import { create } from 'zustand';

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
  power: 0,
  spin: { side: 0, top: 0 },
  cueBall: null,
  placed: false,
  charging: false,
  set: (patch) => set(patch),
  resetForTurn: () =>
    set({
      power: 0,
      spin: { side: 0, top: 0 },
      cueBall: null,
      placed: false,
      charging: false,
    }),
}));
