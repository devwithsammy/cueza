'use client';

import { AppShell } from '@/components/AppShell';
import { Button } from '@/components/ui/Button';
import { ErrorText, PageHeader } from '@/components/ui/bits';
import { errorMessage } from '@/lib/api';
import { useRouter } from '@/lib/navigation';
import { request } from '@/lib/socket';
import type { Room } from '@/lib/types';
import { useSearchParams } from 'next/navigation';
import { Suspense, useState, type FormEvent } from 'react';

export default function PrivateRoomPage() {
  return (
    <AppShell>
      <Suspense>
        <PrivateRoom />
      </Suspense>
    </AppShell>
  );
}

function PrivateRoom() {
  const router = useRouter();
  const initialCode = useSearchParams().get('code') ?? '';
  const [busy, setBusy] = useState<'create' | 'join' | null>(null);
  const [error, setError] = useState('');

  const go = async (
    key: 'create' | 'join',
    fn: () => Promise<{ room: Room; reconnectToken: string }>,
  ) => {
    setBusy(key);
    setError('');
    try {
      const res = await fn();
      sessionStorage.setItem(`rt:${res.room.id}`, res.reconnectToken);
      router.push(`/game/${res.room.id}`);
    } catch (e) {
      setError(errorMessage(e));
      setBusy(null);
    }
  };

  const join = (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const code = String(new FormData(e.currentTarget).get('code') ?? '')
      .trim()
      .toUpperCase();
    if (!/^[A-Z0-9]{6}$/.test(code))
      return setError('Codes are 6 letters and numbers.');
    void go('join', () => request('room:join', { code }));
  };

  return (
    <div className="mx-auto max-w-3xl">
      <PageHeader
        title="Private rooms"
        subtitle="Play a friend. Create a room and share its code, or invite friends straight from the room."
      />
      <div className="grid gap-5 md:grid-cols-2">
        <section className="panel p-6">
          <h2 className="font-display text-xl font-semibold">Create a room</h2>
          <p className="mt-2 text-sm text-ink-400">
            You’ll get a six-character code. Private games are casual: they earn
            XP, not rating.
          </p>
          <Button
            variant="primary"
            className="mt-6 w-full"
            loading={busy === 'create'}
            onClick={() =>
              go('create', () =>
                request('room:create', { visibility: 'private' }),
              )
            }
          >
            Create private room
          </Button>
        </section>
        <section className="panel p-6">
          <h2 className="font-display text-xl font-semibold">
            Join with a code
          </h2>
          <form onSubmit={join} className="mt-4 space-y-3">
            <input
              name="code"
              defaultValue={initialCode}
              placeholder="ABC123"
              maxLength={6}
              autoComplete="off"
              aria-label="Room code"
              className="w-full text-center font-mono text-2xl uppercase tracking-[0.4em]"
            />
            <Button
              type="submit"
              variant="felt"
              className="w-full"
              loading={busy === 'join'}
            >
              Join room
            </Button>
          </form>
        </section>
      </div>
      <div className="mt-4">
        <ErrorText>{error}</ErrorText>
      </div>
    </div>
  );
}
