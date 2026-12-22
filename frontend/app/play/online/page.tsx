'use client';

import { AppShell } from '@/components/AppShell';
import { Button, ButtonLink } from '@/components/ui/Button';
import { ErrorText, PageHeader, RankBadge } from '@/components/ui/bits';
import { errorMessage } from '@/lib/api';
import { useRouter } from '@/lib/navigation';
import { connectSocket, request } from '@/lib/socket';
import { useAuth } from '@/lib/stores/auth';
import { motion } from 'framer-motion';
import { useEffect, useRef, useState } from 'react';

type Status = {
  pool: 'ranked' | 'casual';
  waitedMs: number;
  window: number;
} | null;

export default function OnlinePage() {
  return (
    <AppShell>
      <Matchmaking />
    </AppShell>
  );
}

function Matchmaking() {
  const router = useRouter();
  const profile = useAuth((s) => s.profile!);
  const [pool, setPool] = useState<'ranked' | 'casual'>('ranked');
  const [status, setStatus] = useState<Status>(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [connected, setConnected] = useState(false);
  const startedAt = useRef(0);
  const [, tick] = useState(0);

  useEffect(() => {
    const socket = connectSocket();
    setConnected(socket.connected);
    const onConnect = () => setConnected(true);
    const onDisconnect = () => {
      setConnected(false);
      setStatus(null); // the server drops us from the queue when we disconnect
    };
    const onFound = ({ roomId }: { roomId: string }) =>
      router.push(`/game/${roomId}`);
    const onCancelled = ({ reason }: { reason: string }) => {
      setStatus(null);
      setError(reason);
    };
    socket.on('connect', onConnect);
    socket.on('disconnect', onDisconnect);
    socket.on('matchmaking:found', onFound);
    socket.on('matchmaking:cancelled', onCancelled);
    request<Status>('matchmaking:status')
      .then((s) => {
        if (s) {
          startedAt.current = Date.now() - s.waitedMs;
          setStatus(s);
        }
      })
      .catch(() => undefined);
    return () => {
      socket.off('connect', onConnect);
      socket.off('disconnect', onDisconnect);
      socket.off('matchmaking:found', onFound);
      socket.off('matchmaking:cancelled', onCancelled);
    };
  }, [router]);

  // Refresh the widening search window and the clock while searching
  useEffect(() => {
    if (!status) return;
    const t = setInterval(() => {
      tick((n) => n + 1);
      request<Status>('matchmaking:status')
        .then((s) => s && setStatus(s))
        .catch(() => undefined);
    }, 2000);
    const c = setInterval(() => tick((n) => n + 1), 1000);
    return () => {
      clearInterval(t);
      clearInterval(c);
    };
  }, [status]);

  const join = async () => {
    setBusy(true);
    setError('');
    try {
      const s = await request<Status>('matchmaking:join', { pool });
      startedAt.current = Date.now();
      setStatus(s ?? { pool, waitedMs: 0, window: 75 });
    } catch (e) {
      setError(errorMessage(e));
    } finally {
      setBusy(false);
    }
  };
  const leave = async () => {
    setBusy(true);
    try {
      await request('matchmaking:leave');
      setStatus(null);
    } catch (e) {
      setError(errorMessage(e));
    } finally {
      setBusy(false);
    }
  };

  const elapsed = status
    ? Math.floor((Date.now() - startedAt.current) / 1000)
    : 0;

  return (
    <div className="mx-auto max-w-2xl">
      <PageHeader
        title="Play online"
        subtitle="We look for an opponent near your rating and widen the search the longer you wait."
      />
      <div className="panel p-6 sm:p-8">
        {!status ? (
          <>
            <div className="grid gap-3 sm:grid-cols-2">
              {(['ranked', 'casual'] as const).map((p) => (
                <button
                  key={p}
                  onClick={() => setPool(p)}
                  aria-pressed={pool === p}
                  className={`rounded-xl border p-5 text-left transition-colors ${pool === p ? 'border-brass-500 bg-brass-500/10' : 'border-ink-800 hover:border-ink-600'}`}
                >
                  <span className="font-display text-xl font-semibold">
                    {p === 'ranked' ? 'Ranked' : 'Casual'}
                  </span>
                  <span className="mt-1 block text-sm text-ink-400">
                    {p === 'ranked'
                      ? 'Your skill rating goes up or down.'
                      : 'Just for fun and XP. Rating unaffected.'}
                  </span>
                </button>
              ))}
            </div>
            <div className="mt-6 flex flex-wrap items-center justify-between gap-4">
              <div className="flex items-center gap-2 text-sm text-ink-400">
                Your rating{' '}
                <span className="num font-semibold text-ink-100">
                  {profile.rating}
                </span>{' '}
                <RankBadge rank={profile.rank} />
              </div>
              <Button
                variant="primary"
                size="lg"
                onClick={join}
                loading={busy}
                disabled={!connected}
              >
                Find a match
              </Button>
            </div>
          </>
        ) : (
          <div className="flex flex-col items-center py-6 text-center">
            <div className="relative size-28">
              <motion.span
                className="absolute inset-0 rounded-full border-2 border-brass-500/50"
                animate={{ scale: [1, 1.35], opacity: [0.7, 0] }}
                transition={{ repeat: Infinity, duration: 1.6 }}
              />
              <span className="absolute inset-3 flex items-center justify-center rounded-full bg-ink-850 font-display text-3xl text-brass-200 num">
                {Math.floor(elapsed / 60)}:
                {String(elapsed % 60).padStart(2, '0')}
              </span>
            </div>
            <h2 className="mt-6 font-display text-2xl font-semibold">
              Searching for a {status.pool} opponent
            </h2>
            <p className="num mt-2 text-sm text-ink-400">
              Looking within ±{status.window} rating of {profile.rating}
            </p>
            <Button className="mt-8" onClick={leave} loading={busy}>
              Cancel search
            </Button>
          </div>
        )}
        <div className="mt-4">
          <ErrorText>{error}</ErrorText>
        </div>
        {!connected && (
          <p className="mt-4 text-sm text-danger">
            Connecting to the game server…
          </p>
        )}
      </div>
      <p className="mt-6 text-center text-sm text-ink-400">
        Prefer to choose your opponent?{' '}
        <ButtonLink href="/rooms" variant="ghost" size="sm">
          Browse rooms
        </ButtonLink>
      </p>
    </div>
  );
}
