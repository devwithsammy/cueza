'use client';

import { AppShell } from '@/components/AppShell';
import { MatchRow } from '@/components/MatchRow';
import { ButtonLink } from '@/components/ui/Button';
import {
  Avatar,
  Empty,
  RankBadge,
  Spinner,
  Stat,
  XpBar,
  pct,
} from '@/components/ui/bits';
import { useApi } from '@/lib/hooks';
import { useAuth } from '@/lib/stores/auth';
import type { MatchSummary, PlayerCard, RoomPlayer } from '@/lib/types';
import { motion } from 'framer-motion';
import Link from 'next/link';

const MODES = [
  {
    href: '/play/online',
    title: 'Play Online',
    text: 'Ranked or casual matchmaking against real players.',
    accent: 'from-brass-500/25',
  },
  {
    href: '/play?mode=computer',
    title: 'Play Computer',
    text: 'A classic rule-based opponent. Easy to Expert.',
    accent: 'from-felt-500/25',
  },
  {
    href: '/play?mode=ai',
    title: 'Play AI',
    text: 'A search-based player that simulates its shots. Beginner to Master.',
    accent: 'from-[#2457b8]/25',
  },
];

export default function LobbyPage() {
  return (
    <AppShell>
      <Lobby />
    </AppShell>
  );
}

