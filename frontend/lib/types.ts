import type {
  BallGroup,
  GameState,
  Seat,
  ShotInput,
  ShotOutcome,
  Trajectory,
} from '@tamatsuki/engine';

export interface User {
  id: string;
  username: string;
  email: string;
  avatar: string | null;
  emailVerified: boolean;
  role: 'user' | 'admin';
  createdAt: string;
}

export interface Profile {
  userId: string;
  username: string;
  displayName: string;
  avatar: string | null;
  xp: number;
  level: number;
  levelFloorXp: number;
  nextLevelXp: number;
  rating: number;
  rank: string;
  wins: number;
  losses: number;
  totalMatches: number;
  winRate: number;
  winStreak: number;
  highestWinStreak: number;
  preferredMode: 'online' | 'computer' | 'ai';
  modeCounts?: Record<string, number>;
  stats?: { shots: number; ballsPocketed: number; fouls: number };
  daily?: { day: string; matches: number; wins: number; claimed: string[] };
  createdAt: string;
}

export interface PlayerSettings {
  sound: boolean;
  aimGuide: boolean;
  allowInvites: 'everyone' | 'friends' | 'nobody';
}

export type RoomStatus =
  | 'WAITING'
  | 'MATCHED'
  | 'READY'
  | 'PLAYING'
  | 'COMPLETED'
  | 'CANCELLED'
  | 'ABANDONED';

export interface RoomPlayer {
  seat: Seat;
  kind: 'human' | 'computer' | 'ai';
  userId: string | null;
  username: string;
  displayName: string;
  avatar: string | null;
  rating: number;
  rank: string;
  level: number;
  difficulty: string | null;
  ready: boolean;
  connected: boolean;
  disconnectedAt: number | null;
}

export interface RoomResult {
  winnerSeat: Seat | null;
  reason: string;
  abandonedBy: Seat | null;
  counted: boolean;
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
}

export interface Room {
  id: string;
  code: string;
  visibility: 'public' | 'private' | 'matchmaking' | 'solo';
  mode: 'online' | 'computer' | 'ai';
  queue: string;
  ranked: boolean;
  status: RoomStatus;
  hostId: string | null;
  players: RoomPlayer[];
  createdAt: number;
  seq: number;
  game: GameState | null;
  matchId: string | null;
  readyDeadline: number | null;
  turnReadyAt: number | null;
  shotDeadline: number | null;
  shotClockSeconds: number;
  rematchVotes: string[];
  rematchRoomId: string | null;
  result: RoomResult | null;
  stats: {
    shots: [number, number];
    pocketed: [number, number];
    fouls: [number, number];
  };
}

export interface ShotEvent {
  roomId: string;
  seq: number;
  shooter: Seat;
  shot: ShotInput;
  trajectory: Trajectory;
  ballIds: number[];
  pocketed: { ballId: number; pocketId: number; t: number }[];
  outcome: ShotOutcome;
  game: GameState;
  turnReadyAt: number;
}

export interface ChatMessage {
  id: string;
  roomId: string;
  userId: string;
  username: string;
  text: string;
  at: number;
}

export interface MatchSummary {
  id: string;
  gameMode: 'online' | 'computer' | 'ai';
  queue: string;
  ranked: boolean;
  difficulty: string | null;
  status: string;
  result: string | null;
  winnerSeat: number | null;
  counted: boolean;
  shotCount: number;
  startedAt: string;
  completedAt: string | null;
  players: {
    seat: number;
    kind: string;
    userId: string | null;
    username: string;
    difficulty: string | null;
    ratingBefore: number | null;
    ratingAfter: number | null;
    ratingChange: number;
    xpEarned: number;
    xpBreakdown: { label: string; amount: number }[];
    shots: number;
    ballsPocketed: number;
    fouls: number;
  }[];
  mySeat: number | null;
  won: boolean | null;
}

export interface PlayerCard {
  userId: string;
  username: string;
  displayName: string;
  avatar: string | null;
  rating: number;
  rank: string;
  level: number;
  online?: boolean;
}

export type { BallGroup, GameState, Seat, ShotInput };
