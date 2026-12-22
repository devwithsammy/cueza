import { describe, expect, it, vi } from 'vitest';
import type { EmailMessage } from '../src/modules/mailer/email.sender';
import { MailerService } from '../src/modules/mailer/mailer.service';

const setup = () => {
  const send = vi.fn(async (_message: EmailMessage) => undefined);
  const mailer = new MailerService(
    { send },
    { appName: 'Tamatsuki', appUrl: 'http://localhost:3002' },
  );
  return { mailer, send };
};

describe('MailerService', () => {
  it('sends the verification email as HTML and plain text', async () => {
    const { mailer, send } = setup();
    const verifyUrl = 'http://localhost:3002/verify-email?token=abc-123';
    await mailer.sendMail({
      to: 'cue@example.com',
      subject: 'Verify',
      templateKey: 'verify-email',
      context: { username: 'Cue_Ball', verifyUrl, expiresIn: '48 hours' },
    });
    const message = send.mock.calls[0][0];
    expect(message.to).toBe('cue@example.com');
    expect(message.text).toContain(verifyUrl);
    expect(message.text).toContain('48 hours');
    expect(message.html).toContain('Cue_Ball');
    expect(message.html + message.text).not.toContain('{{');
  });

  it('escapes values in HTML', () => {
    const { html } = setup().mailer.render('reset-password', {
      username: '<b>x</b>',
      resetUrl: 'http://localhost:3002/reset-password?token=abc',
      expiresIn: '1 hour',
    });
    expect(html).toContain('&lt;b&gt;x&lt;/b&gt;');
    expect(html).not.toContain('<b>x</b>');
  });

  it('throws when a template variable is missing', () => {
    expect(() =>
      setup().mailer.render('reset-password', { username: 'x' } as never),
    ).toThrow();
  });

  it('passes send failures on to the caller', async () => {
    const mailer = new MailerService(
      { send: () => Promise.reject(new Error('Invalid login')) },
      { appName: 'Tamatsuki', appUrl: 'http://localhost:3002' },
    );
    await expect(
      mailer.sendMail({
        to: 'cue@example.com',
        subject: 'Reset',
        templateKey: 'reset-password',
        context: { username: 'x', resetUrl: 'http://x', expiresIn: '1 hour' },
      }),
    ).rejects.toThrow('Invalid login');
  });
});
