'use client';

import { AppShell } from '@/components/AppShell';
import { MatchRow } from '@/components/MatchRow';
import { Button } from '@/components/ui/Button';
import {
  ErrorText,
  PageHeader,
  Spinner,
  Stat,
  timeAgo,
} from '@/components/ui/bits';
import { api, errorMessage } from '@/lib/api';
import { useApi } from '@/lib/hooks';
import { useRouter } from '@/lib/navigation';
import { useAuth } from '@/lib/stores/auth';
import type { MatchSummary } from '@/lib/types';
import { useEffect, useState } from 'react';

const TABS = [
  'Overview',
  'Users',
  'Matches',
  'Reports',
  'Integrity',
  'Live',
  'Economy',
  'Seasons',
] as const;
type Tab = (typeof TABS)[number];

export default function AdminPage() {
  return (
    <AppShell wide>
      <Admin />
    </AppShell>
  );
}

function Admin() {
  const role = useAuth((s) => s.user?.role);
  const router = useRouter();
  const [tab, setTab] = useState<Tab>('Overview');
  useEffect(() => {
    if (role && role !== 'admin') router.replace('/lobby');
  }, [role, router]);
  if (role !== 'admin') return null;
  return (
    <div>
      <PageHeader title="Administration" />
      <div className="mb-6 flex flex-wrap gap-2" role="tablist">
        {TABS.map((t) => (
          <button
            key={t}
            role="tab"
            aria-selected={t === tab}
            onClick={() => setTab(t)}
            className={`rounded-full border px-3.5 py-1.5 text-sm ${t === tab ? 'border-brass-500 bg-brass-500/10 text-brass-200' : 'border-ink-700 text-ink-300 hover:text-ink-100'}`}
          >
            {t}
          </button>
        ))}
      </div>
      {tab === 'Overview' && <Overview />}
      {tab === 'Users' && <Users />}
      {tab === 'Matches' && <Matches />}
      {tab === 'Reports' && <Reports />}
      {tab === 'Integrity' && <Integrity />}
      {tab === 'Live' && <Live />}
      {tab === 'Economy' && <Economy />}
      {tab === 'Seasons' && <Seasons />}
    </div>
  );
}

function Overview() {
  const { data, error } = useApi<any>('/api/admin/stats', 10000);
  if (error) return <ErrorText>{error}</ErrorText>;
  if (!data) return <Spinner />;
  return (
    <div className="panel grid grid-cols-2 gap-6 p-6 md:grid-cols-4">
      <Stat
        label="Players"
        value={data.users}
        hint={`+${data.newUsers} in 24h`}
      />
      <Stat label="Online now" value={data.online} />
      <Stat label="Live rooms" value={data.activeRooms} />
      <Stat
        label="Matches"
        value={data.matches}
        hint={`${data.matchesToday} in 24h`}
      />
      <Stat label="Open reports" value={data.openReports} />
      <Stat label="Integrity flags" value={data.flags} />
      <Stat label="Ranked queue" value={data.queue?.ranked?.waiting ?? 0} />
      <Stat label="Casual queue" value={data.queue?.casual?.waiting ?? 0} />
      {data.byMode?.map((m: { _id: string; count: number }) => (
        <Stat key={m._id} label={`${m._id} games`} value={m.count} />
      ))}
    </div>
  );
}

