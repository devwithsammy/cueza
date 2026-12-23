'use client';

import { CoffeeLink } from '@/components/CoffeeLink';
import { DemoTable } from '@/components/game/DemoTable';
import { Logo } from '@/components/Logo';
import { buttonClass, ButtonLink } from '@/components/ui/Button';
import { useRouter } from '@/lib/navigation';
import { site } from '@/lib/site';
import { useAuth } from '@/lib/stores/auth';
import { motion } from 'framer-motion';
import { useEffect } from 'react';

const MODES = [
  {
    name: 'Online',
    detail:
      'Ranked matchmaking by skill rating, casual games, public rooms and private rooms with an invitation code.',
  },
  {
    name: 'Computer',
    detail:
      'A classic rule-based opponent that reads the table like a club player. Easy, Medium, Hard and Expert.',
  },
  {
    name: 'AI',
    detail:
      'A search-based player that simulates thousands of outcomes before it shoots. Beginner up to Master.',
  },
];

export default function Home() {
  const status = useAuth((s) => s.status);
  const router = useRouter();
  useEffect(() => {
    if (status === 'authenticated') router.replace('/lobby');
  }, [status, router]);

  return (
    <div className="min-h-dvh">
      <header className="mx-auto flex h-20 max-w-7xl items-center px-4 sm:px-6">
        <Logo />
        <div className="ml-auto flex gap-2">
          <ButtonLink href="/login" variant="ghost">
            Sign in
          </ButtonLink>
          <ButtonLink href="/register" variant="primary">
            Create account
          </ButtonLink>
        </div>
      </header>

      <section className="mx-auto max-w-7xl px-4 pt-10 sm:px-6 lg:pt-16">
        <motion.div
          initial={{ opacity: 0, y: 12 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.6 }}
          className="max-w-3xl"
        >
          <p className="label text-brass-400">8-ball · online · free</p>
          <h1 className="mt-4 font-display text-5xl font-semibold leading-[1.02] tracking-tight sm:text-6xl lg:text-7xl">
            Pool that respects
            <br />
            <span className="text-brass-200">your shot.</span>
          </h1>
          <p className="mt-6 max-w-xl text-lg text-ink-300">
            {site.description}
          </p>
          <div className="mt-8 flex flex-wrap gap-3">
            <ButtonLink href="/register" variant="primary" size="lg">
              Start playing
            </ButtonLink>
            <ButtonLink href="/login" size="lg">
              I have an account
            </ButtonLink>
          </div>
        </motion.div>
        <motion.div
          initial={{ opacity: 0, y: 30 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.8, delay: 0.15 }}
          className="mt-14"
        >
          <DemoTable />
        </motion.div>
      </section>

      <section className="mx-auto mt-24 grid max-w-7xl gap-10 px-4 sm:px-6 md:grid-cols-3">
        {site.features.map((f) => (
          <div key={f.title} className="border-t border-ink-800 pt-6">
            <h2 className="font-display text-xl font-semibold">{f.title}</h2>
            <p className="mt-2 text-ink-400">{f.text}</p>
          </div>
        ))}
      </section>

      <section className="mx-auto mt-24 max-w-7xl px-4 sm:px-6">
        <h2 className="font-display text-3xl font-semibold tracking-tight">
          Three ways to play
        </h2>
        <div className="mt-8 divide-y divide-ink-800 border-y border-ink-800">
          {MODES.map((m, i) => (
            <div
              key={m.name}
              className="grid gap-2 py-6 sm:grid-cols-[4rem_12rem_1fr] sm:items-baseline"
            >
              <span className="num font-display text-2xl text-brass-500">
                0{i + 1}
              </span>
              <span className="text-lg font-semibold">{m.name}</span>
              <span className="text-ink-400">{m.detail}</span>
            </div>
          ))}
        </div>
      </section>

      <footer className="mx-auto mt-24 max-w-7xl flex flex-wrap items-center justify-between gap-6 border-t border-ink-800 px-4 py-12 sm:px-6">
        <div>
          <Logo />
          <p className="mt-3 text-sm text-ink-400">
            {site.name} is {site.meaning}.
          </p>
        </div>
        <CoffeeLink className={buttonClass('secondary')} />
      </footer>
    </div>
  );
}
