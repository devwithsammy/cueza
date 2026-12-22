'use client';

import { ballColor } from '@/game/render';
import { api, errorMessage } from '@/lib/api';
import { request } from '@/lib/socket';
import { useGame } from '@/lib/stores/game';
import type { PlayerCard, Room, RoomPlayer } from '@/lib/types';
import { ballGroup, type GameState, type Seat } from '@tamatsuki/engine';
import { AnimatePresence, motion } from 'framer-motion';
import Link from 'next/link';
import { useEffect, useRef, useState, type FormEvent } from 'react';
import { Button, ButtonLink } from '../ui/Button';
import { Avatar, ErrorText, RankBadge, titleCase } from '../ui/bits';

export function MiniBall({
  id,
  size = 16,
  faded = false,
}: {
  id: number;
  size?: number;
  faded?: boolean;
}) {
  const stripe = id > 8;
  return (
    <span
      className={`relative inline-flex items-center justify-center overflow-hidden rounded-full ${faded ? 'opacity-25' : ''}`}
      style={{
        width: size,
        height: size,
        background: stripe ? '#f6f2e8' : ballColor(id),
      }}
      title={`${id}`}
    >
      {stripe && (
        <span
          className="absolute inset-x-0"
          style={{ top: '24%', bottom: '24%', background: ballColor(id) }}
        />
      )}
      <span
        className="relative rounded-full bg-[#f6f2e8] text-[8px] font-bold leading-none text-black"
        style={{
          width: size * 0.52,
          height: size * 0.52,
          display: 'grid',
          placeItems: 'center',
        }}
      >
        {size >= 18 ? id : ''}
      </span>
    </span>
  );
}

function useCountdown(deadline: number | null) {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    if (!deadline) return;
    const t = setInterval(() => setNow(Date.now()), 250);
    return () => clearInterval(t);
  }, [deadline]);
  return deadline ? Math.max(0, Math.ceil((deadline - now) / 1000)) : null;
}

export function PlayerPanel({
  player,
  game,
  active,
  deadline,
  isMe,
  align,
}: {
  player: RoomPlayer;
  game: GameState | null;
  active: boolean;
  deadline: number | null;
  isMe: boolean;
  align: 'left' | 'right';
}) {
  const secs = useCountdown(active ? deadline : null);
  const group = game?.groups[player.seat] ?? null;
  const ids =
    group === 'solids'
      ? [1, 2, 3, 4, 5, 6, 7]
      : group === 'stripes'
        ? [9, 10, 11, 12, 13, 14, 15]
        : [];
  const pocketed = new Set(
    game?.balls.filter((b) => b.pocketed).map((b) => b.id) ?? [],
  );
  const isBot = player.kind !== 'human';
  return (
    <div
      className={`flex min-w-0 flex-1 items-center gap-3 rounded-2xl border px-3 py-2.5 transition-colors ${active ? 'border-brass-500/60 bg-brass-500/[0.07]' : 'border-ink-800 bg-ink-900/70'} ${align === 'right' ? 'flex-row-reverse text-right' : ''}`}
    >
      <div className="relative">
        <Avatar
          src={player.avatar}
          name={player.displayName}
          size={44}
          online={isBot ? undefined : player.connected}
        />
        {active && secs !== null && (
          <span
            className={`num absolute -top-1.5 ${align === 'right' ? '-left-1.5' : '-right-1.5'} rounded-full px-1.5 text-[11px] font-bold ${secs <= 10 ? 'bg-danger text-white' : 'bg-brass-500 text-ink-950'}`}
          >
            {secs}
          </span>
        )}
      </div>
      <div className="min-w-0 flex-1">
        <div
          className={`flex items-center gap-2 ${align === 'right' ? 'justify-end' : ''}`}
        >
          <span className="truncate font-semibold">{player.displayName}</span>
          {isMe && (
            <span className="text-[10px] font-bold uppercase tracking-wider text-brass-400">
              You
            </span>
          )}
        </div>
        <div
          className={`mt-0.5 flex items-center gap-2 text-xs text-ink-400 ${align === 'right' ? 'justify-end' : ''}`}
        >
          {isBot ? (
            <span>{titleCase(player.difficulty ?? '')}</span>
          ) : (
            <>
              <span className="num">{player.rating}</span>
              <RankBadge rank={player.rank} />
            </>
          )}
          {!player.connected && !isBot && (
            <span className="text-danger">Reconnecting…</span>
          )}
        </div>
        <div
          className={`mt-1.5 flex h-4 gap-1 ${align === 'right' ? 'justify-end' : ''}`}
        >
          {group ? (
            [...ids, 8].map((id) =>
              id === 8 && ids.some((x) => !pocketed.has(x)) ? null : (
                <MiniBall key={id} id={id} size={14} faded={pocketed.has(id)} />
              ),
            )
          ) : (
            <span className="text-[11px] text-ink-400">
              {game?.isBreak ? 'Break' : 'Open table'}
            </span>
          )}
        </div>
      </div>
    </div>
  );
}

