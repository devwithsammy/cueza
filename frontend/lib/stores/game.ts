'use client';

import { createPlayback, type Playback } from '@/game/animator';
import type { Seat, ShotOutcome } from '@tamatsuki/engine';
import { create } from 'zustand';
import type { ChatMessage, Room, RoomResult, ShotEvent } from '../types';

export interface Toast {
  id: number;
  text: string;
  tone: 'info' | 'foul' | 'good';
}

interface GameStore {
  room: Room | null;
  /** Highest sequence number applied locally. A jump means we missed events and must resync. */
  seq: number;
  playback: Playback | null;
  /** Authoritative state to show once the current animation finishes. */
  pendingRoom: Room | null;
  opponentAim: {
    angle: number;
    power: number;
    cueBall?: { x: number; y: number };
    at: number;
  } | null;
  chat: ChatMessage[];
  toasts: Toast[];
  botThinking: string | null;
  result: {
    winnerSeat: Seat | null;
    reason: string;
    result: RoomResult | null;
    pending: boolean;
  } | null;
  rematchRoomId: string | null;
  lastOutcome: ShotOutcome | null;

  reset(): void;
  setRoom(room: Room, chat?: ChatMessage[]): void;
  applyShot(event: ShotEvent): 'applied' | 'stale' | 'gap';
  finishPlayback(): void;
  patchRoom(patch: Partial<Room>): void;
  pushChat(m: ChatMessage): void;
  toast(text: string, tone?: Toast['tone']): void;
  dismissToast(id: number): void;
}

let toastId = 0;

export const useGame = create<GameStore>((set, get) => ({
  room: null,
  seq: 0,
  playback: null,
  pendingRoom: null,
  opponentAim: null,
  chat: [],
  toasts: [],
  botThinking: null,
  result: null,
  rematchRoomId: null,
  lastOutcome: null,

  reset() {
    set({
      room: null,
      seq: 0,
      playback: null,
      pendingRoom: null,
      opponentAim: null,
      chat: [],
      toasts: [],
      botThinking: null,
      result: null,
      rematchRoomId: null,
      lastOutcome: null,
    });
  },

  setRoom(room, chat) {
    const playing = get().playback;
    // Never yank the table mid-animation; queue the new state instead.
    if (playing && room.seq === get().seq) {
      set({ pendingRoom: room, ...(chat ? { chat } : {}) });
      return;
    }
    set({
      room,
      seq: room.seq,
      playback: null,
      pendingRoom: null,
      rematchRoomId: room.rematchRoomId,
      ...(chat ? { chat } : {}),
      ...(room.result && !get().result
        ? {
            result: {
              winnerSeat: room.result.winnerSeat,
              reason: room.result.reason,
              result: room.result,
              pending: false,
            },
          }
        : {}),
    });
  },

  applyShot(event) {
    const { room, seq } = get();
    if (!room || event.roomId !== room.id) return 'stale';
    if (event.seq <= seq) return 'stale';
    if (event.seq > seq + 1) return 'gap';
    const next: Room = {
      ...room,
      seq: event.seq,
      game: event.game,
      turnReadyAt: event.turnReadyAt,
    };
    set({
      seq: event.seq,
      playback: createPlayback(
        event.trajectory,
        event.ballIds,
        event.pocketed,
        performance.now(),
      ),
      pendingRoom: next,
      opponentAim: null,
      botThinking: null,
      lastOutcome: event.outcome,
    });
    return 'applied';
  },

  finishPlayback() {
    const { pendingRoom, room } = get();
    set({ playback: null, room: pendingRoom ?? room, pendingRoom: null });
  },

  patchRoom(patch) {
    const { room, pendingRoom } = get();
    if (pendingRoom) set({ pendingRoom: { ...pendingRoom, ...patch } });
    else if (room) set({ room: { ...room, ...patch } });
  },

  pushChat(m) {
    if (get().chat.some((c) => c.id === m.id)) return;
    set({ chat: [...get().chat, m].slice(-80) });
  },

  toast(text, tone = 'info') {
    const id = ++toastId;
    set({ toasts: [...get().toasts, { id, text, tone }].slice(-3) });
    setTimeout(() => get().dismissToast(id), 3200);
  },

  dismissToast(id) {
    set({ toasts: get().toasts.filter((t) => t.id !== id) });
  },
}));
