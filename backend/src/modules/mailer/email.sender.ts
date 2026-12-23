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

/** Port for outgoing email. Add another provider by implementing this. */
export interface EmailSender {
  send(message: EmailMessage): Promise<void>;
}

/** Used in production when no provider is configured: never pretends to send. */
export class DisabledEmailSender implements EmailSender {
  async send(): Promise<void> {
    throw new Error(
      'Email delivery is not configured (set BREVO_API_KEY or SMTP_URL).',
    );
  }
}

/** Local development without a provider: logs the plain-text version, so its links can still be followed. */
export class LogEmailSender implements EmailSender {
  async send({ to, subject, text }: EmailMessage): Promise<void> {
    logger.info(
      { to, subject, text },
      'Email (no provider configured, logged instead)',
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

const BREVO_URL = 'https://api.brevo.com/v3/smtp/email';
const BREVO_TIMEOUT_MS = 10_000;

/** Splits `Name <a@b.c>` (or a bare address) into the shape Brevo expects. */
export function parseSender(from: string): { email: string; name?: string } {
  const match =
    /^\s*(?:"?([^"<>]*?)"?\s*<([^<>\s]+@[^<>\s]+)>|([^<>\s]+@[^<>\s]+))\s*$/.exec(
      from,
    );
  const email = match?.[2] ?? match?.[3];
  if (!email)
    throw new Error('MAIL_FROM must look like "Name <address@example.com>".');
  return match?.[1] ? { email, name: match[1] } : { email };
}

/** Sends over HTTPS, so it works on hosts that block outbound SMTP ports. */
export class BrevoEmailSender implements EmailSender {
  private readonly sender: { email: string; name?: string };

  constructor(
    private readonly apiKey: string,
    from: string,
  ) {
    this.sender = parseSender(from);
  }

  async send({
    to,
    subject,
    html,
    text,
    headers,
  }: EmailMessage): Promise<void> {
    const response = await fetch(BREVO_URL, {
      method: 'POST',
      headers: {
        accept: 'application/json',
        'content-type': 'application/json',
        'api-key': this.apiKey,
      },
      body: JSON.stringify({
        sender: this.sender,
        to: [{ email: to }],
        subject,
        htmlContent: html,
        textContent: text,
        ...(headers ? { headers } : {}),
      }),
      signal: AbortSignal.timeout(BREVO_TIMEOUT_MS),
    });
    if (!response.ok) {
      const detail = (await response.text().catch(() => '')).slice(0, 300);
      throw new Error(
        `Brevo rejected the email (${response.status}): ${detail}`,
      );
    }
    // Drain the body so the connection can be reused.
    await response.arrayBuffer().catch(() => undefined);
  }
}

export function createEmailSender(): EmailSender {
  if (config.brevo.apiKey)
    return new BrevoEmailSender(config.brevo.apiKey, config.smtp.from);
  if (config.smtp.url)
    return new SmtpEmailSender(config.smtp.url, config.smtp.from);
  return config.isProd ? new DisabledEmailSender() : new LogEmailSender();
}
