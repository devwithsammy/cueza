'use client';

import { AppShell } from '@/components/AppShell';
import { MatchRow } from '@/components/MatchRow';
import { Button } from '@/components/ui/Button';
import {
  Empty,
  ErrorText,
  PageHeader,
  Spinner,
  titleCase,
} from '@/components/ui/bits';
import { useApi } from '@/lib/hooks';
import type { MatchSummary } from '@/lib/types';
import { useState } from 'react';

export default function MatchesPage() {
  return (
    <AppShell>
      <History />
    </AppShell>
  );
}

function History() {
  const [mode, setMode] = useState<'all' | 'online' | 'computer' | 'ai'>('all');
  const [page, setPage] = useState(1);
  const [open, setOpen] = useState<string | null>(null);
  const { data, error, loading } = useApi<{
    matches: MatchSummary[];
    page: number;
    pages: number;
    total: number;
  }>(`/api/matches?page=${page}&mode=${mode}`);

  return (
    <div>
      <PageHeader
        title="Match history"
        subtitle={data ? `${data.total} matches` : undefined}
      />
      <div className="mb-4 flex flex-wrap gap-2">
        {(['all', 'online', 'computer', 'ai'] as const).map((m) => (
          <button
            key={m}
            onClick={() => {
              setMode(m);
              setPage(1);
            }}
            aria-pressed={m === mode}
            className={`rounded-full border px-3.5 py-1.5 text-sm ${m === mode ? 'border-brass-500 bg-brass-500/10 text-brass-200' : 'border-ink-700 text-ink-300'}`}
          >
            {m === 'ai' ? 'AI' : titleCase(m)}
          </button>
        ))}
      </div>
      <ErrorText>{error}</ErrorText>
      <div className="panel px-5">
        {loading && !data ? (
          <div className="py-6">
            <Spinner />
          </div>
        ) : data?.matches.length ? (
          <ul className="divide-y divide-ink-800">
            {data.matches.map((m) => (
              <li key={m.id}>
                <button
                  className="block w-full text-left"
                  onClick={() => setOpen(open === m.id ? null : m.id)}
                  aria-expanded={open === m.id}
                >
                  <MatchRow m={m} />
                </button>
                {open === m.id && <MatchDetail m={m} />}
              </li>
            ))}
          </ul>
        ) : (
          <div className="py-6">
            <Empty title="No matches">Finished games appear here.</Empty>
          </div>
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

function MatchDetail({ m }: { m: MatchSummary }) {
  const me = m.players.find((p) => p.seat === m.mySeat);
  return (
    <div className="mb-4 grid gap-4 rounded-xl border border-ink-800 bg-ink-950/50 p-4 text-sm sm:grid-cols-3">
      {m.players.map((p) => (
        <div key={p.seat}>
          <div className="font-semibold">
            {p.username}
            {m.winnerSeat === p.seat && (
              <span className="ml-2 text-xs text-brass-400">Winner</span>
            )}
          </div>
          <div className="num mt-1 text-ink-400">
            {p.shots} shots · {p.ballsPocketed} pocketed · {p.fouls} fouls
          </div>
          {p.ratingAfter !== null && m.ranked && (
            <div className="num text-ink-400">
              Rating {p.ratingBefore} → {p.ratingAfter}
            </div>
          )}
        </div>
      ))}
      <div>
        <div className="label">Your XP</div>
        <ul className="mt-1 space-y-0.5">
          {me?.xpBreakdown.length ? (
            me.xpBreakdown.map((b) => (
              <li key={b.label} className="flex justify-between">
                <span className="text-ink-300">{b.label}</span>
                <span className="num">+{b.amount}</span>
              </li>
            ))
          ) : (
            <li className="text-ink-400">None</li>
          )}
        </ul>
        <div className="mt-2 text-xs text-ink-400">
          {m.completedAt && new Date(m.completedAt).toLocaleString()} ·{' '}
          {m.shotCount} shots
        </div>
      </div>
    </div>
  );
}
