import type { BotDifficulty, GameState, Seat } from '@tamatsuki/engine';

/**
 * Room lifecycle:
 *
 *   WAITING ──join──▶ MATCHED ──both ready──▶ READY ──▶ PLAYING ──▶ COMPLETED
 *      │                 │                                 │
 *      └─ host leaves / ─┴─ ready timeout ─▶ CANCELLED      └─ player gone past the
 *         room expires                                        reconnect grace ─▶ ABANDONED
 *
 * READY is a short transitional state while the match record is created.
 */
export type RoomStatus =
  | 'WAITING'
  | 'MATCHED'
  | 'READY'
  | 'PLAYING'
  | 'COMPLETED'
  | 'CANCELLED'
  | 'ABANDONED';
export type RoomVisibility = 'public' | 'private' | 'matchmaking' | 'solo';
export type GameMode = 'online' | 'computer' | 'ai';
export type SeatKind = 'human' | 'computer' | 'ai';

export interface PlayerCard {
  userId: string;
  username: string;
  displayName: string;
  avatar: string | null;
  rating: number;
  rank: string;
  level: number;
}

export interface RoomPlayer {
  seat: Seat;
  kind: SeatKind;
  userId: string | null;
  username: string;
  displayName: string;
  avatar: string | null;
  rating: number;
  rank: string;
  level: number;
  difficulty: BotDifficulty | null;
  ready: boolean;
  connected: boolean;
  disconnectedAt: number | null;
}

export interface RoomResult {
  winnerSeat: Seat | null;
  reason: string;
  abandonedBy: Seat | null;
  players: {
    seat: Seat;
    ratingBefore: number | null;
    ratingAfter: number | null;
    ratingChange: number;
    xpEarned: number;
    xpBreakdown: { label: string; amount: number }[];
    rankAfter: string | null;
    levelAfter: number | null;
  }[];
  counted: boolean;
}

export interface Room {
  id: string;
  code: string;
  visibility: RoomVisibility;
  mode: GameMode;
  queue: 'ranked' | 'casual' | 'public' | 'private' | 'solo';
  ranked: boolean;
  status: RoomStatus;
  hostId: string | null;
  players: RoomPlayer[];
  createdAt: number;
  updatedAt: number;
  seed: number;
  /** Version of the game state; every accepted change increments it. */
  seq: number;
  game: GameState | null;
  matchId: string | null;
  readyDeadline: number | null;
  /** Shots are refused until the previous shot has finished animating on every client. */
  turnReadyAt: number | null;
  shotDeadline: number | null;
  shotClockSeconds: number;
  /** Recently processed shot ids, so a retried request is answered instead of replayed. */
  processedShots: { id: string; seq: number }[];
  rematchVotes: string[];
  rematchRoomId: string | null;
  result: RoomResult | null;
  stats: {
    shots: [number, number];
    pocketed: [number, number];
    fouls: [number, number];
  };
  /** Shot-clock expiries in a row per seat; three in a row forfeits (AFK protection). */
  consecutiveTimeouts: [number, number];
}

/** What the clients see. Seeds and reconnect tokens never leave the server. */
export function publicRoom(room: Room) {
  const { seed: _seed, processedShots: _p, ...rest } = room;
  return rest;
}
export type PublicRoom = ReturnType<typeof publicRoom>;

export interface MatchStartInfo {
  matchId: string;
}

export interface FinalizeInput {
  room: Room;
  winnerSeat: Seat | null;
  reason: string;
  abandonedBy: Seat | null;
}

/**
 * Persistence boundary for match records and rewards. The real implementation
 * lives in results.service.ts (MongoDB); tests can swap in a fake.
 */
export interface MatchGateway {
  loadPlayer(userId: string): Promise<PlayerCard | null>;
  createMatch(room: Room): Promise<MatchStartInfo>;
  /** Must be idempotent: calling it twice for the same room returns the first result. */
  finalize(input: FinalizeInput): Promise<RoomResult>;
  flag(
    userId: string | null,
    roomId: string,
    type: string,
    details: Record<string, unknown>,
  ): Promise<void>;
  isBlocked(a: string, b: string): Promise<boolean>;
  areFriends(a: string, b: string): Promise<boolean>;
}
