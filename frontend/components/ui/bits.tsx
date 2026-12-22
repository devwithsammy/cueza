import type { ReactNode } from 'react';
import { AVATARS } from './avatars';

const RANK_STYLES: Record<string, string> = {
  Rookie: 'text-ink-300 border-ink-600',
  Amateur: 'text-ink-100 border-ink-600',
  Contender: 'text-felt-400 border-felt-700',
  Skilled: 'text-felt-400 border-felt-500',
  Professional: 'text-brass-200 border-brass-700',
  Elite: 'text-brass-400 border-brass-500',
  Master: 'text-brass-400 border-brass-400',
  Grandmaster: 'text-ink-950 bg-brass-400 border-brass-400',
};

export function RankBadge({
  rank,
  className = '',
}: {
  rank: string;
  className?: string;
}) {
  return (
    <span
      className={`inline-flex items-center rounded-md border px-1.5 py-0.5 text-[11px] font-semibold uppercase tracking-wider ${RANK_STYLES[rank] ?? 'text-ink-300 border-ink-600'} ${className}`}
    >
      {rank}
    </span>
  );
}

export function Avatar({
  src,
  name,
  size = 40,
  online,
}: {
  /** Avatar id from AVATARS. Anything else falls back to initials. */
  src?: string | null;
  name: string;
  size?: number;
  online?: boolean;
}) {
  const avatar = src ? AVATARS[src] : undefined;
  const initials =
    name
      .replace(/[^a-zA-Z0-9]/g, '')
      .slice(0, 2)
      .toUpperCase() || '?';
  return (
    <span
      className="relative inline-flex shrink-0"
      style={{ width: size, height: size }}
    >
      {avatar ? (
        <svg
          viewBox="0 0 64 64"
          className="size-full rounded-full ring-1 ring-ink-700"
          aria-hidden
        >
          {avatar.art}
        </svg>
      ) : (
        <span
          className="flex size-full items-center justify-center rounded-full bg-gradient-to-br from-felt-700 to-felt-950 font-semibold text-brass-200 ring-1 ring-ink-700"
          style={{ fontSize: size * 0.36 }}
          aria-hidden
        >
          {initials}
        </span>
      )}
      {online !== undefined && (
        <span
          className={`absolute -bottom-0.5 -right-0.5 size-3 rounded-full ring-2 ring-ink-900 ${online ? 'bg-ok' : 'bg-ink-600'}`}
          title={online ? 'Online' : 'Offline'}
        />
      )}
    </span>
  );
}

export function XpBar({
  xp,
  floor,
  next,
  level,
}: {
  xp: number;
  floor: number;
  next: number;
  level: number;
}) {
  const pct = Math.max(
    0,
    Math.min(100, ((xp - floor) / Math.max(1, next - floor)) * 100),
  );
  return (
    <div>
      <div className="mb-1.5 flex items-baseline justify-between text-xs">
        <span className="font-semibold text-ink-100">Level {level}</span>
        <span className="num text-ink-400">
          {xp - floor} / {next - floor} XP
        </span>
      </div>
      <div className="h-1.5 overflow-hidden rounded-full bg-ink-800">
        <div
          className="h-full rounded-full bg-gradient-to-r from-brass-700 to-brass-400 transition-[width] duration-700"
          style={{ width: `${pct}%` }}
        />
      </div>
    </div>
  );
}

export function Spinner({ label }: { label?: string }) {
  return (
    <div className="flex items-center gap-3 text-sm text-ink-400" role="status">
      <span
        className="size-4 animate-spin rounded-full border-2 border-ink-600 border-t-brass-400"
        aria-hidden
      />
      {label ?? 'Loading…'}
    </div>
  );
}

export function PageHeader({
  title,
  subtitle,
  actions,
}: {
  title: string;
  subtitle?: ReactNode;
  actions?: ReactNode;
}) {
  return (
    <header className="mb-8 flex flex-wrap items-end justify-between gap-4">
      <div>
        <h1 className="font-display text-3xl font-semibold tracking-tight text-ink-100 sm:text-4xl">
          {title}
        </h1>
        {subtitle && <p className="mt-2 max-w-2xl text-ink-400">{subtitle}</p>}
      </div>
      {actions && <div className="flex flex-wrap gap-2">{actions}</div>}
    </header>
  );
}

export function ErrorText({ children }: { children?: ReactNode }) {
  if (!children) return null;
  return (
    <p
      className="rounded-lg border border-danger/30 bg-danger/10 px-3 py-2 text-sm text-danger"
      role="alert"
    >
      {children}
    </p>
  );
}

export function Empty({
  title,
  children,
}: {
  title: string;
  children?: ReactNode;
}) {
  return (
    <div className="rounded-xl border border-dashed border-ink-700 px-6 py-10 text-center">
      <p className="font-medium text-ink-100">{title}</p>
      {children && <div className="mt-1 text-sm text-ink-400">{children}</div>}
    </div>
  );
}

export function Stat({
  label,
  value,
  hint,
}: {
  label: string;
  value: ReactNode;
  hint?: ReactNode;
}) {
  return (
    <div>
      <div className="label">{label}</div>
      <div className="num mt-1 text-2xl font-semibold text-ink-100">
        {value}
      </div>
      {hint && <div className="mt-0.5 text-xs text-ink-400">{hint}</div>}
    </div>
  );
}

export const pct = (v: number) => `${Math.round(v * 100)}%`;

export function timeAgo(date: string | number | Date) {
  const s = Math.max(
    1,
    Math.round((Date.now() - new Date(date).getTime()) / 1000),
  );
  if (s < 60) return `${s}s ago`;
  if (s < 3600) return `${Math.round(s / 60)}m ago`;
  if (s < 86400) return `${Math.round(s / 3600)}h ago`;
  return `${Math.round(s / 86400)}d ago`;
}

export const titleCase = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);
