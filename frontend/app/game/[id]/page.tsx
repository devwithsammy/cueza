'use client';

import { AppShell } from '@/components/AppShell';
import { GameTable } from '@/components/game/GameTable';
import {
  ChatPanel,
  GameStatusLine,
  PlayerPanel,
  PreMatch,
  ResultOverlay,
  Toasts,
} from '@/components/game/RoomParts';
import { ShotClockBar } from '@/components/game/ShotClockBar';
import { FineAim, ShotControls } from '@/components/game/ShotControls';
import { Button, ButtonLink } from '@/components/ui/Button';
import { Spinner } from '@/components/ui/bits';
import { sounds } from '@/game/sound';
import { errorMessage } from '@/lib/api';
import { randomId } from '@/lib/id';
import { useRouter } from '@/lib/navigation';
import { connectSocket, request, SocketError } from '@/lib/socket';
import { clampPower, DEFAULT_POWER, useAim } from '@/lib/stores/aim';
import { useAuth } from '@/lib/stores/auth';
import { useGame } from '@/lib/stores/game';
import { useNotifications } from '@/lib/stores/notifications';
import type { ChatMessage, Room, ShotEvent } from '@/lib/types';
import {
  HEAD_SPOT,
  isValidPlacement,
  type Seat,
  type ShotOutcome,
} from '@tamatsuki/engine';
import { useParams } from 'next/navigation';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';

const FOUL_LABEL: Record<string, string> = {
  scratch: 'Scratch',
  'no-contact': 'No ball hit',
  'wrong-ball-first': 'Wrong ball first',
  'no-rail': 'No rail after contact',
  'illegal-break': 'Illegal break',
  timeout: 'Shot clock expired',
};

export default function GamePage() {
  return (
    <AppShell full>
      <GameRoom />
    </AppShell>
  );
}

