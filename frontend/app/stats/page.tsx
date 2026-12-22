'use client';

import { AppShell } from '@/components/AppShell';
import {
  ErrorText,
  PageHeader,
  Spinner,
  Stat,
  pct,
  titleCase,
} from '@/components/ui/bits';
import { useApi } from '@/lib/hooks';
import { useAuth } from '@/lib/stores/auth';
import type { Profile } from '@/lib/types';
import { useSearchParams } from 'next/navigation';
import { Suspense } from 'react';

interface Stats {
  profile: Profile;
  ratingHistory: { at: string; rating: number }[];
  recentForm: ('W' | 'L')[];
  byMode: Record<string, { played: number; won: number }>;
  averages: { ballsPerMatch: number; foulRate: number; potRate: number };
  sampleSize: number;
}

export default function StatsPage() {
  return (
    <AppShell>
      <Suspense>
        <StatsView />
      </Suspense>
    </AppShell>
  );
}

function StatsView() {
  const mine = useAuth((s) => s.profile!.username);
  const username = useSearchParams().get('u') ?? mine;
  const { data, error, loading } = useApi<Stats>(
    `/api/users/${encodeURIComponent(username)}/stats`,
  );
  if (loading && !data) return <Spinner />;
  if (error || !data) return <ErrorText>{error || 'No statistics.'}</ErrorText>;
  const p = data.profile;

  return (
    <div className="space-y-6">
      <PageHeader
        title={
          username === mine
            ? 'Your statistics'
            : `${p.displayName}’s statistics`
        }
        subtitle={`Based on all ${p.totalMatches} counted matches; trends use the last ${data.sampleSize}.`}
      />
      <section className="panel grid grid-cols-2 gap-6 p-6 sm:grid-cols-4">
        <Stat label="Rating" value={p.rating} hint={p.rank} />
        <Stat
          label="Win rate"
          value={pct(p.winRate)}
          hint={`${p.wins}W · ${p.losses}L`}
        />
        <Stat
          label="Pot rate"
          value={pct(data.averages.potRate)}
          hint="Balls pocketed per shot"
        />
        <Stat
          label="Foul rate"
          value={pct(data.averages.foulRate)}
          hint="Fouls per shot"
        />
        <Stat
          label="Balls per match"
          value={data.averages.ballsPerMatch.toFixed(1)}
        />
        <Stat label="Total shots" value={p.stats?.shots ?? 0} />
        <Stat label="Best streak" value={p.highestWinStreak} />
        <Stat label="Level" value={p.level} hint={`${p.xp} XP`} />
      </section>

      <div className="grid gap-6 lg:grid-cols-2">
        <section className="panel p-6">
          <h2 className="font-semibold">Rating history (ranked)</h2>
          <RatingChart points={data.ratingHistory} />
        </section>
        <section className="panel p-6">
          <h2 className="font-semibold">Recent form</h2>
          <div className="mt-4 flex flex-wrap gap-1.5">
            {data.recentForm.length === 0 && (
              <p className="text-sm text-ink-400">No games yet.</p>
            )}
            {data.recentForm.map((r, i) => (
              <span
                key={i}
                className={`flex size-8 items-center justify-center rounded-lg text-sm font-bold ${r === 'W' ? 'bg-felt-500/20 text-felt-400' : 'bg-danger/15 text-danger'}`}
              >
                {r}
              </span>
            ))}
          </div>
          <h2 className="mt-8 font-semibold">By mode</h2>
          <table className="mt-3 w-full text-sm">
            <thead className="text-left text-ink-400">
              <tr>
                <th className="pb-2 font-medium">Mode</th>
                <th className="pb-2 text-right font-medium">Played</th>
                <th className="pb-2 text-right font-medium">Won</th>
                <th className="pb-2 text-right font-medium">Rate</th>
              </tr>
            </thead>
            <tbody className="num">
              {Object.entries(data.byMode).map(([k, v]) => (
                <tr key={k} className="border-t border-ink-800">
                  <td className="py-2">
                    {k === 'online'
                      ? 'Online'
                      : `${k.startsWith('ai') ? 'AI' : 'Computer'} · ${titleCase(k.split(':')[1] ?? '')}`}
                  </td>
                  <td className="py-2 text-right">{v.played}</td>
                  <td className="py-2 text-right">{v.won}</td>
                  <td className="py-2 text-right">{pct(v.won / v.played)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </section>
      </div>
    </div>
  );
}

function RatingChart({ points }: { points: { at: string; rating: number }[] }) {
  if (points.length < 2)
    return (
      <p className="mt-4 text-sm text-ink-400">
        Play a few ranked matches to see your rating over time.
      </p>
    );
  const W = 600;
  const H = 200;
  const vals = points.map((p) => p.rating);
  const min = Math.min(...vals) - 20;
  const max = Math.max(...vals) + 20;
  const x = (i: number) => (i / (points.length - 1)) * (W - 40) + 30;
  const y = (v: number) => H - 20 - ((v - min) / (max - min)) * (H - 40);
  const d = points
    .map(
      (p, i) => `${i ? 'L' : 'M'}${x(i).toFixed(1)},${y(p.rating).toFixed(1)}`,
    )
    .join(' ');
  return (
    <svg
      viewBox={`0 0 ${W} ${H}`}
      className="mt-4 w-full"
      role="img"
      aria-label={`Rating from ${vals[0]} to ${vals[vals.length - 1]}`}
    >
      {[min, (min + max) / 2, max].map((v) => (
        <g key={v}>
          <line x1={30} x2={W - 10} y1={y(v)} y2={y(v)} stroke="#252a31" />
          <text x={0} y={y(v) + 4} fontSize="11" fill="#7c8591">
            {Math.round(v)}
          </text>
        </g>
      ))}
      <path
        d={d}
        fill="none"
        stroke="#cfaa62"
        strokeWidth="2.5"
        strokeLinejoin="round"
      />
      <circle
        cx={x(points.length - 1)}
        cy={y(vals[vals.length - 1])}
        r="4"
        fill="#cfaa62"
      />
    </svg>
  );
}
