import { Types } from 'mongoose';
import { config } from '../../config';
import {
  hashPassword,
  randomToken,
  sha256,
  verifyPassword,
} from '../../lib/crypto';
import {
  badRequest,
  conflict,
  forbidden,
  unauthorized,
} from '../../lib/errors';
import { logger } from '../../lib/logger';
import { signAccessToken } from '../../lib/tokens';
import { PlayerProfile, Session, User } from '../../models/user';
import { mailer } from '../mailer/mailer.service';

export interface ClientInfo {
  ip: string;
  userAgent: string;
}

const RESERVED = new Set([
  'admin',
  'administrator',
  'tamatsuki',
  'system',
  'moderator',
  'support',
  'computer',
  'ai',
]);

export async function register(
  input: { username: string; email: string; password: string },
  client: ClientInfo,
) {
  const usernameLower = input.username.toLowerCase();
  if (RESERVED.has(usernameLower))
    throw conflict('That username is not available.', 'USERNAME_TAKEN');
  const [nameTaken, emailTaken] = await Promise.all([
    User.exists({ usernameLower }),
    User.exists({ email: input.email }),
  ]);
  if (nameTaken) throw conflict('That username is taken.', 'USERNAME_TAKEN');
  if (emailTaken)
    throw conflict('An account with that email already exists.', 'EMAIL_TAKEN');

  const verifyToken = randomToken();
  let user;
  try {
    user = await User.create({
      username: input.username,
      usernameLower,
      email: input.email,
      passwordHash: await hashPassword(input.password),
      emailVerifyTokenHash: sha256(verifyToken),
      emailVerifyExpires: new Date(Date.now() + 48 * 3600 * 1000),
    });
  } catch (error) {
    // Unique index race between the existence check and insert
    if ((error as { code?: number }).code === 11000)
      throw conflict(
        'That username or email is already registered.',
        'DUPLICATE',
      );
    throw error;
  }
  await PlayerProfile.create({
    userId: user._id,
    username: user.username,
    usernameLower,
    displayName: user.username,
  });
  await sendVerificationEmail(user, verifyToken);
  return issueSession(user, client);
}

async function sendVerificationEmail(
  user: { email: string; username: string },
  token: string,
) {
  const verifyUrl = `${config.appUrl}/verify-email?token=${encodeURIComponent(token)}`;
  try {
    await mailer.sendMail({
      to: user.email,
      subject: 'Verify your Tamatsuki account',
      templateKey: 'verify-email',
      context: { username: user.username, verifyUrl, expiresIn: '48 hours' },
    });
  } catch (error) {
    logger.error({ err: error }, 'Failed to send verification email');
  }
}

export async function login(
  input: { login: string; password: string },
  client: ClientInfo,
) {
  const key = input.login.trim().toLowerCase();
  const user = await User.findOne(
    key.includes('@') ? { email: key } : { usernameLower: key },
  ).select('+passwordHash');
  // Same error for unknown user and wrong password, and always hash to keep timing similar.
  const ok = user
    ? await verifyPassword(input.password, user.passwordHash)
    : await verifyPassword(input.password, DUMMY_HASH);
  if (!user || !ok) throw unauthorized('Incorrect username/email or password.');
  if (user.status === 'suspended')
    throw forbidden(
      `Your account is suspended${user.suspendedReason ? `: ${user.suspendedReason}` : '.'}`,
    );
  return issueSession(user, client);
}
const DUMMY_HASH = 'scrypt$16384$8$1$AAAAAAAAAAAAAAAAAAAAAA$' + 'A'.repeat(86);

async function issueSession(
  user: InstanceType<typeof User>,
  client: ClientInfo,
  family = randomToken(12),
) {
  const refreshToken = randomToken(48);
  await Session.create({
    userId: user._id,
    family,
    tokenHash: sha256(refreshToken),
    expiresAt: new Date(Date.now() + config.jwt.refreshTtlDays * 86400 * 1000),
    userAgent: client.userAgent.slice(0, 300),
    ip: client.ip,
  });
  return {
    accessToken: signAccessToken({
      sub: String(user._id),
      username: user.username,
      role: user.role as 'user' | 'admin',
      tv: user.tokenVersion ?? 0,
    }),
    refreshToken,
    user: publicUser(user),
  };
}

/**
 * Refresh-token rotation. Each refresh token works once and is replaced by a
 * new one. Presenting an already-rotated token means it was stolen or
 * replayed, so the whole session family is revoked.
 */
export async function refresh(refreshToken: string, client: ClientInfo) {
  const tokenHash = sha256(refreshToken);
  const session = await Session.findOne({ tokenHash });
  if (!session) throw unauthorized('Please sign in again.');
  if (session.revokedAt || session.replacedBy) {
    await Session.updateMany(
      { family: session.family, revokedAt: null },
      { $set: { revokedAt: new Date() } },
    );
    logger.warn(
      { userId: session.userId, family: session.family },
      'Refresh token reuse detected; family revoked',
    );
    throw unauthorized('Please sign in again.');
  }
  if (session.expiresAt < new Date())
    throw unauthorized('Please sign in again.');
  const user = await User.findById(session.userId);
  if (!user || user.status !== 'active')
    throw unauthorized('Please sign in again.');

  const next = await issueSession(user, client, session.family);
  // Atomic: only one concurrent refresh with the same token can win.
  const claimed = await Session.updateOne(
    { _id: session._id, replacedBy: null, revokedAt: null },
    { $set: { replacedBy: sha256(next.refreshToken), lastUsedAt: new Date() } },
  );
  if (claimed.modifiedCount !== 1) {
    await Session.updateMany(
      { family: session.family },
      { $set: { revokedAt: new Date() } },
    );
    throw unauthorized('Please sign in again.');
  }
  return next;
}

