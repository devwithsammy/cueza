'use client';

import { useRouter } from '@/lib/navigation';
import { useAuth } from '@/lib/stores/auth';
import { useNotifications } from '@/lib/stores/notifications';
import { AnimatePresence, motion } from 'framer-motion';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { CoffeeLink } from './CoffeeLink';
import { DesktopNotice } from './DesktopNotice';
import { Logo } from './Logo';
import { Avatar, RankBadge, Spinner, timeAgo } from './ui/bits';
import { ButtonLink } from './ui/Button';

const NAV = [
  { href: '/lobby', label: 'Lobby' },
  { href: '/play', label: 'Play' },
  { href: '/rooms', label: 'Rooms' },
  { href: '/leaderboards', label: 'Leaderboards' },
  { href: '/friends', label: 'Friends' },
];

/** Signed-in layout: top bar on desktop, bottom tab bar on phones. Redirects guests to /login. */
export function AppShell({
  children,
  wide = false,
  full = false,
  bare = false,
}: {
  children: ReactNode;
  wide?: boolean;
  /** Use the whole window width with slim padding (the game table). */
  full?: boolean;
  bare?: boolean;
}) {
  const { status, profile, user } = useAuth();
  const router = useRouter();
  const pathname = usePathname();
  const activeRoomId = useNotifications((s) => s.activeRoomId);

  useEffect(() => {
    if (status === 'guest')
      router.replace(`/login?next=${encodeURIComponent(pathname)}`);
  }, [status, router, pathname]);

  if (status !== 'authenticated' || !profile || !user) {
    return (
      <div className="flex min-h-dvh items-center justify-center">
        <Spinner label="Racking up…" />
      </div>
    );
  }

  return (
    <div className="flex min-h-dvh flex-col">
      {!bare && (
        <header className="sticky top-0 z-30 border-b border-ink-800/80 bg-ink-950/85 backdrop-blur">
          <div className="mx-auto flex h-16 max-w-7xl items-center gap-6 px-4 sm:px-6">
            <Logo href="/lobby" />
            <nav
              className="hidden items-center gap-1 md:flex"
              aria-label="Main"
            >
              {NAV.map((n) => (
                <Link
                  key={n.href}
                  href={n.href}
                  className={`rounded-lg px-3 py-2 text-sm font-medium transition-colors ${pathname.startsWith(n.href) ? 'text-brass-200' : 'text-ink-300 hover:text-ink-100'}`}
                >
                  {n.label}
                </Link>
              ))}
            </nav>
            <div className="ml-auto flex items-center gap-2">
              <Bell />
              <UserMenu />
            </div>
          </div>
        </header>
      )}
      <DesktopNotice />
      {activeRoomId && !pathname.startsWith(`/game/${activeRoomId}`) && (
        <div className="border-b border-brass-700/40 bg-brass-500/10">
          <div className="mx-auto flex max-w-7xl items-center justify-between gap-4 px-4 py-2 text-sm sm:px-6">
            <span className="text-brass-200">You have a game in progress.</span>
            <ButtonLink
              href={`/game/${activeRoomId}`}
              size="sm"
              variant="primary"
            >
              Return to table
            </ButtonLink>
          </div>
        </div>
      )}
      <main
        className={`mx-auto w-full flex-1 px-4 pb-24 sm:px-6 ${full ? 'pt-4 md:pb-4' : `pt-8 md:pb-12 ${wide ? 'max-w-7xl' : 'max-w-6xl'}`}`}
      >
        {children}
      </main>
      {!bare && (
        <nav
          className="fixed inset-x-0 bottom-0 z-30 grid grid-cols-5 border-t border-ink-800 bg-ink-950/95 backdrop-blur md:hidden"
          aria-label="Main"
        >
          {NAV.map((n) => (
            <Link
              key={n.href}
              href={n.href}
              className={`py-3 text-center text-[11px] font-semibold ${pathname.startsWith(n.href) ? 'text-brass-200' : 'text-ink-400'}`}
            >
              {n.label}
            </Link>
          ))}
        </nav>
      )}
      <span className="sr-only">{profile.rank}</span>
    </div>
  );
}

function useOutside(onClose: () => void) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const h = (e: MouseEvent) =>
      ref.current && !ref.current.contains(e.target as Node) && onClose();
    document.addEventListener('mousedown', h);
    return () => document.removeEventListener('mousedown', h);
  }, [onClose]);
  return ref;
}