export function GameStatusLine({
  room,
  mySeat,
}: {
  room: Room;
  mySeat: Seat | null;
}) {
  const { lastOutcome, botThinking, playback } = useGame();
  const game = room.game!;
  const mover = room.players[game.turn];
  const mine = mySeat === game.turn;
  let text: string;
  if (playback) text = 'Balls rolling…';
  else if (botThinking) text = `${mover.displayName} is thinking…`;
  else if (mine)
    text = game.ballInHand
      ? `Ball in hand${game.ballInHand === 'kitchen' ? ' behind the head string' : ''}: place the cue ball`
      : game.isBreak
        ? 'Your break'
        : 'Your shot';
  else text = `${mover.displayName} to shoot`;
  const foul = lastOutcome && lastOutcome.fouls.length > 0 && !playback;
  return (
    <div className="flex min-h-8 flex-wrap items-center justify-center gap-x-3 gap-y-1 text-sm">
      <span
        className={
          mine && !playback ? 'font-semibold text-brass-200' : 'text-ink-300'
        }
      >
        {text}
      </span>
      {foul && (
        <span className="rounded-md bg-danger/15 px-2 py-0.5 text-xs font-semibold text-danger">
          {lastOutcome!.summary}
        </span>
      )}
      {!foul && lastOutcome?.groupAssigned && !playback && (
        <span className="rounded-md bg-felt-500/15 px-2 py-0.5 text-xs font-semibold text-felt-400">
          {room.players[lastOutcome.groupAssigned.seat].displayName} takes{' '}
          {lastOutcome.groupAssigned.group}
        </span>
      )}
    </div>
  );
}

export function Toasts() {
  const toasts = useGame((s) => s.toasts);
  return (
    <div
      className="pointer-events-none fixed inset-x-0 top-20 z-50 flex flex-col items-center gap-2 px-4"
      aria-live="polite"
    >
      <AnimatePresence>
        {toasts.map((t) => (
          <motion.div
            key={t.id}
            initial={{ opacity: 0, y: -8, scale: 0.98 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: -8 }}
            className={`rounded-xl border px-4 py-2 text-sm font-medium shadow-xl shadow-black/40 ${t.tone === 'foul' ? 'border-danger/40 bg-[#2a1513] text-danger' : t.tone === 'good' ? 'border-felt-500/40 bg-felt-950 text-felt-400' : 'border-ink-700 bg-ink-850 text-ink-100'}`}
          >
            {t.text}
          </motion.div>
        ))}
      </AnimatePresence>
    </div>
  );
}

const QUICK = [
  'Good luck!',
  'Nice shot!',
  'Unlucky!',
  'Well played.',
  'Rematch?',
];

