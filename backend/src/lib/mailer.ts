import nodemailer, { type Transporter } from 'nodemailer';
import { config } from '../config';
import { logger } from './logger';

let transport: Transporter | null = null;
if (config.smtp.url) transport = nodemailer.createTransport(config.smtp.url);

/**
 * Sends email through SMTP when SMTP_URL is set. Without SMTP (local
 * development) the message is written to the log instead, so verification and
 * reset links can still be followed. In production SMTP is required.
 */
export async function sendMail(
  to: string,
  subject: string,
  text: string,
): Promise<void> {
  if (!transport) {
    if (config.isProd) throw new Error('SMTP_URL is not configured');
    logger.info(
      { to, subject, text },
      'Email (SMTP not configured, logged instead)',
    );
    return;
  }
  await transport.sendMail({ from: config.smtp.from, to, subject, text });
}
