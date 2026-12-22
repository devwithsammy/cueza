import nodemailer, { type Transporter } from 'nodemailer';
import { config } from '../../config';
import { logger } from '../../lib/logger';

export interface EmailMessage {
  to: string;
  subject: string;
  text: string;
  html: string;
  headers?: Record<string, string>;
}

/** Port for outgoing email. Swap the SMTP adapter for Resend/SES/Brevo by implementing this. */
export interface EmailSender {
  send(message: EmailMessage): Promise<void>;
}

/** Used in production when no provider is configured: never pretends to send. */
export class DisabledEmailSender implements EmailSender {
  async send(): Promise<void> {
    throw new Error('Email delivery is not configured (set SMTP_URL).');
  }
}

/** Local development without SMTP: logs the plain-text version, so its links can still be followed. */
export class LogEmailSender implements EmailSender {
  async send({ to, subject, text }: EmailMessage): Promise<void> {
    logger.info(
      { to, subject, text },
      'Email (SMTP not configured, logged instead)',
    );
  }
}

export class SmtpEmailSender implements EmailSender {
  private readonly transporter: Transporter;

  constructor(
    url: string,
    private readonly from: string,
  ) {
    this.transporter = nodemailer.createTransport(url);
  }

  async send(message: EmailMessage): Promise<void> {
    await this.transporter.sendMail({ from: this.from, ...message });
  }
}

export function createEmailSender(): EmailSender {
  if (config.smtp.url)
    return new SmtpEmailSender(config.smtp.url, config.smtp.from);
  return config.isProd ? new DisabledEmailSender() : new LogEmailSender();
}