export function ChatPanel({ roomId, myId }: { roomId: string; myId: string }) {
  const chat = useGame((s) => s.chat);
  const [error, setError] = useState('');
  const listRef = useRef<HTMLUListElement>(null);
  useEffect(() => {
    listRef.current?.scrollTo({ top: listRef.current.scrollHeight });
  }, [chat.length]);

  const send = async (text: string) => {
    setError('');
    try {
      await request('chat:message', { roomId, text });
    } catch (err) {
      setError(errorMessage(err));
    }
  };
  const submit = (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const input = e.currentTarget.elements.namedItem('msg') as HTMLInputElement;
    if (!input.value.trim()) return;
    void send(input.value);
    input.value = '';
  };

  return (
    <div className="panel flex h-full min-h-64 flex-col">
      <div className="border-b border-ink-800 px-4 py-2.5 label">
        Match chat
      </div>
      <ul
        ref={listRef}
        className="flex-1 space-y-2 overflow-y-auto px-4 py-3 text-sm"
        aria-live="polite"
      >
        {chat.length === 0 && (
          <li className="text-ink-400">Say hello. Be nice.</li>
        )}
        {chat.map((m) => (
          <li key={m.id}>
            <span
              className={`font-semibold ${m.userId === myId ? 'text-brass-200' : 'text-felt-400'}`}
            >
              {m.username}
            </span>{' '}
            <span className="text-ink-100">{m.text}</span>
          </li>
        ))}
      </ul>
      <div className="flex flex-wrap gap-1.5 px-3 pb-2">
        {QUICK.map((q) => (
          <button
            key={q}
            onClick={() => void send(q)}
            className="rounded-full border border-ink-700 px-2.5 py-1 text-xs text-ink-300 hover:border-ink-600 hover:text-ink-100"
          >
            {q}
          </button>
        ))}
      </div>
      <form
        onSubmit={submit}
        className="flex gap-2 border-t border-ink-800 p-3"
      >
        <input
          name="msg"
          maxLength={200}
          placeholder="Message"
          className="min-w-0 flex-1 py-2"
          autoComplete="off"
          aria-label="Chat message"
        />
        <Button type="submit" size="md">
          Send
        </Button>
      </form>
      {error && <p className="px-3 pb-3 text-xs text-danger">{error}</p>}
    </div>
  );
}

/** Before the break: players, readiness, connection, invitation code and friend invites. */
export function PreMatch({ room, myId }: { room: Room; myId: string }) {
  const me = room.players.find((p) => p.userId === myId);
  const secs = useCountdown(room.readyDeadline);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [copied, setCopied] = useState(false);

  const act = async (fn: () => Promise<unknown>) => {
    setBusy(true);
    setError('');
    try {
      await fn();
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setBusy(false);
    }
  };

  const seats: (RoomPlayer | null)[] = [
    room.players[0] ?? null,
    room.players[1] ?? null,
  ];
  return (
    <div className="mx-auto max-w-3xl">
      <div className="panel p-6 sm:p-8">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <div className="label">
              {room.visibility === 'matchmaking'
                ? room.ranked
                  ? 'Ranked match'
                  : 'Casual match'
                : `${titleCase(room.visibility)} room`}
            </div>
            <h1 className="mt-1 font-display text-2xl font-semibold">
              {room.status === 'WAITING'
                ? 'Waiting for an opponent'
                : 'Get ready'}
            </h1>
          </div>
          {room.status === 'MATCHED' && secs !== null && (
            <div className="num text-sm text-ink-400">
              Starts when both are ready · {secs}s
            </div>
          )}
        </div>

        <div className="mt-8 grid items-center gap-4 sm:grid-cols-[1fr_auto_1fr]">
          {seats
            .map((p, i) => (
              <SeatCard key={i} player={p} me={p?.userId === myId} />
            ))
            .reduce<React.ReactNode[]>(
              (acc, el, i) =>
                i === 0
                  ? [el]
                  : [
                      ...acc,
                      <span
                        key="vs"
                        className="text-center font-display text-xl text-ink-400"
                      >
                        vs
                      </span>,
                      el,
                    ],
              [],
            )}
        </div>

        {room.visibility === 'private' && room.status === 'WAITING' && (
          <div className="mt-8 rounded-xl border border-ink-800 bg-ink-950/60 p-4">
            <div className="label">Invitation code</div>
            <div className="mt-2 flex flex-wrap items-center gap-3">
              <span className="num font-mono text-3xl font-bold tracking-[0.3em] text-brass-200">
                {room.code}
              </span>
              <Button
                size="sm"
                onClick={async () => {
                  await navigator.clipboard
                    .writeText(room.code)
                    .catch(() => undefined);
                  setCopied(true);
                  setTimeout(() => setCopied(false), 1500);
                }}
              >
                {copied ? 'Copied' : 'Copy'}
              </Button>
            </div>
            <InviteFriends roomId={room.id} />
          </div>
        )}

        <ErrorText>{error}</ErrorText>
        <div className="mt-8 flex flex-wrap justify-end gap-3">
          <Button
            variant="ghost"
            onClick={() =>
              act(async () => {
                await request('room:leave', { roomId: room.id });
                location.assign('/lobby');
              })
            }
            disabled={busy}
          >
            Leave room
          </Button>
          {room.status === 'MATCHED' && me && (
            <Button
              variant={me.ready ? 'secondary' : 'primary'}
              size="lg"
              loading={busy}
              onClick={() =>
                act(() =>
                  request('player:ready', {
                    roomId: room.id,
                    ready: !me.ready,
                  }),
                )
              }
            >
              {me.ready ? 'Not ready' : "I'm ready"}
            </Button>
          )}
        </div>
      </div>
    </div>
  );
}

