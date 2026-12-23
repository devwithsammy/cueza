import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  BrevoEmailSender,
  parseSender,
} from '../src/modules/mailer/email.sender';

const message = {
  to: 'cue@example.com',
  subject: 'Verify',
  html: '<p>Hi</p>',
  text: 'Hi',
};

const stubFetch = (response: Response) => {
  const fetchMock = vi.fn(async (_url: string, _init: RequestInit) => response);
  vi.stubGlobal('fetch', fetchMock);
  return fetchMock;
};

afterEach(() => vi.unstubAllGlobals());

describe('BrevoEmailSender', () => {
  it('posts the email to the Brevo API', async () => {
    const fetchMock = stubFetch(new Response('{}', { status: 201 }));
    await new BrevoEmailSender('key', 'Cueza <no-reply@example.com>').send({
      ...message,
      headers: { 'X-Test': '1' },
    });
    const [url, init] = fetchMock.mock.calls[0];
    expect(url).toBe('https://api.brevo.com/v3/smtp/email');
    expect(init.method).toBe('POST');
    expect(init.headers).toMatchObject({ 'api-key': 'key' });
    expect(init.signal).toBeInstanceOf(AbortSignal);
    expect(JSON.parse(init.body as string)).toEqual({
      sender: { name: 'Cueza', email: 'no-reply@example.com' },
      to: [{ email: 'cue@example.com' }],
      subject: 'Verify',
      htmlContent: '<p>Hi</p>',
      textContent: 'Hi',
      headers: { 'X-Test': '1' },
    });
  });

  it('throws with the status and reason when Brevo rejects the email', async () => {
    stubFetch(new Response('{"code":"unauthorized"}', { status: 401 }));
    await expect(
      new BrevoEmailSender('key', 'no-reply@example.com').send(message),
    ).rejects.toThrow(/401.*unauthorized/);
  });
});

describe('parseSender', () => {
  it.each([
    ['Cueza <a@b.co>', { name: 'Cueza', email: 'a@b.co' }],
    ['"Cueza Pool" <a@b.co>', { name: 'Cueza Pool', email: 'a@b.co' }],
    ['<a@b.co>', { email: 'a@b.co' }],
    ['a@b.co', { email: 'a@b.co' }],
  ])('parses %s', (from, expected) => {
    expect(parseSender(from)).toEqual(expected);
  });

  it('rejects a value without an address', () => {
    expect(() => parseSender('Cueza')).toThrow('MAIL_FROM');
  });
});
