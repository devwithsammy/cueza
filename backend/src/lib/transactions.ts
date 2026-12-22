import mongoose, { type ClientSession } from 'mongoose';
import { config } from '../config';

/**
 * Run `fn` inside a MongoDB transaction when the deployment supports it
 * (replica set, MONGO_TRANSACTIONS=1). Every write that matters for
 * correctness is also guarded to be idempotent, so results stay exactly-once
 * even on a standalone server without transactions.
 */
export async function withTransaction<T>(
  fn: (session: ClientSession | undefined) => Promise<T>,
): Promise<T> {
  if (!config.mongoTransactions) return fn(undefined);
  const session = await mongoose.startSession();
  try {
    let result!: T;
    await session.withTransaction(async () => {
      result = await fn(session);
    });
    return result;
  } finally {
    await session.endSession();
  }
}
