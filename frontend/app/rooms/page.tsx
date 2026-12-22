'use client';

import { AppShell } from '@/components/AppShell';
import { Button, ButtonLink } from '@/components/ui/Button';
import {
  Avatar,
  Empty,
  ErrorText,
  PageHeader,
  RankBadge,
  Spinner,
  timeAgo,
} from '@/components/ui/bits';
import { errorMessage } from '@/lib/api';
import { useApi } from '@/lib/hooks';
import { useRouter } from '@/lib/navigation';
import { request } from '@/lib/socket';
import type { Room, RoomPlayer } from '@/lib/types';
import { useSearchParams } from 'next/navigation';
import { Suspense, useEffect, useRef, useState } from 'react';

interface PublicRoom {
  id: string;
  host: RoomPlayer;
  createdAt: number;
  shotClockSeconds: number;
}

export default function RoomsPage() {
  return (
    <AppShell>
      <Suspense>
        <Rooms />
      </Suspense>
    </AppShell>
  );
}

function Rooms() {
  const router = useRouter();
  const params = useSearchParams();
  const {
    data,
    loading,
    error: loadError,
    reload,
  } = useApi<{ rooms: PublicRoom[] }>('/api/rooms/public', 4000);
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState('');
  const autoJoined = useRef(false);

  const go = async (
    key: string,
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
      void reload();
    }
  };

  useEffect(() => {
    const id = params.get('join');
    if (id && !autoJoined.current) {
      autoJoined.current = true;
      void go(id, () => request('room:join', { roomId: id }));
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [params]);

  return (
    <div>
      <PageHeader
        title="Public rooms"
        subtitle="Pick an opponent from the list, or open your own room and wait for a challenger. Room games are casual: they earn XP but do not change rating."
        actions={
          <>
            <ButtonLink href="/rooms/private">Private room</ButtonLink>
            <Button
              variant="primary"
              loading={busy === 'create'}
              onClick={() =>
                go('create', () =>
                  request('room:create', { visibility: 'public' }),
                )
              }
            >
              Create public room
            </Button>
          </>
        }
      />
      <ErrorText>{error || loadError}</ErrorText>
      <div className="panel mt-4 overflow-hidden">
        {loading && !data ? (
          <div className="p-6">
            <Spinner />
          </div>
        ) : data?.rooms.length ? (
          <ul className="divide-y divide-ink-800">
            {data.rooms.map((r) => (
              <li
                key={r.id}
                className="flex flex-wrap items-center gap-4 px-5 py-4"
              >
                <Avatar
                  src={r.host.avatar}
                  name={r.host.displayName}
                  size={40}
                />
                <div className="min-w-0 flex-1">
                  <div className="font-semibold">{r.host.displayName}</div>
                  <div className="mt-0.5 flex items-center gap-2 text-xs text-ink-400">
                    <span className="num">{r.host.rating}</span>
                    <RankBadge rank={r.host.rank} />
                    <span>Lv {r.host.level}</span>
                    <span>· {r.shotClockSeconds}s shot clock</span>
                    <span>· opened {timeAgo(r.createdAt)}</span>
                  </div>
                </div>
                <Button
                  variant="felt"
                  loading={busy === r.id}
                  onClick={() =>
                    go(r.id, () => request('room:join', { roomId: r.id }))
                  }
                >
                  Join
                </Button>
              </li>
            ))}
          </ul>
        ) : (
          <div className="p-6">
            <Empty title="No open rooms">
              Be the first: create a public room and others can join you.
            </Empty>
          </div>
        )}
      </div>
    </div>
  );
}
