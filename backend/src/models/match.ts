import { model, Schema, Types } from 'mongoose';

const participantSchema = new Schema(
  {
    seat: { type: Number, required: true },
    kind: { type: String, enum: ['human', 'computer', 'ai'], required: true },
    userId: { type: Types.ObjectId, ref: 'User', default: null },
    username: { type: String, required: true },
    difficulty: { type: String, default: null },
    ratingBefore: { type: Number, default: null },
    ratingAfter: { type: Number, default: null },
    ratingChange: { type: Number, default: 0 },
    xpEarned: { type: Number, default: 0 },
    xpBreakdown: {
      type: [{ label: String, amount: Number, _id: false }],
      default: [],
    },
    rankAfter: { type: String, default: null },
    levelAfter: { type: Number, default: null },
    shots: { type: Number, default: 0 },
    ballsPocketed: { type: Number, default: 0 },
    fouls: { type: Number, default: 0 },
  },
  { _id: false },
);

const matchSchema = new Schema(
  {
    roomId: { type: String, required: true, unique: true },
    gameMode: {
      type: String,
      enum: ['online', 'computer', 'ai'],
      required: true,
    },
    queue: {
      type: String,
      enum: ['ranked', 'casual', 'public', 'private', 'solo'],
      required: true,
    },
    ranked: { type: Boolean, default: false },
    difficulty: { type: String, default: null },
    status: {
      type: String,
      enum: ['PLAYING', 'COMPLETED', 'ABANDONED', 'VOID'],
      default: 'PLAYING',
      index: true,
    },
    players: { type: [participantSchema], required: true },
    /** User ids of the human players, for history queries. */
    userIds: { type: [Types.ObjectId], index: true },
    /** Sorted pair key of two humans ("a:b"), used to detect farming between the same accounts. */
    pairKey: { type: String, default: null, index: true },
    seasonId: { type: Types.ObjectId, ref: 'Season', default: null },
    winnerSeat: { type: Number, default: null },
    winner: { type: Types.ObjectId, ref: 'User', default: null },
    loser: { type: Types.ObjectId, ref: 'User', default: null },
    result: { type: String, default: null },
    abandonedBy: { type: Number, default: null },
    counted: { type: Boolean, default: true },
    shotCount: { type: Number, default: 0 },
    /** Set once by the atomic claim that finalises the match. */
    resultProcessed: { type: Boolean, default: false },
    /** Set once every profile has received its rewards (crash recovery re-applies if false). */
    rewardsApplied: { type: Boolean, default: false },
    startedAt: { type: Date, default: Date.now },
    completedAt: { type: Date, default: null },
  },
  { timestamps: true },
);
matchSchema.index({ userIds: 1, completedAt: -1 });
matchSchema.index({ pairKey: 1, completedAt: -1 });
matchSchema.index({ resultProcessed: 1, rewardsApplied: 1 });

export const Match = model('Match', matchSchema);

/** Suspicious activity log for the admin area. */
const integrityFlagSchema = new Schema(
  {
    userId: { type: Types.ObjectId, ref: 'User', default: null, index: true },
    matchId: { type: Types.ObjectId, ref: 'Match', default: null },
    roomId: { type: String, default: null },
    type: { type: String, required: true },
    details: { type: Schema.Types.Mixed, default: {} },
    reviewed: { type: Boolean, default: false },
  },
  { timestamps: true },
);
export const IntegrityFlag = model('IntegrityFlag', integrityFlagSchema);
