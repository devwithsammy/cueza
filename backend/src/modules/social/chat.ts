/**
 * Chat message hygiene: trims, strips control characters, masks a short list
 * of slurs/profanity and rejects links (a common spam vector). Repetition and
 * rate are limited by the socket layer.
 */
const BLOCKED = [
  'fuck',
  'shit',
  'cunt',
  'bitch',
  'nigger',
  'faggot',
  'retard',
  'whore',
];
const BLOCKED_RE = new RegExp(`\\b(${BLOCKED.join('|')})\\w*`, 'gi');
const LINK_RE = /(https?:\/\/|www\.)\S+/i;

export const QUICK_MESSAGES = [
  'Good luck!',
  'Nice shot!',
  'Unlucky!',
  'Well played.',
  'Thanks!',
  'Rematch?',
];

export function cleanChat(
  raw: string,
): { ok: true; text: string } | { ok: false; reason: string } {
  // eslint-disable-next-line no-control-regex
  const text = raw
    .replace(/[\u0000-\u001f\u007f]/g, '')
    .replace(/\s+/g, ' ')
    .trim();
  if (!text) return { ok: false, reason: 'Message is empty.' };
  if (text.length > 200) return { ok: false, reason: 'Message is too long.' };
  if (LINK_RE.test(text))
    return { ok: false, reason: 'Links are not allowed in chat.' };
  return {
    ok: true,
    text: text.replace(BLOCKED_RE, (m) => '*'.repeat(m.length)),
  };
}
