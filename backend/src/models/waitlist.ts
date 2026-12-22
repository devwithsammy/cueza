import { Schema, model } from 'mongoose';

/** Emails collected on the pre-launch waiting list. */
const waitlistSchema = new Schema(
  {
    email: {
      type: String,
      required: true,
      unique: true,
      lowercase: true,
      trim: true,
    },
  },
  { timestamps: true },
);

export const Waitlist = model('Waitlist', waitlistSchema);
