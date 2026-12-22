import { model, Schema, Types } from 'mongoose';

/** Single document holding admin-configurable game economy settings. */
const settingsSchema = new Schema(
  {
    key: { type: String, default: 'global', unique: true },
    xp: { type: Schema.Types.Mixed, default: {} },
    ranks: {
      type: [{ name: String, minRating: Number, _id: false }],
      default: [],
    },
    updatedBy: { type: Types.ObjectId, ref: 'User', default: null },
  },
  { timestamps: true },
);
export const Settings = model('Settings', settingsSchema);

const seasonSchema = new Schema(
  {
    name: { type: String, required: true },
    number: { type: Number, required: true, unique: true },
    startsAt: { type: Date, default: Date.now },
    endsAt: { type: Date, default: null },
    active: { type: Boolean, default: true, index: true },
  },
  { timestamps: true },
);
export const Season = model('Season', seasonSchema);

/** Per-season statistics. Starting a new season simply creates new rows; old seasons stay intact. */
const seasonStatSchema = new Schema(
  {
    seasonId: { type: Types.ObjectId, ref: 'Season', required: true },
    userId: { type: Types.ObjectId, ref: 'User', required: true },
    username: { type: String, required: true },
    usernameLower: { type: String, required: true },
    rating: { type: Number, default: 1000 },
    ratingChange: { type: Number, default: 0 },
    xp: { type: Number, default: 0 },
    wins: { type: Number, default: 0 },
    losses: { type: Number, default: 0 },
    totalMatches: { type: Number, default: 0 },
    winRate: { type: Number, default: 0 },
    winStreak: { type: Number, default: 0 },
    highestWinStreak: { type: Number, default: 0 },
  },
  { timestamps: true },
);
seasonStatSchema.index({ seasonId: 1, userId: 1 }, { unique: true });
for (const f of [
  'rating',
  'wins',
  'xp',
  'highestWinStreak',
  'totalMatches',
  'winRate',
]) {
  seasonStatSchema.index({ seasonId: 1, [f]: -1 });
}
export const SeasonStat = model('SeasonStat', seasonStatSchema);
