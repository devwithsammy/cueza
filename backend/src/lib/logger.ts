import pino from 'pino';
import { config } from '../config';

export const logger = pino({
  level: process.env.NODE_ENV === 'test' ? 'silent' : config.logLevel,
  redact: [
    'req.headers.authorization',
    'req.headers.cookie',
    '*.password',
    '*.passwordHash',
    '*.token',
  ],
  ...(config.isProd
    ? {}
    : {
        transport: {
          target: 'pino-pretty',
          options: { singleLine: true, translateTime: 'HH:MM:ss' },
        },
      }),
});
