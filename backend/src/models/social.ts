import { model, Schema, Types } from 'mongoose';

const friendshipSchema = new Schema(
  {
    requesterId: {
      type: Types.ObjectId,
      ref: 'User',
      required: true,
      index: true,
    },
    recipientId: {
      type: Types.ObjectId,
      ref: 'User',
      required: true,
      index: true,
    },
    /** Sorted "a:b" key so a pair can only ever have one friendship document. */
    pairKey: { type: String, required: true, unique: true },
    status: { type: String, enum: ['pending', 'accepted'], default: 'pending' },
  },
  { timestamps: true },
);
export const Friendship = model('Friendship', friendshipSchema);

const blockSchema = new Schema(
  {
    blockerId: { type: Types.ObjectId, ref: 'User', required: true },
    blockedId: { type: Types.ObjectId, ref: 'User', required: true },
  },
  { timestamps: true },
);
blockSchema.index({ blockerId: 1, blockedId: 1 }, { unique: true });
blockSchema.index({ blockedId: 1 });
export const Block = model('Block', blockSchema);

const reportSchema = new Schema(
  {
    reporterId: {
      type: Types.ObjectId,
      ref: 'User',
      required: true,
      index: true,
    },
    reportedId: {
      type: Types.ObjectId,
      ref: 'User',
      required: true,
      index: true,
    },
    matchId: { type: Types.ObjectId, ref: 'Match', default: null },
    reason: {
      type: String,
      enum: ['cheating', 'abuse', 'spam', 'name', 'other'],
      required: true,
    },
    details: { type: String, maxlength: 1000, default: '' },
    status: {
      type: String,
      enum: ['open', 'actioned', 'dismissed'],
      default: 'open',
      index: true,
    },
    resolvedBy: { type: Types.ObjectId, ref: 'User', default: null },
    resolution: { type: String, default: null },
  },
  { timestamps: true },
);
export const Report = model('Report', reportSchema);

const notificationSchema = new Schema(
  {
    userId: { type: Types.ObjectId, ref: 'User', required: true },
    type: {
      type: String,
      enum: ['friend-request', 'friend-accepted', 'match-invite', 'system'],
      required: true,
    },
    data: { type: Schema.Types.Mixed, default: {} },
    read: { type: Boolean, default: false },
  },
  { timestamps: true },
);
notificationSchema.index({ userId: 1, createdAt: -1 });
notificationSchema.index(
  { createdAt: 1 },
  { expireAfterSeconds: 60 * 60 * 24 * 30 },
);
export const Notification = model('Notification', notificationSchema);
