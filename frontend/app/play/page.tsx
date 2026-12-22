'use client';

import { AppShell } from '@/components/AppShell';
import { Button } from '@/components/ui/Button';
import { ErrorText, PageHeader } from '@/components/ui/bits';
import { errorMessage } from '@/lib/api';
import { useRouter } from '@/lib/navigation';
import { request } from '@/lib/socket';
import type { Room } from '@/lib/types';
import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import { Suspense, useState } from 'react';

const COMPUTER = [
  {
    id: 'easy',
    label: 'Easy',
    text: 'Picks a likely pot without checking it. Strokes are loose.',
  },
  {
    id: 'medium',
    label: 'Medium',
    text: 'Takes the best pot after checking it will not scratch.',
  },
  {
    id: 'hard',
    label: 'Hard',
    text: 'Varies speed and spin to leave itself the next shot.',
  },
  {
    id: 'expert',
    label: 'Expert',
    text: 'Plays english and safeties, and tests each option several times.',
  },
];
const AI = [
  {
    id: 'beginner',
    label: 'Beginner',
    text: 'Simulates a handful of direct pots once each.',
  },
  {
    id: 'intermediate',
    label: 'Intermediate',
    text: 'Adds draw shots and averages two noisy samples.',
  },
  {
    id: 'advanced',
    label: 'Advanced',
    text: 'Considers banks and safeties; weighs the opponent’s reply.',
  },
  {
    id: 'professional',
    label: 'Professional',
    text: 'Full spin range, more samples, very accurate stroke.',
  },
  {
    id: 'master',
    label: 'Master',
    text: 'Looks a shot ahead before committing. Rarely misses.',
  },
];

export default function PlayPage() {
  return (
    <AppShell>
      <Suspense>
        <Play />
      </Suspense>
    </AppShell>
  );
}

function Play() {
  const params = useSearchParams();
  const router = useRouter();
  const [mode, setMode] = useState<'computer' | 'ai'>(
    params.get('mode') === 'ai' ? 'ai' : 'computer',
  );
  const [difficulty, setDifficulty] = useState(
    mode === 'ai' ? 'intermediate' : 'medium',
  );
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const levels = mode === 'ai' ? AI : COMPUTER;

  const start = async () => {
    setBusy(true);
    setError('');
    try {
      const res = await request<{ room: Room; reconnectToken: string }>(
        'room:create-solo',
        { mode, difficulty },
      );
      sessionStorage.setItem(`rt:${res.room.id}`, res.reconnectToken);
      router.push(`/game/${res.room.id}`);
    } catch (e) {
      setError(errorMessage(e));
      setBusy(false);
    }
  };

  return (
    <div>
      <PageHeader
        title="Choose a game"
        subtitle="Online games earn rating. Every completed game earns XP."
      />
      <div className="grid gap-4 md:grid-cols-3">
        {/* A link to matchmaking, not a selectable mode, so it never looks selected */}
        <Link
          href="/play/online"
          className="rounded-2xl border border-ink-800 bg-ink-900 p-6 text-left transition-colors hover:border-ink-600"
        >
          <span className="flex items-center justify-between font-display text-2xl">
            Online
            <span aria-hidden className="text-ink-400">
              →
            </span>
          </span>
          <span className="mt-1 block text-sm text-ink-400">
            Ranked or casual matchmaking
          </span>
        </Link>
        {(['computer', 'ai'] as const).map((m) => (
          <button
            key={m}
            onClick={() => {
              setMode(m);
              setDifficulty(m === 'ai' ? 'intermediate' : 'medium');
            }}
            className={`rounded-2xl border p-6 text-left transition-colors ${mode === m ? 'border-brass-500 bg-brass-500/10' : 'border-ink-800 bg-ink-900 hover:border-ink-600'}`}
            aria-pressed={mode === m}
          >
            <span className="block font-display text-2xl">
              {m === 'ai' ? 'AI' : 'Computer'}
            </span>
            <span className="mt-1 block text-sm text-ink-400">
              {m === 'ai'
                ? 'Search-based planner'
                : 'Classic rule-based player'}
            </span>
          </button>
        ))}
      </div>

      <section className="panel mt-6 p-6">
        <h2 className="font-semibold">Difficulty</h2>
        <div className="mt-4 grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
          {levels.map((l) => (
            <button
              key={l.id}
              onClick={() => setDifficulty(l.id)}
              aria-pressed={difficulty === l.id}
              className={`rounded-xl border p-4 text-left transition-colors ${difficulty === l.id ? 'border-felt-500 bg-felt-950/60' : 'border-ink-800 hover:border-ink-600'}`}
            >
              <span className="font-semibold">{l.label}</span>
              <span className="mt-1 block text-sm text-ink-400">{l.text}</span>
            </button>
          ))}
        </div>
        <div className="mt-6 flex items-center justify-end gap-4">
          <ErrorText>{error}</ErrorText>
          <Button variant="primary" size="lg" onClick={start} loading={busy}>
            Rack ’em
          </Button>
        </div>
      </section>
    </div>
  );
}
