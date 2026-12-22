'use client';

import { API_URL } from '@/lib/config';
import { useState, type FormEvent } from 'react';

/** Launch-news signup, kept from the waiting-list stage. */
export function WaitlistForm() {
  const [status, setStatus] = useState<'idle' | 'sending' | 'done' | 'error'>(
    'idle',
  );
  const [message, setMessage] = useState('');

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    setStatus('sending');
    setMessage('');
    try {
      const response = await fetch(`${API_URL}/api/waitlist`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          email: form.get('email'),
          website: form.get('website'),
        }),
        signal: AbortSignal.timeout(10_000),
      });
      const data = await response.json().catch(() => ({}));
      setStatus(response.ok ? 'done' : 'error');
      setMessage(data.message ?? 'Something went wrong.');
    } catch {
      setStatus('error');
      setMessage('Could not reach the server. Please try again.');
    }
  }

  if (status === 'done')
    return (
      <p className="font-semibold text-felt-400" role="status">
        {message}
      </p>
    );

  return (
    <form onSubmit={submit} className="w-full max-w-md">
      <div className="flex flex-wrap gap-2">
        <label htmlFor="email" className="sr-only">
          Email address
        </label>
        <input
          id="email"
          name="email"
          type="email"
          placeholder="you@example.com"
          autoComplete="email"
          maxLength={254}
          required
          className="min-w-0 flex-1"
        />
        <input
          name="website"
          type="text"
          className="absolute -left-[9999px]"
          tabIndex={-1}
          autoComplete="off"
          aria-hidden="true"
        />
        <button
          type="submit"
          disabled={status === 'sending'}
          className="h-11 rounded-xl border border-ink-700 bg-ink-850 px-4 text-sm font-semibold hover:bg-ink-800 disabled:opacity-50"
        >
          {status === 'sending' ? 'Sending…' : 'Get news'}
        </button>
      </div>
      <p className="mt-2 text-xs text-ink-400" role="status">
        {message || 'Occasional updates about new modes and seasons. No spam.'}
      </p>
    </form>
  );
}
