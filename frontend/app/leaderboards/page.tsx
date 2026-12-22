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
  pct,
} from '@/components/ui/bits';
import { useApi } from '@/lib/hooks';
import { useAuth } from '@/lib/stores/auth';
import Link from 'next/link';
import { useState } from 'react';

const CATS = [
  { id: 'rating', label: 'Skill rating', fmt: (v: number) => String(v) },
  { id: 'wins', label: 'Most wins', fmt: (v: number) => String(v) },
  { id: 'winRate', label: 'Win rate', fmt: (v: number) => pct(v) },
  { id: 'streak', label: 'Longest streak', fmt: (v: number) => String(v) },
  { id: 'matches', label: 'Most matches', fmt: (v: number) => String(v) },
  { id: 'xp', label: 'Most XP', fmt: (v: number) => v.toLocaleString() },
] as const;

interface Entry {
  position: number;
  userId: string;
  username: string;
  displayName: string;
  avatar: string | null;
  rank: string;
  rating: number;
  level: number;
  wins: number;
  losses: number;
  totalMatches: number;
  winRate: number;
  value: number;
}

export default function LeaderboardsPage() {
  return (
    <AppShell>
      <Boards />
    </AppShell>
  );
}

function Boards() {
  const myId = useAuth((s) => s.user!.id);
  const [category, setCategory] =
    useState<(typeof CATS)[number]['id']>('rating');
  const [season, setSeason] = useState('all-time');
  const [page, setPage] = useState(1);
  const [search, setSearch] = useState('');
  const [query, setQuery] = useState('');
  const seasons = useApi<{
    seasons: { id: string; name: string; active: boolean }[];
  }>('/api/leaderboards/seasons');
  const qs = new URLSearchParams({
    category,
    season,
    page: String(page),
    ...(query ? { search: query } : {}),
  });
  const { data, error, loading } = useApi<{
    entries: Entry[];
    page: number;
    pages: number;
    total: number;
    me: { position: number; value: number } | null;
  }>(`/api/leaderboards?${qs}`);
  const cat = CATS.find((c) => c.id === category)!;

  return (
    <div>
      <PageHeader
        title="Leaderboards"
        subtitle={
          category === 'winRate'
            ? 'Win rate requires at least 10 matches.'
            : 'Updated after every match.'
        }
        actions={
          <select
            value={season}
            onChange={(e) => {
              setSeason(e.target.value);
              setPage(1);
            }}
            aria-label="Season"
          >
            <option value="all-time">All time</option>
            <option value="current">Current season</option>
            {seasons.data?.seasons
              .filter((s) => !s.active)
              .map((s) => (
                <option key={s.id} value={s.id}>
                  {s.name}
                </option>
              ))}
          </select>
        }
      />
      <div className="mb-4 flex flex-wrap gap-2" role="tablist">
        {CATS.map((c) => (
          <button
            key={c.id}
            role="tab"
            aria-selected={c.id === category}
            onClick={() => {
              setCategory(c.id);
              setPage(1);
            }}
            className={`rounded-full border px-3.5 py-1.5 text-sm font-medium ${c.id === category ? 'border-brass-500 bg-brass-500/10 text-brass-200' : 'border-ink-700 text-ink-300 hover:text-ink-100'}`}
          >
            {c.label}
          </button>
        ))}
      </div>
      <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
        <form
          onSubmit={(e) => {
            e.preventDefault();
            setQuery(search.trim());
            setPage(1);
          }}
          className="flex gap-2"
        >
          <input
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search players"
            aria-label="Search players"
            className="w-56"
          />
          <Button type="submit">Search</Button>
          {query && (
            <Button
              variant="ghost"
              onClick={() => {
                setSearch('');
                setQuery('');
              }}
            >
              Clear
            </Button>
          )}
        </form>
        {data?.me && (
          <div className="text-sm text-ink-400">
            Your position:{' '}
            <b className="num text-brass-200">#{data.me.position}</b> ·{' '}
            {cat.fmt(data.me.value)}
          </div>
        )}
      </div>
      <ErrorText>{error}</ErrorText>
      <div className="panel overflow-x-auto">
        {loading && !data ? (
          <div className="p-6">
            <Spinner />
          </div>
        ) : !data?.entries.length ? (
          <div className="p-6">
            <Empty title="Nobody here yet">
              Play some matches to claim the top spot.
            </Empty>
          </div>
        ) : (
          <table className="w-full min-w-[640px] text-sm">
            <thead className="border-b border-ink-800 text-left text-ink-400">
              <tr>
                <th className="w-14 px-4 py-3 font-medium">#</th>
                <th className="px-4 py-3 font-medium">Player</th>
                <th className="px-4 py-3 font-medium">Tier</th>
                <th className="px-4 py-3 text-right font-medium">Rating</th>
                <th className="px-4 py-3 text-right font-medium">W–L</th>
                <th className="px-4 py-3 text-right font-medium">
                  {cat.label}
                </th>
              </tr>
            </thead>
            <tbody className="num">
              {data.entries.map((e) => (
                <tr
                  key={e.userId}
                  className={`border-b border-ink-800/60 last:border-0 ${e.userId === myId ? 'bg-brass-500/[0.06]' : ''}`}
                >
                  <td
                    className={`px-4 py-3 font-semibold ${e.position <= 3 ? 'text-brass-400' : 'text-ink-400'}`}
                  >
                    {e.position}
                  </td>
                  <td className="px-4 py-3">
                    <Link
                      href={`/profile/${e.username}`}
                      className="flex items-center gap-3 hover:text-brass-200"
                    >
                      <Avatar src={e.avatar} name={e.displayName} size={30} />
                      <span className="font-medium">{e.displayName}</span>
                      <span className="text-xs text-ink-400">Lv {e.level}</span>
                    </Link>
                  </td>
                  <td className="px-4 py-3">
                    <RankBadge rank={e.rank} />
                  </td>
                  <td className="px-4 py-3 text-right">{e.rating}</td>
                  <td className="px-4 py-3 text-right text-ink-300">
                    {e.wins}–{e.losses}
                  </td>
                  <td className="px-4 py-3 text-right font-semibold">
                    {cat.fmt(e.value)}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>
      {data && data.pages > 1 && (
        <div className="mt-4 flex items-center justify-center gap-3">
          <Button
            size="sm"
            disabled={page <= 1}
            onClick={() => setPage(page - 1)}
          >
            Previous
          </Button>
          <span className="num text-sm text-ink-400">
            Page {data.page} of {data.pages}
          </span>
          <Button
            size="sm"
            disabled={page >= data.pages}
            onClick={() => setPage(page + 1)}
          >
            Next
          </Button>
        </div>
      )}
    </div>
  );
}
