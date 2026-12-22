'use client';

import { AppShell } from '@/components/AppShell';
import { Button } from '@/components/ui/Button';
import {
  Avatar,
  Empty,
  ErrorText,
  PageHeader,
  RankBadge,
  Spinner,
} from '@/components/ui/bits';
import { api, errorMessage } from '@/lib/api';
import { useApi } from '@/lib/hooks';
import type { PlayerCard } from '@/lib/types';
import Link from 'next/link';
import { useState, type FormEvent } from 'react';

interface FriendRow {
  id: string;
  status: string;
  player: PlayerCard;
}

export default function FriendsPage() {
  return (
    <AppShell>
      <Friends />
    </AppShell>
  );
}

function Friends() {
  const { data, error, loading, reload } = useApi<{
    friends: FriendRow[];
    incoming: FriendRow[];
    outgoing: FriendRow[];
  }>('/api/social/friends', 15000);
  const blocks = useApi<{ blocked: PlayerCard[] }>('/api/social/blocks');
  const [results, setResults] = useState<PlayerCard[] | null>(null);
  const [msg, setMsg] = useState('');
  const [err, setErr] = useState('');

  const act = async (fn: () => Promise<unknown>, done?: string) => {
    setErr('');
    setMsg('');
    try {
      await fn();
      if (done) setMsg(done);
      await Promise.all([reload(), blocks.reload()]);
    } catch (e) {
      setErr(errorMessage(e));
    }
  };

  const search = async (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const q = String(new FormData(e.currentTarget).get('q') ?? '').trim();
    if (q.length < 2) return setErr('Type at least two characters.');
    setErr('');
    try {
      setResults(
        (
          await api<{ players: PlayerCard[] }>(
            `/api/users/search?q=${encodeURIComponent(q)}`,
          )
        ).players,
      );
    } catch (e2) {
      setErr(errorMessage(e2));
    }
  };

  const friendIds = new Set(data?.friends.map((f) => f.player?.userId));

  return (
    <div>
      <PageHeader
        title="Friends"
        subtitle="Add players you enjoy playing, see who is online and invite them to private rooms."
      />
      <div className="grid gap-6 lg:grid-cols-[1fr_22rem]">
        <div className="space-y-6">
          {!!data?.incoming.length && (
            <section className="panel p-5">
              <h2 className="font-semibold">Requests</h2>
              <ul className="mt-3 divide-y divide-ink-800">
                {data.incoming.map((r) => (
                  <li key={r.id} className="flex items-center gap-3 py-3">
                    <PlayerLine p={r.player} />
                    <Button
                      size="sm"
                      variant="primary"
                      onClick={() =>
                        act(
                          () =>
                            api(`/api/social/friends/requests/${r.id}/accept`, {
                              method: 'POST',
                            }),
                          'Friend added.',
                        )
                      }
                    >
                      Accept
                    </Button>
                    <Button
                      size="sm"
                      variant="ghost"
                      onClick={() =>
                        act(() =>
                          api(`/api/social/friends/requests/${r.id}/reject`, {
                            method: 'POST',
                          }),
                        )
                      }
                    >
                      Decline
                    </Button>
                  </li>
                ))}
              </ul>
            </section>
          )}
          <section className="panel p-5">
            <h2 className="font-semibold">Your friends</h2>
            {loading && !data ? (
              <Spinner />
            ) : data?.friends.length ? (
              <ul className="mt-3 divide-y divide-ink-800">
                {data.friends.map((f) => (
                  <li key={f.id} className="flex items-center gap-3 py-3">
                    <PlayerLine p={f.player} />
                    <Button
                      size="sm"
                      variant="ghost"
                      onClick={() =>
                        act(
                          () =>
                            api(`/api/social/friends/${f.player.userId}`, {
                              method: 'DELETE',
                            }),
                          'Friend removed.',
                        )
                      }
                    >
                      Remove
                    </Button>
                  </li>
                ))}
              </ul>
            ) : (
              <div className="mt-3">
                <Empty title="No friends yet">
                  Search for players by username to add them.
                </Empty>
              </div>
            )}
          </section>
          {!!data?.outgoing.length && (
            <section className="panel p-5">
              <h2 className="font-semibold">Sent requests</h2>
              <ul className="mt-3 divide-y divide-ink-800">
                {data.outgoing.map((r) => (
                  <li key={r.id} className="flex items-center gap-3 py-3">
                    <PlayerLine p={r.player} />
                    <span className="text-xs text-ink-400">Pending</span>
                  </li>
                ))}
              </ul>
            </section>
          )}
        </div>
        <aside className="space-y-6">
          <section className="panel p-5">
            <h2 className="font-semibold">Find players</h2>
            <form onSubmit={search} className="mt-3 flex gap-2">
              <input
                name="q"
                placeholder="Username"
                className="min-w-0 flex-1"
                aria-label="Search by username"
              />
              <Button type="submit">Search</Button>
            </form>
            {msg && <p className="mt-3 text-sm text-felt-400">{msg}</p>}
            <div className="mt-3">
              <ErrorText>{err || error}</ErrorText>
            </div>
            {results && (
              <ul className="mt-3 space-y-2">
                {results.length === 0 && (
                  <li className="text-sm text-ink-400">No players found.</li>
                )}
                {results.map((p) => (
                  <li key={p.userId} className="flex items-center gap-2">
                    <PlayerLine p={p} />
                    {!friendIds.has(p.userId) && (
                      <Button
                        size="sm"
                        onClick={() =>
                          act(
                            () =>
                              api('/api/social/friends/requests', {
                                method: 'POST',
                                body: { username: p.username },
                              }),
                            'Request sent.',
                          )
                        }
                      >
                        Add
                      </Button>
                    )}
                  </li>
                ))}
              </ul>
            )}
          </section>
          <section className="panel p-5">
            <h2 className="font-semibold">Blocked players</h2>
            {blocks.data?.blocked.length ? (
              <ul className="mt-3 space-y-2">
                {blocks.data.blocked.map((p) => (
                  <li key={p.userId} className="flex items-center gap-2">
                    <PlayerLine p={p} />
                    <Button
                      size="sm"
                      variant="ghost"
                      onClick={() =>
                        act(
                          () =>
                            api(`/api/social/blocks/${p.userId}`, {
                              method: 'DELETE',
                            }),
                          'Unblocked.',
                        )
                      }
                    >
                      Unblock
                    </Button>
                  </li>
                ))}
              </ul>
            ) : (
              <p className="mt-2 text-sm text-ink-400">
                Nobody. Blocked players cannot message you, friend you or join
                your rooms.
              </p>
            )}
          </section>
        </aside>
      </div>
    </div>
  );
}

function PlayerLine({ p }: { p: PlayerCard }) {
  if (!p) return <span className="flex-1 text-ink-400">Unknown player</span>;
  return (
    <Link
      href={`/profile/${p.username}`}
      className="flex min-w-0 flex-1 items-center gap-3 hover:text-brass-200"
    >
      <Avatar src={p.avatar} name={p.displayName} size={36} online={p.online} />
      <span className="min-w-0">
        <span className="block truncate font-medium">{p.displayName}</span>
        <span className="flex items-center gap-2 text-xs text-ink-400">
          <span className="num">{p.rating}</span>
          <RankBadge rank={p.rank} />
        </span>
      </span>
    </Link>
  );
}
