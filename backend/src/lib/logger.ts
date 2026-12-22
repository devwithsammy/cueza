import pino from 'pino';
import { config } from '../config';

export const logger = pino({
  level: process.env.NODE_ENV === 'test' ? 'silent' : config.logLevel,
  redact: [
    'req.headers.authorization',
    'req.headers.cookie',
    'res.headers["set-cookie"]',
    '*.password',
    '*.passwordHash',
    '*.token',
  ],
  ...(config.isProd
    ? {}
    : {
        transport: {
          target: 'pino-pretty',
          options: {
            singleLine: true,
            translateTime: 'SYS:HH:MM:ss',
            // Request lines already carry method, URL, status and time.
            ignore: 'pid,hostname,req,res,responseTime',
          },
        },
      }),
});
