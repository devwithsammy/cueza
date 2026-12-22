'use client';

import { api } from '@/lib/api';
import type { PlayerCard } from '@/lib/types';
import { useState } from 'react';
import { Button } from './ui/Button';

export interface FriendRow {
  id: string;
  status: string;
  player: PlayerCard;
}

/** Response of GET /api/social/friends */
export interface FriendsData {
  friends: FriendRow[];
  incoming: FriendRow[];
  outgoing: FriendRow[];
}

/** The friend buttons that fit where you and this player stand: add, cancel, accept/decline or remove. */
export function FriendActions({
  data,
  player,
  size = 'md',
  act,
}: {
  /** Null while loading: nothing is shown, so the wrong button never flashes up. */
  data: FriendsData | null;
  player: { userId: string; username: string };
  size?: 'sm' | 'md';
  /** Runs the request, reports the result and reloads `data`. */
  act(fn: () => Promise<unknown>, done: string): Promise<void>;
}) {
  const [busy, setBusy] = useState(false);
  if (!data) return null;
  const run = async (fn: () => Promise<unknown>, done: string) => {
    setBusy(true);
    await act(fn, done);
    setBusy(false);
  };
  const isPlayer = (r: FriendRow) => r.player?.userId === player.userId;
  const remove = () =>
    api(`/api/social/friends/${player.userId}`, { method: 'DELETE' });

  if (data.friends.some(isPlayer))
    return (
      <Button
        size={size}
        disabled={busy}
        onClick={() => run(remove, 'Friend removed.')}
      >
        Remove friend
      </Button>
    );

  if (data.outgoing.some(isPlayer))
    return (
      <Button
        size={size}
        disabled={busy}
        onClick={() => run(remove, 'Friend request cancelled.')}
      >
        Cancel request
      </Button>
    );

  const incoming = data.incoming.find(isPlayer);
  if (incoming) {
    const answer = (action: 'accept' | 'reject') => () =>
      api(`/api/social/friends/requests/${incoming.id}/${action}`, {
        method: 'POST',
      });
    return (
      <>
        <Button
          size={size}
          variant="primary"
          disabled={busy}
          onClick={() => run(answer('accept'), 'Friend added.')}
        >
          {size === 'sm' ? 'Accept' : 'Accept request'}
        </Button>
        <Button
          size={size}
          variant="ghost"
          disabled={busy}
          onClick={() => run(answer('reject'), 'Friend request declined.')}
        >
          Decline
        </Button>
      </>
    );
  }

  return (
    <Button
      size={size}
      variant={size === 'sm' ? 'secondary' : 'primary'}
      disabled={busy}
      onClick={() =>
        run(
          () =>
            api('/api/social/friends/requests', {
              method: 'POST',
              body: { username: player.username },
            }),
          'Friend request sent.',
        )
      }
    >
      {size === 'sm' ? 'Add' : 'Add friend'}
    </Button>
  );
}
