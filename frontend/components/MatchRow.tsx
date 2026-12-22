import type { MatchSummary } from '@/lib/types';
import Link from 'next/link';
import { timeAgo, titleCase } from './ui/bits';

export function MatchRow({
  m,
  compact = false,
}: {
  m: MatchSummary;
  compact?: boolean;
}) {
  const me = m.players.find((p) => p.seat === m.mySeat);
  const opp = m.players.find((p) => p.seat !== m.mySeat);
  const result = m.status === 'VOID' ? 'Void' : m.won ? 'Win' : 'Loss';
  const tone =
    m.status === 'VOID'
      ? 'text-ink-400'
      : m.won
        ? 'text-felt-400'
        : 'text-danger';
  const mode =
    m.gameMode === 'online'
      ? m.ranked
        ? 'Ranked'
        : titleCase(m.queue)
      : `${m.gameMode === 'ai' ? 'AI' : 'Computer'} · ${titleCase(m.difficulty ?? '')}`;
  return (
    <div className="flex items-center gap-3 py-3">
      <span className={`w-10 shrink-0 text-sm font-bold ${tone}`}>
        {result}
      </span>
      <div className="min-w-0 flex-1">
        <div className="truncate text-sm">
          vs{' '}
          {opp?.kind === 'human' ? (
            <Link
              href={`/profile/${opp.username}`}
              className="font-semibold hover:text-brass-200"
            >
              {opp.username}
            </Link>
          ) : (
            <span className="font-semibold">{opp?.username}</span>
          )}
        </div>
        <div className="truncate text-xs text-ink-400">
          {mode}
          {!compact && m.result ? ` · ${m.result}` : ''}
          {!m.counted && m.status !== 'VOID' ? ' · not counted' : ''}
        </div>
      </div>
      <div className="text-right">
        {me && m.ranked && m.counted && (
          <div
            className={`num text-sm font-semibold ${me.ratingChange >= 0 ? 'text-felt-400' : 'text-danger'}`}
          >
            {me.ratingChange >= 0 ? '+' : ''}
            {me.ratingChange}
          </div>
        )}
        {me && me.xpEarned > 0 && (
          <div className="num text-xs text-brass-400">+{me.xpEarned} XP</div>
        )}
        {m.completedAt && (
          <div className="text-[11px] text-ink-400">
            {timeAgo(m.completedAt)}
          </div>
        )}
      </div>
    </div>
  );
}