function GameRoom() {
  const { id: roomId } = useParams<{ id: string }>();
  const router = useRouter();
  const myId = useAuth((s) => s.user!.id);
  const showGuide = useAuth((s) => s.settings?.aimGuide ?? true);
  const room = useGame((s) => s.room);
  const playback = useGame((s) => s.playback);
  const [loadError, setLoadError] = useState('');
  const [cancelled, setCancelled] = useState<string | null>(null);
  const [shooting, setShooting] = useState(false);
  const [settled, setSettled] = useState(true);
  const [confirmConcede, setConfirmConcede] = useState(false);
  const [rematchBusy, setRematchBusy] = useState(false);
  const shotPending = useRef(false);
  const lastAimSent = useRef(0);

  const sync = useCallback(async () => {
    try {
      const data = await request<{
        room: Room;
        chat: ChatMessage[];
        reconnectToken: string;
      }>('room:sync', { roomId });
      sessionStorage.setItem(`rt:${roomId}`, data.reconnectToken);
      useGame.getState().setRoom(data.room, data.chat);
      setLoadError('');
    } catch (error) {
      setLoadError(errorMessage(error));
    }
  }, [roomId]);

  // Socket wiring
  useEffect(() => {
    const g = useGame.getState();
    g.reset();
    const socket = connectSocket();
    const mine = (e: { roomId?: string }) => !e.roomId || e.roomId === roomId;

    const onConnect = async () => {
      const token = sessionStorage.getItem(`rt:${roomId}`);
      if (token) {
        try {
          const data = await request<{ room: Room; chat: ChatMessage[] }>(
            'room:rejoin',
            { roomId, token },
          );
          useGame.getState().setRoom(data.room, data.chat);
          return;
        } catch {
          // Token expired: fall back to a normal sync
        }
      }
      await sync();
    };
    const onUpdate = ({ room }: { room: Room }) => {
      if (room.id !== roomId) return;
      const s = useGame.getState();
      // Room metadata (ready flags, connection, votes) never rewinds the table
      if (s.room && room.seq < s.seq) return;
      if (s.playback)
        s.patchRoom({
          players: room.players,
          status: room.status,
          rematchVotes: room.rematchVotes,
          rematchRoomId: room.rematchRoomId,
          readyDeadline: room.readyDeadline,
        });
      else s.setRoom(room);
    };
    const onStart = ({ room }: { room: Room }) => {
      if (room.id !== roomId) return;
      useGame.getState().setRoom(room);
      useAim.getState().resetForTurn();
    };
    const onShot = (e: ShotEvent) => {
      if (!mine(e)) return;
      const result = useGame.getState().applyShot(e);
      if (result === 'gap') return void sync();
      if (result !== 'applied') return;
      setSettled(false);
      sounds.strike(e.shot.power);
      for (const p of e.pocketed) sounds.pocket(p.t);
      announce(e.outcome, e.shooter);
    };
    const onTurn = (e: {
      roomId: string;
      seq: number;
      turn: Seat;
      ballInHand: Room['game'] extends null ? never : any;
      shotDeadline: number | null;
    }) => {
      if (!mine(e)) return;
      const s = useGame.getState();
      if (e.seq > s.seq) return void sync();
      s.patchRoom({ shotDeadline: e.shotDeadline });
    };
    const onState = (e: {
      roomId: string;
      seq: number;
      outcome: ShotOutcome;
    }) => {
      if (!mine(e)) return;
      // Non-shot state changes (shot clock fouls): resync to take the authoritative state
      void sync();
      if (e.outcome?.fouls?.includes('timeout'))
        useGame
          .getState()
          .toast('Shot clock expired: ball in hand to the opponent', 'foul');
    };
    const onCompleted = (e: {
      roomId: string;
      winnerSeat: Seat | null;
      reason: string;
      result: any;
      room: Room;
      pending: boolean;
    }) => {
      if (!mine(e)) return;
      const finish = () => {
        const s = useGame.getState();
        s.setRoom(e.room);
        useGame.setState({
          result: {
            winnerSeat: e.winnerSeat,
            reason: e.reason,
            result: e.result,
            pending: e.pending,
          },
        });
        useNotifications.getState().setActiveRoom(null);
        void useAuth
          .getState()
          .reloadMe()
          .catch(() => undefined);
      };
      // Let the final shot finish animating before showing the result
      const wait = () =>
        useGame.getState().playback ? setTimeout(wait, 150) : finish();
      wait();
    };
    const onAim = (e: {
      roomId: string;
      seat: Seat;
      angle: number;
      power: number;
      cueBall?: { x: number; y: number };
    }) => {
      if (!mine(e)) return;
      useGame.setState({
        opponentAim: {
          angle: e.angle,
          power: e.power,
          cueBall: e.cueBall,
          at: performance.now(),
        },
      });
    };
    const onBot = (e: { roomId: string; reasoning: string }) =>
      mine(e) && useGame.setState({ botThinking: e.reasoning });
    const onDisconnect = (e: {
      roomId: string;
      seat: Seat;
      graceSeconds: number;
    }) => {
      if (!mine(e)) return;
      const name =
        useGame.getState().room?.players[e.seat]?.displayName ?? 'Opponent';
      useGame
        .getState()
        .toast(
          `${name} disconnected. Waiting ${e.graceSeconds}s for them to return.`,
        );
    };
    const onReconnect = (e: { roomId: string; seat: Seat }) => {
      if (!mine(e)) return;
      const name =
        useGame.getState().room?.players[e.seat]?.displayName ?? 'Opponent';
      useGame.getState().toast(`${name} is back.`, 'good');
    };
    const onCancelled = (e: { roomId: string; reason: string }) =>
      mine(e) && setCancelled(e.reason);
    const onRematch = (e: { roomId: string; newRoomId: string }) => {
      if (!mine(e)) return;
      router.push(`/game/${e.newRoomId}`);
    };
    const onChat = (m: ChatMessage) =>
      m.roomId === roomId && useGame.getState().pushChat(m);

    socket.on('connect', onConnect);
    socket.on('room:update', onUpdate);
    socket.on('room:cancelled', onCancelled);
    socket.on('room:rematch', onRematch);
    socket.on('game:start', onStart);
    socket.on('game:shot', onShot);
    socket.on('game:turn', onTurn);
    socket.on('game:state', onState);
    socket.on('game:completed', onCompleted);
    socket.on('game:aim', onAim);
    socket.on('game:bot-thinking', onBot);
    socket.on('player:disconnect', onDisconnect);
    socket.on('player:reconnect', onReconnect);
    socket.on('chat:message', onChat);
    if (socket.connected) void onConnect();

    return () => {
      socket.off('connect', onConnect);
      socket.off('room:update', onUpdate);
      socket.off('room:cancelled', onCancelled);
      socket.off('room:rematch', onRematch);
      socket.off('game:start', onStart);
      socket.off('game:shot', onShot);
      socket.off('game:turn', onTurn);
      socket.off('game:state', onState);
      socket.off('game:completed', onCompleted);
      socket.off('game:aim', onAim);
      socket.off('game:bot-thinking', onBot);
      socket.off('player:disconnect', onDisconnect);
      socket.off('player:reconnect', onReconnect);
      socket.off('chat:message', onChat);
    };
  }, [roomId, router, sync]);

  // After an animation ends, wait a moment before allowing the next shot (the server enforces the same).
  useEffect(() => {
    if (playback) return;
    const t = setTimeout(() => setSettled(true), 450);
    return () => clearTimeout(t);
  }, [playback]);

  const mySeat = useMemo(
    () =>
      (room?.players.find((p) => p.userId === myId)?.seat ??
        null) as Seat | null,
    [room, myId],
  );
  const game = room?.game ?? null;
  const myTurn =
    !!game &&
    room?.status === 'PLAYING' &&
    game.turn === mySeat &&
    game.winner === null;
  const canShoot = myTurn && !playback && settled && !shooting;
  const placed = useAim((s) => s.placed);
  const needsPlacement = !!game?.ballInHand && !placed;

  // Fresh turn: reset the cue and suggest a cue-ball spot when we have ball in hand
  const turnKey = myTurn && !playback ? room!.seq : -1;
  useEffect(() => {
    if (turnKey < 0 || !game) return;
    const a = useAim.getState();
    a.resetForTurn();
    sounds.turn();
    if (game.ballInHand) {
      const cue = game.balls.find((b) => b.id === 0)!;
      const spot =
        !cue.pocketed && isValidPlacement(game.balls, cue, game.ballInHand)
          ? { x: cue.x, y: cue.y }
          : { x: HEAD_SPOT.x, y: HEAD_SPOT.y };
      a.set({ cueBall: spot, placed: false });
    }
    if (game.isBreak) a.set({ angle: 0 });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [turnKey]);

  const sendAim = useCallback(
    (aim: {
      angle: number;
      power: number;
      cueBall?: { x: number; y: number };
    }) => {
      const now = performance.now();
      if (now - lastAimSent.current < 70) return;
      lastAimSent.current = now;
      connectSocket().emit('game:aim', { roomId, ...aim });
    },
    [roomId],
  );

  const shoot = useCallback(async () => {
    const s = useGame.getState();
    const g = s.room?.game;
    const a = useAim.getState();
    if (!g || !s.room || shotPending.current) return;
    if (g.ballInHand && (!a.placed || !a.cueBall)) {
      s.toast('Place the cue ball first.');
      return;
    }
    const shot = {
      angle: a.angle,
      power: clampPower(a.power),
      spin: a.spin,
      ...(g.ballInHand ? { cueBall: a.cueBall! } : {}),
    };
    const shotId = randomId();
    shotPending.current = true;
    setShooting(true);
    const attempt = async (retries: number): Promise<void> => {
      try {
        await request('game:shoot', { roomId, seq: s.seq, shotId, shot });
      } catch (error) {
        if (
          error instanceof SocketError &&
          error.code === 'BALLS_MOVING' &&
          retries > 0
        ) {
          await new Promise((r) => setTimeout(r, 350));
          return attempt(retries - 1);
        }
        if (
          error instanceof SocketError &&
          (error.code === 'STALE' || error.code === 'TIMEOUT')
        )
          await sync();
        useGame.getState().toast(errorMessage(error), 'foul');
      }
    };
    await attempt(3);
    useAim.getState().set({ power: DEFAULT_POWER });
    shotPending.current = false;
    setShooting(false);
  }, [roomId, sync]);

  if (loadError && !room) {
    return (
      <div className="mx-auto max-w-md py-20 text-center">
        <p className="text-ink-300">{loadError}</p>
        <ButtonLink href="/lobby" variant="primary" className="mt-6">
          Back to lobby
        </ButtonLink>
      </div>
    );
  }
  if (cancelled) {
    return (
      <div className="mx-auto max-w-md py-20 text-center">
        <h1 className="font-display text-2xl font-semibold">Room closed</h1>
        <p className="mt-2 text-ink-400">{cancelled}</p>
        <div className="mt-6 flex justify-center gap-3">
          <ButtonLink href="/play">Find another game</ButtonLink>
          <ButtonLink href="/lobby" variant="primary">
            Lobby
          </ButtonLink>
        </div>
      </div>
    );
  }
  if (!room)
    return (
      <div className="flex justify-center py-24">
        <Spinner label="Joining the table…" />
      </div>
    );
  if (
    room.status === 'WAITING' ||
    room.status === 'MATCHED' ||
    room.status === 'READY' ||
    !game
  )
    return <PreMatch room={room} myId={myId} />;

  const [p0, p1] = room.players;
  const ended = room.status === 'COMPLETED' || room.status === 'ABANDONED';
  // Bots have no shot clock, and it only starts once the balls stop
  const clockDeadline =
    !ended && !playback && room.players[game.turn].kind === 'human'
      ? room.shotDeadline
      : null;

  return (
    <>
      <Toasts />
      {/* Desktop: the table takes all the room it can, the rest goes in a side column. */}
      <div className="grid items-start gap-4 md:grid-cols-[minmax(0,1fr)_auto] lg:grid-cols-[minmax(0,1fr)_auto_17rem] lg:grid-rows-[auto_1fr] lg:gap-5">
        <div className="min-w-0 space-y-3 md:col-span-2 lg:col-span-1 lg:col-start-3 lg:row-start-1">
          <div className="flex flex-wrap items-stretch gap-3 lg:flex-col lg:flex-nowrap">
            <PlayerPanel
              player={p0}
              game={game}
              active={!ended && game.turn === 0}
              deadline={p0.kind === 'human' ? room.shotDeadline : null}
              isMe={mySeat === 0}
              align="left"
            />
            <PlayerPanel
              player={p1}
              game={game}
              active={!ended && game.turn === 1}
              deadline={p1.kind === 'human' ? room.shotDeadline : null}
              isMe={mySeat === 1}
              align="right"
            />
          </div>
          <GameStatusLine room={room} mySeat={mySeat} />
        </div>

        <div className="min-w-0 max-md:portrait:-mx-2 lg:col-start-1 lg:row-span-2 lg:row-start-1">
          {/* Portrait phones: upright table with the controls beside it */}
          <div className="max-md:portrait:grid max-md:portrait:grid-cols-[minmax(0,1fr)_4rem] max-md:portrait:items-center max-md:portrait:gap-2">
            <GameTable
              mySeat={mySeat}
              canShoot={canShoot}
              showGuide={showGuide}
              onAimChange={sendAim}
              onShoot={shoot}
            >
              {clockDeadline && (
                <ShotClockBar
                  key={clockDeadline}
                  deadline={clockDeadline}
                  totalSeconds={room.shotClockSeconds}
                />
              )}
            </GameTable>
            <div className="hidden max-md:portrait:block">
              <ShotControls
                enabled={canShoot}
                needsPlacement={needsPlacement}
                onShoot={shoot}
                orientation="vertical"
              />
            </div>
          </div>
          {canShoot && (
            <p className="mt-3 text-center text-xs text-ink-300 md:hidden">
              {needsPlacement
                ? 'Tap the table to place the cue ball.'
                : 'Drag on the table to aim, then press Shoot.'}
            </p>
          )}
          <div className="mx-auto mt-4 max-w-xl space-y-3 md:hidden">
            <FineAim
              enabled={canShoot && (!game.ballInHand || placed)}
              onChange={() => {
                const a = useAim.getState();
                sendAim({
                  angle: a.angle,
                  power: a.power,
                  ...(a.cueBall ? { cueBall: a.cueBall } : {}),
                });
              }}
            />
            <div className="portrait:hidden">
              <ShotControls
                enabled={canShoot}
                needsPlacement={needsPlacement}
                onShoot={shoot}
                orientation="horizontal"
              />
            </div>
          </div>
          {canShoot && (
            <p className="mt-3 hidden text-center text-xs text-ink-400 md:block">
              {game.ballInHand && !placed
                ? 'Click to place the cue ball.'
                : 'Move to aim · click to shoot · ↑/↓ power · ←/→ fine-tune'}
            </p>
          )}
        </div>
        <div className="hidden md:block lg:col-start-2 lg:row-span-2 lg:row-start-1">
          <ShotControls
            enabled={canShoot}
            needsPlacement={needsPlacement}
            onShoot={shoot}
            orientation="vertical"
          />
        </div>
        <div className="min-w-0 space-y-3 md:col-span-2 lg:col-span-1 lg:col-start-3 lg:row-start-2">
          {room.players.some(
            (p) => p.kind === 'human' && p.userId !== myId,
          ) && (
            <div className="h-80">
              <ChatPanel roomId={roomId} myId={myId} />
            </div>
          )}
          {!ended && mySeat !== null && (
            <div className="panel flex items-center justify-between gap-3 p-3 text-sm">
              {confirmConcede ? (
                <>
                  <span className="text-ink-300">Concede this game?</span>
                  <div className="flex gap-2">
                    <Button
                      size="sm"
                      variant="ghost"
                      onClick={() => setConfirmConcede(false)}
                    >
                      Keep playing
                    </Button>
                    <Button
                      size="sm"
                      variant="danger"
                      onClick={() =>
                        request('game:concede', { roomId }).catch((e) =>
                          useGame.getState().toast(errorMessage(e), 'foul'),
                        )
                      }
                    >
                      Concede
                    </Button>
                  </div>
                </>
              ) : (
                <>
                  <span className="text-ink-400">
                    {room.ranked
                      ? 'Ranked'
                      : room.mode === 'online'
                        ? 'Casual'
                        : `vs ${room.mode === 'ai' ? 'AI' : 'Computer'}`}{' '}
                    · 8-ball
                  </span>
                  <Button
                    size="sm"
                    variant="ghost"
                    onClick={() => setConfirmConcede(true)}
                  >
                    Concede
                  </Button>
                </>
              )}
            </div>
          )}
        </div>
      </div>

      {ended && (
        <ResultOverlay
          room={room}
          myId={myId}
          rematchBusy={rematchBusy}
          onRematch={async () => {
            setRematchBusy(true);
            try {
              const r = await request<{ roomId: string | null }>(
                'room:rematch',
                { roomId },
              );
              if (r.roomId) router.push(`/game/${r.roomId}`);
            } catch (e) {
              useGame.getState().toast(errorMessage(e), 'foul');
            } finally {
              setRematchBusy(false);
            }
          }}
        />
      )}
    </>
  );

  function announce(outcome: ShotOutcome, shooter: Seat) {
    const s = useGame.getState();
    const name = s.room?.players[shooter]?.displayName ?? 'Player';
    const delay = (s.playback?.durationMs ?? 0) + 100;
    setTimeout(() => {
      if (outcome.gameOver) return;
      if (outcome.fouls.length)
        s.toast(
          `Foul by ${name}: ${outcome.fouls.map((f) => FOUL_LABEL[f] ?? f).join(', ')}`,
          'foul',
        );
      else if (outcome.groupAssigned)
        s.toast(`${name} takes ${outcome.groupAssigned.group}`, 'good');
      else if (outcome.eightRespotted)
        s.toast('8 ball pocketed on the break: re-spotted');
    }, delay);
  }
}