export async function logout(refreshToken: string | undefined) {
  if (!refreshToken) return;
  const session = await Session.findOne({ tokenHash: sha256(refreshToken) });
  if (session)
    await Session.updateMany(
      { family: session.family, revokedAt: null },
      { $set: { revokedAt: new Date() } },
    );
}

/**
 * End every session: access tokens stop working (tokenVersion) and refresh
 * tokens are revoked. Callers must also drop the user's open sockets.
 */
export async function logoutAll(userId: string) {
  await User.updateOne(
    { _id: new Types.ObjectId(userId) },
    { $inc: { tokenVersion: 1 } },
  );
  await Session.updateMany(
    { userId: new Types.ObjectId(userId), revokedAt: null },
    { $set: { revokedAt: new Date() } },
  );
}

export async function listSessions(userId: string) {
  const sessions = await Session.find({
    userId: new Types.ObjectId(userId),
    revokedAt: null,
    replacedBy: null,
    expiresAt: { $gt: new Date() },
  })
    .sort({ lastUsedAt: -1 })
    .lean();
  return sessions.map((s) => ({
    id: String(s._id),
    userAgent: s.userAgent,
    ip: s.ip,
    createdAt: s.createdAt,
    lastUsedAt: s.lastUsedAt,
  }));
}

export async function revokeSession(userId: string, sessionId: string) {
  if (!Types.ObjectId.isValid(sessionId)) throw badRequest('Unknown session.');
  const s = await Session.findOne({
    _id: sessionId,
    userId: new Types.ObjectId(userId),
  });
  if (s)
    await Session.updateMany(
      { family: s.family },
      { $set: { revokedAt: new Date() } },
    );
}

export async function verifyEmail(token: string) {
  const user = await User.findOneAndUpdate(
    {
      emailVerifyTokenHash: sha256(token),
      emailVerifyExpires: { $gt: new Date() },
    },
    {
      $set: {
        emailVerified: true,
        emailVerifyTokenHash: null,
        emailVerifyExpires: null,
      },
    },
    { returnDocument: 'after' },
  );
  if (!user)
    throw badRequest(
      'This verification link is invalid or has expired.',
      'BAD_TOKEN',
    );
  return publicUser(user);
}

export async function resendVerification(userId: string) {
  const user = await User.findById(userId);
  if (!user || user.emailVerified) return;
  const token = randomToken();
  user.emailVerifyTokenHash = sha256(token);
  user.emailVerifyExpires = new Date(Date.now() + 48 * 3600 * 1000);
  await user.save();
  await sendVerificationEmail(user, token);
}

/** Always succeeds from the caller's point of view, so it cannot be used to discover registered emails. */
export async function forgotPassword(email: string) {
  const user = await User.findOne({ email: email.toLowerCase() });
  if (!user) return;
  const token = randomToken();
  user.passwordResetTokenHash = sha256(token);
  user.passwordResetExpires = new Date(Date.now() + 3600 * 1000);
  await user.save();
  const resetUrl = `${config.appUrl}/reset-password?token=${encodeURIComponent(token)}`;
  try {
    await mailer.sendMail({
      to: user.email,
      subject: 'Reset your Tamatsuki password',
      templateKey: 'reset-password',
      context: { username: user.username, resetUrl, expiresIn: '1 hour' },
    });
  } catch (error) {
    logger.error({ err: error }, 'Failed to send password reset email');
  }
}

export async function resetPassword(token: string, password: string) {
  const user = await User.findOne({
    passwordResetTokenHash: sha256(token),
    passwordResetExpires: { $gt: new Date() },
  });
  if (!user)
    throw badRequest('This reset link is invalid or has expired.', 'BAD_TOKEN');
  user.passwordHash = await hashPassword(password);
  user.passwordResetTokenHash = null;
  user.passwordResetExpires = null;
  await user.save();
  await logoutAll(String(user._id));
  return {
    userId: String(user._id),
    email: user.email,
    usernameLower: user.usernameLower,
  };
}

export async function changePassword(
  userId: string,
  current: string,
  next: string,
) {
  const user = await User.findById(userId).select('+passwordHash');
  if (!user || !(await verifyPassword(current, user.passwordHash)))
    throw badRequest('Your current password is incorrect.');
  user.passwordHash = await hashPassword(next);
  await user.save();
  await logoutAll(userId);
}

export function publicUser(user: InstanceType<typeof User>) {
  return {
    id: String(user._id),
    username: user.username,
    email: user.email,
    avatar: user.avatar ?? null,
    emailVerified: user.emailVerified,
    role: user.role,
    createdAt: user.get('createdAt') as Date,
  };
}