function SeatCard({ player, me }: { player: RoomPlayer | null; me: boolean }) {
  if (!player) {
    return (
      <div className="flex h-36 flex-col items-center justify-center rounded-2xl border border-dashed border-ink-700 text-sm text-ink-400">
        <span className="mb-2 size-3 animate-pulse rounded-full bg-ink-600" />
        Open seat
      </div>
    );
  }
  return (
    <div
      className={`flex flex-col items-center rounded-2xl border p-5 text-center ${player.ready ? 'border-felt-500/50 bg-felt-950/40' : 'border-ink-800 bg-ink-900'}`}
    >
      <Avatar
        src={player.avatar}
        name={player.displayName}
        size={56}
        online={player.kind === 'human' ? player.connected : undefined}
      />
      <div className="mt-3 font-semibold">
        {player.displayName}{' '}
        {me && <span className="text-xs text-brass-400">(you)</span>}
      </div>
      <div className="mt-1 flex items-center gap-2 text-xs text-ink-400">
        <span className="num">{player.rating}</span>
        <RankBadge rank={player.rank} />
        <span>Lv {player.level}</span>
      </div>
      <div
        className={`mt-3 text-xs font-semibold uppercase tracking-wider ${player.ready ? 'text-felt-400' : 'text-ink-400'}`}
      >
        {player.ready
          ? 'Ready'
          : player.connected
            ? 'Not ready'
            : 'Disconnected'}
      </div>
    </div>
  );
}

function InviteFriends({ roomId }: { roomId: string }) {
  const [friends, setFriends] = useState<PlayerCard[] | null>(null);
  const [sent, setSent] = useState<Record<string, string>>({});
  useEffect(() => {
    api<{ friends: { player: PlayerCard }[] }>('/api/social/friends')
      .then((d) => setFriends(d.friends.map((f) => f.player)))
      .catch(() => setFriends([]));
  }, []);
  if (!friends) return null;
  if (friends.length === 0)
    return (
      <p className="mt-3 text-sm text-ink-400">
        Share the code, or{' '}
        <Link href="/friends" className="text-brass-200 underline">
          add friends
        </Link>{' '}
        to invite them directly.
      </p>
    );
  return (
    <div className="mt-4">
      <div className="label">Invite a friend</div>
      <ul className="mt-2 flex flex-wrap gap-2">
        {friends.map((f) => (
          <li key={f.userId}>
            <button
              disabled={!!sent[f.userId]}
              onClick={async () => {
                try {
                  await request('invite:send', { roomId, userId: f.userId });
                  setSent((s) => ({ ...s, [f.userId]: 'Invited' }));
                } catch (err) {
                  setSent((s) => ({ ...s, [f.userId]: errorMessage(err) }));
                }
              }}
              className="flex items-center gap-2 rounded-full border border-ink-700 py-1 pl-1 pr-3 text-sm hover:border-ink-600 disabled:opacity-70"
            >
              <Avatar
                src={f.avatar}
                name={f.displayName}
                size={24}
                online={f.online}
              />
              {f.displayName}
              {sent[f.userId] && (
                <span className="text-xs text-felt-400">
                  · {sent[f.userId]}
                </span>
              )}
            </button>
          </li>
        ))}
      </ul>
    </div>
  );
}