function Lobby() {
  const profile = useAuth((s) => s.profile!);
  const user = useAuth((s) => s.user!);
  const rooms = useApi<{
    rooms: { id: string; host: RoomPlayer; createdAt: number }[];
  }>('/api/rooms/public', 5000);
  const friends = useApi<{ friends: { player: PlayerCard }[] }>(
    '/api/social/friends',
    20000,
  );
  const matches = useApi<{ matches: MatchSummary[] }>('/api/matches?page=1');
  const board = useApi<{
    entries: {
      position: number;
      username: string;
      displayName: string;
      avatar: string | null;
      rating: number;
      rank: string;
    }[];
    me: { position: number } | null;
  }>('/api/leaderboards?category=rating');
  const daily =
    profile.daily?.day === new Date().toISOString().slice(0, 10)
      ? profile.daily
      : { matches: 0, wins: 0, claimed: [] as string[] };
  const online = friends.data?.friends.filter((f) => f.player?.online) ?? [];

  return (
    <div className="space-y-8">
      {!user.emailVerified && (
        <div className="rounded-xl border border-brass-700/40 bg-brass-500/10 px-4 py-3 text-sm text-brass-200">
          Please verify your email address.{' '}
          <Link href="/settings#account" className="underline">
            Resend the link
          </Link>
        </div>
      )}

      <section className="panel grid gap-6 p-6 md:grid-cols-[auto_1fr_auto] md:items-center">
        <div className="flex items-center gap-4">
          <Avatar src={profile.avatar} name={profile.displayName} size={64} />
          <div>
            <div className="font-display text-2xl font-semibold">
              {profile.displayName}
            </div>
            <div className="mt-1 flex items-center gap-2 text-sm text-ink-400">
              <RankBadge rank={profile.rank} />
              <span className="num">{profile.rating} rating</span>
              {board.data?.me && (
                <span className="num">· #{board.data.me.position}</span>
              )}
            </div>
          </div>
        </div>
        <div className="md:px-6">
          <XpBar
            xp={profile.xp}
            floor={profile.levelFloorXp}
            next={profile.nextLevelXp}
            level={profile.level}
          />
        </div>
        <div className="grid grid-cols-3 gap-6">
          <Stat label="Wins" value={profile.wins} />
          <Stat label="Win rate" value={pct(profile.winRate)} />
          <Stat
            label="Streak"
            value={profile.winStreak}
            hint={`Best ${profile.highestWinStreak}`}
          />
        </div>
      </section>

      <section className="grid gap-4 md:grid-cols-3">
        {MODES.map((m, i) => (
          <motion.div
            key={m.href}
            initial={{ opacity: 0, y: 10 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ delay: i * 0.06 }}
          >
            <Link
              href={m.href}
              className={`group block h-full rounded-2xl border border-ink-800 bg-gradient-to-br ${m.accent} to-ink-900 to-60% p-6 transition-colors hover:border-ink-600`}
            >
              <div className="font-display text-2xl font-semibold group-hover:text-brass-200">
                {m.title}
              </div>
              <p className="mt-2 text-sm text-ink-400">{m.text}</p>
              <span className="mt-6 inline-block text-sm font-semibold text-brass-400">
                Play →
              </span>
            </Link>
          </motion.div>
        ))}
      </section>

      <div className="grid gap-6 lg:grid-cols-3">
        <section className="panel p-5 lg:col-span-2">
          <div className="mb-3 flex items-center justify-between">
            <h2 className="font-semibold">Open rooms</h2>
            <div className="flex gap-2">
              <ButtonLink href="/rooms/private" size="sm" variant="ghost">
                Private room
              </ButtonLink>
              <ButtonLink href="/rooms" size="sm">
                Browse all
              </ButtonLink>
            </div>
          </div>
          {rooms.loading && !rooms.data ? (
            <Spinner />
          ) : rooms.data?.rooms.length ? (
            <ul className="divide-y divide-ink-800">
              {rooms.data.rooms.slice(0, 5).map((r) => (
                <li key={r.id} className="flex items-center gap-3 py-2.5">
                  <Avatar
                    src={r.host.avatar}
                    name={r.host.displayName}
                    size={32}
                  />
                  <span className="flex-1 truncate text-sm font-medium">
                    {r.host.displayName}
                  </span>
                  <span className="num text-xs text-ink-400">
                    {r.host.rating}
                  </span>
                  <ButtonLink
                    href={`/rooms?join=${r.id}`}
                    size="sm"
                    variant="felt"
                  >
                    Join
                  </ButtonLink>
                </li>
              ))}
            </ul>
          ) : (
            <Empty title="No open rooms right now">
              Create one from the rooms page, or try matchmaking.
            </Empty>
          )}
        </section>

        <section className="panel p-5">
          <div className="mb-3 flex items-center justify-between">
            <h2 className="font-semibold">Daily challenges</h2>
            <span className="text-xs text-ink-400">Resets 00:00 UTC</span>
          </div>
          <ul className="space-y-3 text-sm">
            <li className="flex items-center justify-between">
              <span>Win a match</span>
              <span
                className={
                  daily.claimed.includes('first-win')
                    ? 'font-semibold text-felt-400'
                    : 'num text-ink-400'
                }
              >
                {daily.claimed.includes('first-win')
                  ? 'Done'
                  : `${Math.min(1, daily.wins)}/1`}
              </span>
            </li>
            <li className="flex items-center justify-between">
              <span>Play 3 matches</span>
              <span
                className={
                  daily.claimed.includes('three-matches')
                    ? 'font-semibold text-felt-400'
                    : 'num text-ink-400'
                }
              >
                {daily.claimed.includes('three-matches')
                  ? 'Done'
                  : `${Math.min(3, daily.matches)}/3`}
              </span>
            </li>
          </ul>
          <h2 className="mb-3 mt-6 font-semibold">Friends online</h2>
          {online.length ? (
            <ul className="space-y-2">
              {online.slice(0, 6).map((f) => (
                <li
                  key={f.player.userId}
                  className="flex items-center gap-2.5 text-sm"
                >
                  <Avatar
                    src={f.player.avatar}
                    name={f.player.displayName}
                    size={28}
                    online
                  />
                  <Link
                    href={`/profile/${f.player.username}`}
                    className="flex-1 truncate hover:text-brass-200"
                  >
                    {f.player.displayName}
                  </Link>
                </li>
              ))}
            </ul>
          ) : (
            <p className="text-sm text-ink-400">
              None of your friends are online.{' '}
              <Link href="/friends" className="text-brass-200 underline">
                Find friends
              </Link>
            </p>
          )}
        </section>

        <section className="panel p-5 lg:col-span-2">
          <div className="mb-1 flex items-center justify-between">
            <h2 className="font-semibold">Recent matches</h2>
            <ButtonLink href="/matches" size="sm" variant="ghost">
              History
            </ButtonLink>
          </div>
          {matches.data?.matches.length ? (
            <div className="divide-y divide-ink-800">
              {matches.data.matches.slice(0, 5).map((m) => (
                <MatchRow key={m.id} m={m} compact />
              ))}
            </div>
          ) : matches.loading ? (
            <Spinner />
          ) : (
            <Empty title="No matches yet">Your games will show up here.</Empty>
          )}
        </section>

        <section className="panel p-5">
          <div className="mb-3 flex items-center justify-between">
            <h2 className="font-semibold">Top players</h2>
            <ButtonLink href="/leaderboards" size="sm" variant="ghost">
              All
            </ButtonLink>
          </div>
          {board.data?.entries.length ? (
            <ol className="space-y-2.5">
              {board.data.entries.slice(0, 5).map((e) => (
                <li
                  key={e.username}
                  className="flex items-center gap-2.5 text-sm"
                >
                  <span className="num w-5 text-ink-400">{e.position}</span>
                  <Avatar src={e.avatar} name={e.displayName} size={26} />
                  <Link
                    href={`/profile/${e.username}`}
                    className="flex-1 truncate hover:text-brass-200"
                  >
                    {e.displayName}
                  </Link>
                  <span className="num font-semibold">{e.rating}</span>
                </li>
              ))}
            </ol>
          ) : (
            <p className="text-sm text-ink-400">No ranked games played yet.</p>
          )}
        </section>
      </div>
    </div>
  );
}