function Users() {
  const [q, setQ] = useState('');
  const [query, setQuery] = useState('');
  const [page, setPage] = useState(1);
  const [err, setErr] = useState('');
  const { data, reload } = useApi<{
    users: any[];
    pages: number;
    total: number;
  }>(
    `/api/admin/users?page=${page}${query ? `&q=${encodeURIComponent(query)}` : ''}`,
  );
  const setStatus = async (id: string, status: 'active' | 'suspended') => {
    setErr('');
    try {
      const reason =
        status === 'suspended' ? 'Violation of the rules' : undefined;
      await api(`/api/admin/users/${id}/status`, {
        method: 'PATCH',
        body: { status, reason },
      });
      await reload();
    } catch (e) {
      setErr(errorMessage(e));
    }
  };
  return (
    <div className="space-y-4">
      <form
        onSubmit={(e) => {
          e.preventDefault();
          setQuery(q);
          setPage(1);
        }}
        className="flex gap-2"
      >
        <input
          value={q}
          onChange={(e) => setQ(e.target.value)}
          placeholder="Username or email"
          className="w-72"
          aria-label="Search users"
        />
        <Button type="submit">Search</Button>
      </form>
      <ErrorText>{err}</ErrorText>
      <div className="panel overflow-x-auto">
        <table className="w-full min-w-[760px] text-sm">
          <thead className="border-b border-ink-800 text-left text-ink-400">
            <tr>
              {[
                'User',
                'Email',
                'Role',
                'Rating',
                'Matches',
                'Joined',
                'Status',
                '',
              ].map((h) => (
                <th key={h} className="px-4 py-3 font-medium">
                  {h}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {data?.users.map((u) => (
              <tr key={u.id} className="border-b border-ink-800/60">
                <td className="px-4 py-2.5 font-medium">{u.username}</td>
                <td className="px-4 py-2.5 text-ink-300">
                  {u.email}
                  {!u.emailVerified && (
                    <span className="ml-1 text-xs text-ink-400">
                      (unverified)
                    </span>
                  )}
                </td>
                <td className="px-4 py-2.5">{u.role}</td>
                <td className="num px-4 py-2.5">{u.rating}</td>
                <td className="num px-4 py-2.5">{u.totalMatches}</td>
                <td className="px-4 py-2.5 text-ink-400">
                  {timeAgo(u.createdAt)}
                </td>
                <td
                  className={`px-4 py-2.5 ${u.status === 'suspended' ? 'text-danger' : 'text-felt-400'}`}
                >
                  {u.status}
                </td>
                <td className="px-4 py-2.5 text-right">
                  {u.status === 'active' ? (
                    <Button
                      size="sm"
                      variant="danger"
                      onClick={() => setStatus(u.id, 'suspended')}
                    >
                      Suspend
                    </Button>
                  ) : (
                    <Button size="sm" onClick={() => setStatus(u.id, 'active')}>
                      Reactivate
                    </Button>
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {data && data.pages > 1 && (
        <div className="flex gap-2">
          <Button
            size="sm"
            disabled={page <= 1}
            onClick={() => setPage(page - 1)}
          >
            Previous
          </Button>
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

function Matches() {
  const [page, setPage] = useState(1);
  const { data } = useApi<{ matches: MatchSummary[]; pages: number }>(
    `/api/admin/matches?page=${page}`,
  );
  if (!data) return <Spinner />;
  return (
    <div className="space-y-4">
      <div className="panel divide-y divide-ink-800 px-5">
        {data.matches.map((m) => (
          <div key={m.id} className="py-1">
            <MatchRow m={{ ...m, mySeat: 0, won: m.winnerSeat === 0 }} />
            <div className="pb-2 text-xs text-ink-400">
              {m.players.map((p) => p.username).join(' vs ')} · {m.status} ·{' '}
              {m.counted ? 'counted' : 'not counted'}
            </div>
          </div>
        ))}
      </div>
      <div className="flex gap-2">
        <Button
          size="sm"
          disabled={page <= 1}
          onClick={() => setPage(page - 1)}
        >
          Previous
        </Button>
        <Button
          size="sm"
          disabled={page >= data.pages}
          onClick={() => setPage(page + 1)}
        >
          Next
        </Button>
      </div>
    </div>
  );
}

function Reports() {
  const [status, setStatus] = useState<'open' | 'actioned' | 'dismissed'>(
    'open',
  );
  const { data, reload } = useApi<{ reports: any[] }>(
    `/api/admin/reports?status=${status}`,
  );
  const [err, setErr] = useState('');
  const resolve = async (id: string, s: 'actioned' | 'dismissed') => {
    try {
      await api(`/api/admin/reports/${id}`, {
        method: 'PATCH',
        body: { status: s },
      });
      await reload();
    } catch (e) {
      setErr(errorMessage(e));
    }
  };
  const suspend = async (userId: string) => {
    try {
      await api(`/api/admin/users/${userId}/status`, {
        method: 'PATCH',
        body: { status: 'suspended', reason: 'Reported by players' },
      });
      await reload();
    } catch (e) {
      setErr(errorMessage(e));
    }
  };
  return (
    <div className="space-y-4">
      <select
        value={status}
        onChange={(e) => setStatus(e.target.value as typeof status)}
        aria-label="Report status"
      >
        <option value="open">Open</option>
        <option value="actioned">Actioned</option>
        <option value="dismissed">Dismissed</option>
      </select>
      <ErrorText>{err}</ErrorText>
      <div className="panel divide-y divide-ink-800">
        {data?.reports.length === 0 && (
          <p className="p-5 text-sm text-ink-400">No reports.</p>
        )}
        {data?.reports.map((r) => (
          <div key={r.id} className="flex flex-wrap items-start gap-4 p-5">
            <div className="min-w-0 flex-1 text-sm">
              <div>
                <b>{r.reporter.username}</b> reported{' '}
                <b>{r.reported.username}</b> for{' '}
                <span className="text-brass-200">{r.reason}</span> ·{' '}
                {timeAgo(r.createdAt)}
              </div>
              {r.details && <p className="mt-1 text-ink-300">{r.details}</p>}
              {r.reported.status === 'suspended' && (
                <p className="mt-1 text-xs text-danger">Account suspended</p>
              )}
            </div>
            {status === 'open' && (
              <div className="flex gap-2">
                {r.reported.status !== 'suspended' && (
                  <Button
                    size="sm"
                    variant="danger"
                    onClick={() => suspend(r.reported.id)}
                  >
                    Suspend
                  </Button>
                )}
                <Button size="sm" onClick={() => resolve(r.id, 'actioned')}>
                  Mark actioned
                </Button>
                <Button
                  size="sm"
                  variant="ghost"
                  onClick={() => resolve(r.id, 'dismissed')}
                >
                  Dismiss
                </Button>
              </div>
            )}
          </div>
        ))}
      </div>
    </div>
  );
}

function Integrity() {
  const { data, reload } = useApi<{ flags: any[] }>('/api/admin/flags');
  return (
    <div className="panel divide-y divide-ink-800">
      {data?.flags.length === 0 && (
        <p className="p-5 text-sm text-ink-400">No unreviewed flags.</p>
      )}
      {data?.flags.map((f) => (
        <div key={f.id} className="flex items-start gap-4 p-4 text-sm">
          <div className="min-w-0 flex-1">
            <div>
              <span className="font-semibold text-brass-200">{f.type}</span> ·{' '}
              {f.user?.username ?? 'unknown'} · {timeAgo(f.createdAt)}
            </div>
            <pre className="mt-1 overflow-x-auto text-xs text-ink-400">
              {JSON.stringify(f.details)}
            </pre>
          </div>
          <Button
            size="sm"
            variant="ghost"
            onClick={async () => {
              await api(`/api/admin/flags/${f.id}/review`, { method: 'POST' });
              await reload();
            }}
          >
            Reviewed
          </Button>
        </div>
      ))}
    </div>
  );
}

function Live() {
  const rooms = useApi<{ rooms: any[] }>('/api/admin/rooms', 5000);
  const mm = useApi<{
    pools: Record<string, { waiting: number; oldestWaitMs: number }>;
  }>('/api/admin/matchmaking', 5000);
  return (
    <div className="space-y-6">
      <div className="panel grid grid-cols-2 gap-6 p-6">
        {Object.entries(mm.data?.pools ?? {}).map(([pool, s]) => (
          <Stat
            key={pool}
            label={`${pool} queue`}
            value={s.waiting}
            hint={
              s.waiting
                ? `Longest wait ${Math.round(s.oldestWaitMs / 1000)}s`
                : undefined
            }
          />
        ))}
      </div>
      <div className="panel overflow-x-auto">
        <table className="w-full min-w-[640px] text-sm">
          <thead className="border-b border-ink-800 text-left text-ink-400">
            <tr>
              {['Room', 'Status', 'Type', 'Players', 'Shots', 'Opened'].map(
                (h) => (
                  <th key={h} className="px-4 py-3 font-medium">
                    {h}
                  </th>
                ),
              )}
            </tr>
          </thead>
          <tbody>
            {rooms.data?.rooms.map((r) => (
              <tr key={r.id} className="border-b border-ink-800/60">
                <td className="px-4 py-2.5 font-mono text-xs text-ink-400">
                  {r.id.slice(0, 8)}
                </td>
                <td className="px-4 py-2.5">{r.status}</td>
                <td className="px-4 py-2.5">
                  {r.visibility}
                  {r.ranked ? ' · ranked' : ''}
                </td>
                <td className="px-4 py-2.5">
                  {r.players
                    .map(
                      (p: any) =>
                        `${p.username}${p.connected ? '' : ' (offline)'}`,
                    )
                    .join(' vs ')}
                </td>
                <td className="num px-4 py-2.5">{r.shots}</td>
                <td className="px-4 py-2.5 text-ink-400">
                  {timeAgo(r.createdAt)}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
        {rooms.data?.rooms.length === 0 && (
          <p className="p-5 text-sm text-ink-400">No live rooms.</p>
        )}
      </div>
    </div>
  );
}

const XP_FIELDS: [string, string][] = [
  ['completeMatch', 'Completing a match'],
  ['win', 'Winning'],
  ['upsetPer100', 'Upset bonus per 100 rating'],
  ['upsetMax', 'Upset bonus cap'],
  ['streakPerWin', 'Streak bonus per win'],
  ['streakMax', 'Streak bonus cap'],
  ['dailyFirstWin', 'Daily: first win'],
  ['dailyThreeMatches', 'Daily: play 3 matches'],
  ['minShotsForXp', 'Minimum shots for XP'],
  ['maxPairGamesPerDay', 'Counted games per pair / 24h'],
  ['levelBase', 'Level curve base'],
];

function Economy() {
  const { data, reload } = useApi<{
    xp: Record<string, any>;
    ranks: { name: string; minRating: number }[];
  }>('/api/admin/settings');
  const [xp, setXp] = useState<Record<string, any> | null>(null);
  const [ranks, setRanks] = useState<
    { name: string; minRating: number }[] | null
  >(null);
  const [msg, setMsg] = useState('');
  const [err, setErr] = useState('');
  useEffect(() => {
    if (data) {
      setXp(data.xp);
      setRanks(data.ranks);
    }
  }, [data]);
  if (!xp || !ranks) return <Spinner />;
  const save = async () => {
    setMsg('');
    setErr('');
    try {
      const numeric = Object.fromEntries(
        XP_FIELDS.map(([k]) => [k, Number(xp[k])]),
      );
      await api('/api/admin/settings', {
        method: 'PUT',
        body: { xp: { ...numeric, botMultiplier: xp.botMultiplier }, ranks },
      });
      await reload();
      setMsg('Settings saved. They apply to matches that finish from now on.');
    } catch (e) {
      setErr(errorMessage(e));
    }
  };
  return (
    <div className="grid gap-6 lg:grid-cols-2">
      <section className="panel p-6">
        <h2 className="font-semibold">XP rewards</h2>
        <div className="mt-4 grid gap-3 sm:grid-cols-2">
          {XP_FIELDS.map(([k, label]) => (
            <label key={k} className="text-sm">
              <span className="mb-1 block text-ink-400">{label}</span>
              <input
                type="number"
                value={xp[k]}
                onChange={(e) => setXp({ ...xp, [k]: e.target.value })}
                className="w-full"
              />
            </label>
          ))}
        </div>
        <h3 className="mt-6 text-sm font-semibold">Bot XP multipliers</h3>
        <div className="mt-2 grid grid-cols-3 gap-2">
          {Object.entries(xp.botMultiplier ?? {}).map(([k, v]) => (
            <label key={k} className="text-xs">
              <span className="mb-1 block text-ink-400">{k}</span>
              <input
                type="number"
                step="0.05"
                value={v as number}
                onChange={(e) =>
                  setXp({
                    ...xp,
                    botMultiplier: {
                      ...xp.botMultiplier,
                      [k]: Number(e.target.value),
                    },
                  })
                }
                className="w-full"
              />
            </label>
          ))}
        </div>
      </section>
      <section className="panel p-6">
        <h2 className="font-semibold">Rank tiers</h2>
        <p className="mt-1 text-sm text-ink-400">
          Minimum rating for each tier. The first must start at 0.
        </p>
        <ul className="mt-4 space-y-2">
          {ranks.map((r, i) => (
            <li key={i} className="flex gap-2">
              <input
                value={r.name}
                onChange={(e) =>
                  setRanks(
                    ranks.map((x, j) =>
                      j === i ? { ...x, name: e.target.value } : x,
                    ),
                  )
                }
                className="flex-1"
                aria-label="Tier name"
              />
              <input
                type="number"
                value={r.minRating}
                onChange={(e) =>
                  setRanks(
                    ranks.map((x, j) =>
                      j === i ? { ...x, minRating: Number(e.target.value) } : x,
                    ),
                  )
                }
                className="w-28"
                aria-label="Minimum rating"
              />
              <Button
                variant="ghost"
                onClick={() => setRanks(ranks.filter((_, j) => j !== i))}
                aria-label="Remove tier"
              >
                ×
              </Button>
            </li>
          ))}
        </ul>
        <Button
          size="sm"
          className="mt-3"
          onClick={() =>
            setRanks([
              ...ranks,
              {
                name: 'New tier',
                minRating: (ranks.at(-1)?.minRating ?? 0) + 100,
              },
            ])
          }
        >
          Add tier
        </Button>
        <div className="mt-6 flex items-center gap-3">
          <Button variant="primary" onClick={save}>
            Save economy settings
          </Button>
          {msg && <span className="text-sm text-felt-400">{msg}</span>}
        </div>
        <div className="mt-3">
          <ErrorText>{err}</ErrorText>
        </div>
      </section>
    </div>
  );
}

function Seasons() {
  const { data, reload } = useApi<{ seasons: any[] }>('/api/admin/seasons');
  const [name, setName] = useState('');
  const [confirm, setConfirm] = useState(false);
  const [err, setErr] = useState('');
  return (
    <div className="space-y-6">
      <section className="panel p-6">
        <h2 className="font-semibold">Start a new season</h2>
        <p className="mt-1 text-sm text-ink-400">
          Seasonal leaderboards start fresh. All-time statistics, ratings and
          previous seasons are kept.
        </p>
        <div className="mt-4 flex flex-wrap gap-2">
          <input
            value={name}
            onChange={(e) => setName(e.target.value)}
            placeholder="Season name (optional)"
            className="w-72"
          />
          {confirm ? (
            <>
              <Button
                variant="danger"
                onClick={async () => {
                  try {
                    await api('/api/admin/seasons', {
                      method: 'POST',
                      body: name ? { name } : {},
                    });
                    setConfirm(false);
                    setName('');
                    await reload();
                  } catch (e) {
                    setErr(errorMessage(e));
                  }
                }}
              >
                Yes, start it now
              </Button>
              <Button variant="ghost" onClick={() => setConfirm(false)}>
                Cancel
              </Button>
            </>
          ) : (
            <Button variant="primary" onClick={() => setConfirm(true)}>
              Start new season
            </Button>
          )}
        </div>
        <div className="mt-3">
          <ErrorText>{err}</ErrorText>
        </div>
      </section>
      <section className="panel divide-y divide-ink-800">
        {data?.seasons.map((s) => (
          <div
            key={s._id}
            className="flex items-center justify-between p-4 text-sm"
          >
            <span className="font-medium">{s.name}</span>
            <span className="text-ink-400">
              {new Date(s.startsAt).toLocaleDateString()} –{' '}
              {s.endsAt ? new Date(s.endsAt).toLocaleDateString() : 'now'}{' '}
              {s.active && <span className="ml-2 text-felt-400">Active</span>}
            </span>
          </div>
        ))}
      </section>
    </div>
  );
}