/** Winner, reason, rating and XP changes, stats, rematch. */
export function ResultOverlay({
  room,
  myId,
  onRematch,
  rematchBusy,
}: {
  room: Room;
  myId: string;
  onRematch(): void;
  rematchBusy: boolean;
}) {
  const result = useGame((s) => s.result);
  if (!result) return null;
  const me = room.players.find((p) => p.userId === myId);
  const mySeat = me?.seat ?? null;
  const won = mySeat !== null && result.winnerSeat === mySeat;
  const mine = result.result?.players.find((p) => p.seat === mySeat);
  const winner =
    result.winnerSeat !== null ? room.players[result.winnerSeat] : null;
  const voteCount = room.rematchVotes.length;
  const votedMe = room.rematchVotes.includes(myId);
  const humans = room.players.filter((p) => p.kind === 'human').length;

  return (
    <motion.div
      initial={{ opacity: 0 }}
      animate={{ opacity: 1 }}
      className="fixed inset-0 z-40 flex items-center justify-center bg-ink-950/75 p-4 backdrop-blur-sm"
      role="dialog"
      aria-modal="true"
      aria-labelledby="result-title"
    >
      <motion.div
        initial={{ y: 20, scale: 0.97 }}
        animate={{ y: 0, scale: 1 }}
        className="panel w-full max-w-lg overflow-hidden"
      >
        <div
          className={`px-7 pb-6 pt-8 text-center ${won ? 'bg-gradient-to-b from-brass-500/15 to-transparent' : ''}`}
        >
          <div className="label">
            {result.result && !result.result.counted ? 'Not counted' : 'Final'}
          </div>
          <h2
            id="result-title"
            className={`mt-2 font-display text-4xl font-semibold ${won ? 'text-brass-200' : 'text-ink-100'}`}
          >
            {mySeat === null
              ? `${winner?.displayName ?? 'Nobody'} wins`
              : won
                ? 'Victory'
                : winner
                  ? 'Defeat'
                  : 'No result'}
          </h2>
          <p className="mt-2 text-ink-400">{result.reason}</p>
        </div>

        <div className="grid grid-cols-2 border-y border-ink-800">
          {room.players.map((p) => {
            const r = result.result?.players.find((x) => x.seat === p.seat);
            return (
              <div
                key={p.seat}
                className="flex flex-col items-center gap-1.5 border-ink-800 p-4 text-center first:border-r"
              >
                <Avatar src={p.avatar} name={p.displayName} size={40} />
                <div className="font-semibold">{p.displayName}</div>
                {result.winnerSeat === p.seat && (
                  <span className="text-xs font-bold uppercase tracking-wider text-brass-400">
                    Winner
                  </span>
                )}
                <div className="num text-xs text-ink-400">
                  {room.stats.pocketed[p.seat]} pocketed ·{' '}
                  {room.stats.fouls[p.seat]} fouls · {room.stats.shots[p.seat]}{' '}
                  shots
                </div>
                {r && room.ranked && p.kind === 'human' && (
                  <div
                    className={`num text-sm font-semibold ${r.ratingChange >= 0 ? 'text-felt-400' : 'text-danger'}`}
                  >
                    {r.ratingAfter} ({r.ratingChange >= 0 ? '+' : ''}
                    {r.ratingChange})
                  </div>
                )}
              </div>
            );
          })}
        </div>

        <div className="px-7 py-5">
          {result.pending && (
            <p className="text-sm text-ink-400">
              Results are being processed. They will appear in your history
              shortly.
            </p>
          )}
          {mine && (
            <div>
              <div className="flex items-baseline justify-between">
                <span className="label">XP earned</span>
                <span className="num font-display text-2xl font-semibold text-brass-200">
                  +{mine.xpEarned}
                </span>
              </div>
              <ul className="mt-2 space-y-1 text-sm">
                {mine.xpBreakdown.map((b) => (
                  <li
                    key={b.label}
                    className="flex justify-between text-ink-300"
                  >
                    <span>{b.label}</span>
                    <span className="num">+{b.amount}</span>
                  </li>
                ))}
                {mine.xpBreakdown.length === 0 && (
                  <li className="text-ink-400">No XP for this match.</li>
                )}
              </ul>
              <div className="mt-4 flex flex-wrap gap-4 text-sm text-ink-400">
                {mine.levelAfter && (
                  <span>
                    Level <b className="text-ink-100">{mine.levelAfter}</b>
                  </span>
                )}
                {mine.rankAfter && (
                  <span className="flex items-center gap-1.5">
                    Rank <RankBadge rank={mine.rankAfter} />
                  </span>
                )}
              </div>
            </div>
          )}
        </div>

        <div className="flex flex-wrap justify-end gap-3 border-t border-ink-800 px-7 py-5">
          <ButtonLink href="/lobby" variant="ghost">
            Return to lobby
          </ButtonLink>
          {mySeat !== null && (
            <Button
              variant="primary"
              onClick={onRematch}
              loading={rematchBusy}
              disabled={votedMe && humans > 1}
            >
              {votedMe && humans > 1
                ? `Waiting for opponent (${voteCount}/${humans})`
                : voteCount > 0 && !votedMe
                  ? 'Accept rematch'
                  : 'Rematch'}
            </Button>
          )}
        </div>
      </motion.div>
    </motion.div>
  );
}

export const groupOfBall = ballGroup;
