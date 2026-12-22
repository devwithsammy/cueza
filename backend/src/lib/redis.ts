import Redis from 'ioredis';
import { config } from '../config';
import { logger } from './logger';

export function createRedis(name: string, url = config.redisUrl): Redis {
  const client = new Redis(url, {
    maxRetriesPerRequest: 3,
    lazyConnect: false,
  });
  client.on('error', (error) =>
    logger.error({ err: error, client: name }, 'Redis error'),
  );
  return client;
}

export type { Redis };