function Bell() {
  const [open, setOpen] = useState(false);
  const { items, unread, markRead } = useNotifications();
  const ref = useOutside(() => setOpen(false));
  return (
    <div className="relative" ref={ref}>
      <button
        className="relative flex size-10 items-center justify-center rounded-xl text-ink-300 hover:bg-ink-800 hover:text-ink-100"
        aria-label={`Notifications${unread ? `, ${unread} unread` : ''}`}
        onClick={() => {
          setOpen(!open);
          if (!open) void markRead().catch(() => undefined);
        }}
      >
        <svg
          viewBox="0 0 24 24"
          className="size-5"
          fill="none"
          stroke="currentColor"
          strokeWidth="1.8"
          aria-hidden
        >
          <path d="M6 8a6 6 0 1 1 12 0c0 7 3 9 3 9H3s3-2 3-9" />
          <path d="M10.3 21a1.94 1.94 0 0 0 3.4 0" />
        </svg>
        {unread > 0 && (
          <span className="absolute right-1.5 top-1.5 size-2.5 rounded-full bg-brass-400 ring-2 ring-ink-950" />
        )}
      </button>
      <AnimatePresence>
        {open && (
          <motion.div
            initial={{ opacity: 0, y: -6 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -6 }}
            className="panel absolute right-0 top-12 z-40 w-80 overflow-hidden shadow-2xl shadow-black/50"
          >
            <div className="border-b border-ink-800 px-4 py-3 label">
              Notifications
            </div>
            <ul className="max-h-96 overflow-y-auto">
              {items.length === 0 && (
                <li className="px-4 py-6 text-center text-sm text-ink-400">
                  Nothing yet.
                </li>
              )}
              {items.map((n) => (
                <li
                  key={n.id}
                  className="border-b border-ink-800/60 px-4 py-3 text-sm last:border-0"
                >
                  <NotificationText n={n} onNavigate={() => setOpen(false)} />
                  <div className="mt-1 text-xs text-ink-400">
                    {timeAgo(n.createdAt)}
                  </div>
                </li>
              ))}
            </ul>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}

function NotificationText({
  n,
  onNavigate,
}: {
  n: { type: string; data: Record<string, any> };
  onNavigate: () => void;
}) {
  if (n.type === 'friend-request')
    return (
      <p>
        <b>{n.data.from}</b> sent you a friend request.{' '}
        <Link
          href="/friends"
          onClick={onNavigate}
          className="text-brass-200 underline"
        >
          Respond
        </Link>
      </p>
    );
  if (n.type === 'friend-accepted')
    return (
      <p>
        <b>{n.data.from}</b> accepted your friend request.
      </p>
    );
  if (n.type === 'match-invite')
    return (
      <p>
        <b>{n.data.from}</b> invited you to a private match.{' '}
        <Link
          href={`/rooms/private?code=${n.data.code}`}
          onClick={onNavigate}
          className="text-brass-200 underline"
        >
          Join
        </Link>
      </p>
    );
  return <p>{n.data.text ?? 'Notification'}</p>;
}

function UserMenu() {
  const [open, setOpen] = useState(false);
  const { profile, user, logout } = useAuth();
  const router = useRouter();
  const ref = useOutside(() => setOpen(false));
  if (!profile || !user) return null;
  const links = [
    { href: `/profile/${profile.username}`, label: 'Profile' },
    { href: '/stats', label: 'Statistics' },
    { href: '/matches', label: 'Match history' },
    { href: '/settings', label: 'Settings' },
    ...(user.role === 'admin' ? [{ href: '/admin', label: 'Admin' }] : []),
  ];
  return (
    <div className="relative" ref={ref}>
      <button
        onClick={() => setOpen(!open)}
        className="flex items-center gap-2.5 rounded-xl py-1 pl-1 pr-2 hover:bg-ink-800"
        aria-haspopup="menu"
        aria-expanded={open}
      >
        <Avatar src={profile.avatar} name={profile.displayName} size={32} />
        <span className="hidden text-left sm:block">
          <span className="block text-sm font-semibold leading-tight">
            {profile.displayName}
          </span>
          <span className="num block text-xs leading-tight text-ink-400">
            {profile.rating} · Lv {profile.level}
          </span>
        </span>
      </button>
      <AnimatePresence>
        {open && (
          <motion.div
            role="menu"
            initial={{ opacity: 0, y: -6 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -6 }}
            className="panel absolute right-0 top-12 z-40 w-56 overflow-hidden bg-ink-950/95 p-1.5 shadow-2xl shadow-black/50"
          >
            <div className="px-3 py-2">
              <RankBadge rank={profile.rank} />
            </div>
            {links.map((l) => (
              <Link
                key={l.href}
                href={l.href}
                onClick={() => setOpen(false)}
                role="menuitem"
                className="block rounded-lg px-3 py-2 text-sm text-ink-300 hover:bg-ink-800 hover:text-ink-100"
              >
                {l.label}
              </Link>
            ))}
            <CoffeeLink
              role="menuitem"
              onClick={() => setOpen(false)}
              className="flex rounded-lg px-3 py-2 text-sm text-brass-200 hover:bg-ink-800"
            />
            <button
              role="menuitem"
              className="block w-full rounded-lg px-3 py-2 text-left text-sm text-ink-300 hover:bg-ink-800 hover:text-ink-100"
              onClick={async () => {
                await logout();
                router.push('/');
              }}
            >
              Sign out
            </button>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}
