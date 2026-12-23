import {
  model,
  Schema,
  Types,
  type HydratedDocument,
  type InferSchemaType,
} from 'mongoose';

const userSchema = new Schema(
  {
    username: {
      type: String,
      required: true,
      trim: true,
      minlength: 3,
      maxlength: 20,
    },
    /** Lower-cased copy used for the case-insensitive unique index and search. */
    usernameLower: { type: String, required: true, unique: true },
    email: {
      type: String,
      required: true,
      unique: true,
      lowercase: true,
      trim: true,
    },
    passwordHash: { type: String, required: true, select: false },
    avatar: { type: String, default: null },
    emailVerified: { type: Boolean, default: false },
    status: {
      type: String,
      enum: ['active', 'suspended'],
      default: 'active',
      index: true,
    },
    suspendedReason: { type: String, default: null },
    role: { type: String, enum: ['user', 'admin'], default: 'user' },
    /** Raised to invalidate every access token issued so far (see logoutAll). */
    tokenVersion: { type: Number, default: 0 },
    emailVerifyTokenHash: { type: String, default: null, select: false },
    emailVerifyExpires: { type: Date, default: null, select: false },
    passwordResetTokenHash: { type: String, default: null, select: false },
    passwordResetExpires: { type: Date, default: null, select: false },
  },
  { timestamps: true },
);
userSchema.index({ emailVerifyTokenHash: 1 }, { sparse: true });
userSchema.index({ passwordResetTokenHash: 1 }, { sparse: true });

export type UserDoc = HydratedDocument<InferSchemaType<typeof userSchema>>;
export const User = model('User', userSchema);

/** Refresh-token sessions. Tokens are stored only as SHA-256 hashes. */
const sessionSchema = new Schema(
  {
    userId: { type: Types.ObjectId, ref: 'User', required: true, index: true },
    /** All refresh tokens descended from one login share a family; reuse of a rotated token revokes the family. */
    family: { type: String, required: true, index: true },
    tokenHash: { type: String, required: true, unique: true },
    replacedBy: { type: String, default: null },
    revokedAt: { type: Date, default: null },
    expiresAt: { type: Date, required: true },
    userAgent: { type: String, default: '' },
    ip: { type: String, default: '' },
    lastUsedAt: { type: Date, default: Date.now },
  },
  { timestamps: true },
);
sessionSchema.index({ expiresAt: 1 }, { expireAfterSeconds: 0 });
export const Session = model('Session', sessionSchema);

const dailySchema = new Schema(
  {
    day: { type: String, default: '' },
    matches: { type: Number, default: 0 },
    wins: { type: Number, default: 0 },
    claimed: { type: [String], default: [] },
  },
  { _id: false },
);

const profileSchema = new Schema(
  {
    userId: { type: Types.ObjectId, ref: 'User', required: true, unique: true },
    username: { type: String, required: true },
    usernameLower: { type: String, required: true, index: true },
    displayName: { type: String, required: true, maxlength: 32 },
    avatar: { type: String, default: null },
    xp: { type: Number, default: 0, min: 0 },
    level: { type: Number, default: 1 },
    rating: { type: Number, default: 1000 },
    /** Reserved for a future move to Glicko-2. */
    ratingDeviation: { type: Number, default: 350 },
    ratedMatches: { type: Number, default: 0 },
    rank: { type: String, default: 'Rookie' },
    wins: { type: Number, default: 0 },
    losses: { type: Number, default: 0 },
    totalMatches: { type: Number, default: 0 },
    winRate: { type: Number, default: 0 },
    winStreak: { type: Number, default: 0 },
    highestWinStreak: { type: Number, default: 0 },
    preferredMode: {
      type: String,
      enum: ['online', 'computer', 'ai'],
      default: 'online',
    },
    modeCounts: {
      online: { type: Number, default: 0 },
      computer: { type: Number, default: 0 },
      ai: { type: Number, default: 0 },
    },
    stats: {
      shots: { type: Number, default: 0 },
      ballsPocketed: { type: Number, default: 0 },
      fouls: { type: Number, default: 0 },
      breakAndRuns: { type: Number, default: 0 },
    },
    settings: {
      sound: { type: Boolean, default: true },
      aimGuide: { type: Boolean, default: true },
      allowInvites: {
        type: String,
        enum: ['everyone', 'friends', 'nobody'],
        default: 'friends',
      },
    },
    daily: { type: dailySchema, default: () => ({}) },
    /** Ids of matches already applied to this profile: makes reward application idempotent. */
    appliedMatchIds: { type: [String], default: [], select: false },
  },
  { timestamps: true },
);
profileSchema.index({ rating: -1 });
profileSchema.index({ wins: -1 });
profileSchema.index({ xp: -1 });
profileSchema.index({ highestWinStreak: -1 });
profileSchema.index({ totalMatches: -1 });
profileSchema.index({ winRate: -1, totalMatches: -1 });

export const PlayerProfile = model('PlayerProfile', profileSchema);
export type ProfileDoc = HydratedDocument<
  InferSchemaType<typeof profileSchema>
>;
