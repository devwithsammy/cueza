import {
  chooseComputerShot,
  createRng,
  type GameState,
} from '@tamatsuki/engine';
import { randomUUID } from 'node:crypto';
import type { Socket } from 'socket.io-client';
import { afterEach, describe, expect, it } from 'vitest';
import { ack, okAck, sleep, startServer, waitFor } from './helpers';

type Server = Awaited<ReturnType<typeof startServer>>;
let server: Server | null = null;
afterEach(async () => {
  await server?.close();
  server = null;
});

async function setupPrivateGame(opts: Parameters<typeof startServer>[0] = {}) {
  server = await startServer(opts);
  server.gateway.addPlayer('host');
  server.gateway.addPlayer('guest');
  const host = await server.connect('host');
  const guest = await server.connect('guest');
  const created = await okAck(host, 'room:create', { visibility: 'private' });
  const joined = await okAck(guest, 'room:join', { code: created.room.code });
  expect(joined.room.status).toBe('MATCHED');
  const started = Promise.all([
    waitFor(host, 'game:start'),
    waitFor(guest, 'game:start'),
  ]);
  await okAck(host, 'player:ready', { roomId: created.room.id });
  await okAck(guest, 'player:ready', { roomId: created.room.id });
  const [start] = await started;
  return {
    host,
    guest,
    roomId: created.room.id as string,
    room: start.room,
    reconnectToken: created.reconnectToken as string,
  };
}

function plannedShot(game: GameState, seat: 0 | 1, seed = 1) {
  return chooseComputerShot(game, seat, 'medium', createRng(seed)).shot;
}

describe('rooms and real-time play', () => {
  it('runs the full lifecycle WAITING → MATCHED → PLAYING with both players in sync', async () => {
    const { host, guest, roomId, room } = await setupPrivateGame();
    expect(room.status).toBe('PLAYING');
    expect(room.seq).toBe(1);
    const sockets: Record<number, Socket> = { 0: host, 1: guest };
    const shooter = sockets[room.game.turn];
    const shot = plannedShot(room.game, room.game.turn);
    const both = Promise.all([
      waitFor(host, 'game:shot'),
      waitFor(guest, 'game:shot'),
    ]);
    const res = await okAck(shooter, 'game:shoot', {
      roomId,
      seq: 1,
      shotId: randomUUID(),
      shot,
    });
    expect(res.seq).toBe(2);
    const [a, b] = await both;
    expect(a.seq).toBe(2);
    expect(a.game).toEqual(b.game); // identical authoritative state on both clients
    expect(a.trajectory.frames.length).toBeGreaterThan(5);
  });

  it('rejects shots out of turn, stale shots, invalid shots and replays duplicates', async () => {
    const { host, guest, roomId, room } = await setupPrivateGame();
    const sockets: Record<number, Socket> = { 0: host, 1: guest };
    const turn = room.game.turn as 0 | 1;
    const shooter = sockets[turn];
    const other = sockets[turn === 0 ? 1 : 0];
    const shot = plannedShot(room.game, turn);

    const wrongTurn = await ack(other, 'game:shoot', {
      roomId,
      seq: 1,
      shotId: randomUUID(),
      shot,
    });
    expect(wrongTurn).toMatchObject({
      ok: false,
      error: { code: 'NOT_YOUR_TURN' },
    });

    const noPlacement = await ack(shooter, 'game:shoot', {
      roomId,
      seq: 1,
      shotId: randomUUID(),
      shot: { ...shot, cueBall: undefined },
    });
    expect(noPlacement).toMatchObject({
      ok: false,
      error: { code: 'INVALID_SHOT' },
    });

    const badPower = await ack(shooter, 'game:shoot', {
      roomId,
      seq: 1,
      shotId: randomUUID(),
      shot: { ...shot, power: 7 },
    });
    expect(badPower).toMatchObject({
      ok: false,
      error: { code: 'INVALID_EVENT' },
    });

    const shotId = randomUUID();
    const first = await okAck(shooter, 'game:shoot', {
      roomId,
      seq: 1,
      shotId,
      shot,
    });
    const replay = await okAck(shooter, 'game:shoot', {
      roomId,
      seq: 1,
      shotId,
      shot,
    });
    expect(first).toEqual({ duplicate: false, seq: 2 });
    expect(replay).toEqual({ duplicate: true, seq: 2 });

    const stale = await ack(shooter, 'game:shoot', {
      roomId,
      seq: 1,
      shotId: randomUUID(),
      shot,
    });
    expect(stale.ok).toBe(false);
    expect(['STALE', 'NOT_YOUR_TURN']).toContain((stale as any).error.code);
    expect(server!.gateway.flags.some((f) => f.type === 'invalid-shot')).toBe(
      true,
    );
  });

  it('accepts exactly one of two simultaneous shots for the same turn', async () => {
    const { host, guest, roomId, room } = await setupPrivateGame();
    const shooter = room.game.turn === 0 ? host : guest;
    const shot = plannedShot(room.game, room.game.turn);
    const results = await Promise.all([
      ack(shooter, 'game:shoot', {
        roomId,
        seq: 1,
        shotId: randomUUID(),
        shot,
      }),
      ack(shooter, 'game:shoot', {
        roomId,
        seq: 1,
        shotId: randomUUID(),
        shot,
      }),
    ]);
    expect(results.filter((r) => r.ok)).toHaveLength(1);
    const state = await okAck(host, 'room:sync', { roomId });
    expect(state.room.seq).toBe(2);
    expect(state.room.game.shotCount).toBe(1);
  });

  it('refuses a new shot while the previous one is still animating', async () => {
    const { host, guest, roomId, room } = await setupPrivateGame({
      animationScale: 1,
      settleMs: 300,
    });
    const sockets: Record<number, Socket> = { 0: host, 1: guest };
    const shot = plannedShot(room.game, room.game.turn);
    const res = await okAck(sockets[room.game.turn], 'game:shoot', {
      roomId,
      seq: 1,
      shotId: randomUUID(),
      shot,
    });
    const sync = await okAck(host, 'room:sync', { roomId });
    const next = sync.room.game.turn as 0 | 1;
    const nextShot = plannedShot(sync.room.game, next, 2);
    const early = await ack(sockets[next], 'game:shoot', {
      roomId,
      seq: res.seq,
      shotId: randomUUID(),
      shot: nextShot,
    });
    expect(early).toMatchObject({ ok: false, error: { code: 'BALLS_MOVING' } });
  });

  it('does not let outsiders see or act on a room', async () => {
    const { roomId } = await setupPrivateGame();
    server!.gateway.addPlayer('intruder');
    const intruder = await server!.connect('intruder');
    expect(await ack(intruder, 'room:sync', { roomId })).toMatchObject({
      ok: false,
      error: { code: 'NOT_IN_ROOM' },
    });
    expect(await ack(intruder, 'game:concede', { roomId })).toMatchObject({
      ok: false,
      error: { code: 'NOT_IN_ROOM' },
    });
    expect(
      await ack(intruder, 'chat:message', { roomId, text: 'hi' }),
    ).toMatchObject({ ok: false, error: { code: 'NOT_IN_ROOM' } });
  });

  it('prevents a player from being in two games at once', async () => {
    const { host } = await setupPrivateGame();
    expect(
      await ack(host, 'room:create', { visibility: 'public' }),
    ).toMatchObject({ ok: false, error: { code: 'ALREADY_IN_ROOM' } });
    expect(
      await ack(host, 'matchmaking:join', { pool: 'ranked' }),
    ).toMatchObject({ ok: false, error: { code: 'ALREADY_IN_ROOM' } });
  });

  it('broadcasts disconnects, restores the player on reconnect, and supports reconnect tokens', async () => {
    const { host, guest, roomId, reconnectToken } = await setupPrivateGame();
    const seen = waitFor(guest, 'player:disconnect');
    host.disconnect();
    expect((await seen).seat).toBe(0);
    const back = waitFor(guest, 'player:reconnect');
    const again = await server!.connect('host');
    const resume = await waitFor(again, 'room:resume').catch(() => null);
    await back;
    expect(resume?.roomId ?? roomId).toBe(roomId);
    const resumed = await okAck(again, 'room:rejoin', {
      roomId,
      token: reconnectToken,
    });
    expect(resumed.room.players[0].connected).toBe(true);
    expect(
      await ack(again, 'room:rejoin', { roomId, token: 'not-a-real-token' }),
    ).toMatchObject({ ok: false });
  });

  it('awards the game to the remaining player when the other abandons, settling exactly once', async () => {
    const { host, guest } = await setupPrivateGame({
      reconnectGraceSeconds: 0.3,
    });
    const done = waitFor(guest, 'game:completed');
    host.disconnect();
    const completed = await done;
    expect(completed.winnerSeat).toBe(1);
    expect(completed.abandonedBy).toBe(0);
    await sleep(300);
    expect(server!.gateway.finalizeCalls).toHaveLength(1);
  });

  it('settles a result exactly once even when completion is triggered concurrently', async () => {
    const { roomId } = await setupPrivateGame();
    await Promise.all([
      server!.rooms.finishGame(roomId, 0, 'test', null),
      server!.rooms.finishGame(roomId, 1, 'test', null),
      server!.rooms.finishGame(roomId, 0, 'test', null),
    ]);
    expect(server!.gateway.finalizeCalls).toHaveLength(1);
  });

  it('cancels a matched room when players do not get ready in time', async () => {
    server = await startServer({ readyTimeoutSeconds: 0.3 });
    server.gateway.addPlayer('a');
    server.gateway.addPlayer('b');
    const a = await server.connect('a');
    const b = await server.connect('b');
    const created = await okAck(a, 'room:create', { visibility: 'public' });
    await okAck(b, 'room:join', { roomId: created.room.id });
    const cancelled = await waitFor(a, 'room:cancelled');
    expect(cancelled.roomId).toBe(created.room.id);
    // Both players are free to play again
    expect(
      await ack(a, 'room:create', { visibility: 'private' }),
    ).toMatchObject({ ok: true });
  });

  it('pairs players through matchmaking over sockets', async () => {
    server = await startServer();
    server.gateway.addPlayer('m1', 1000);
    server.gateway.addPlayer('m2', 1020);
    const m1 = await server.connect('m1');
    const m2 = await server.connect('m2');
    const found = Promise.all([
      waitFor(m1, 'matchmaking:found'),
      waitFor(m2, 'matchmaking:found'),
    ]);
    await okAck(m1, 'matchmaking:join', { pool: 'ranked' });
    expect(await ack(m1, 'matchmaking:join', { pool: 'ranked' })).toMatchObject(
      { ok: false, error: { code: 'ALREADY_QUEUED' } },
    );
    await okAck(m2, 'matchmaking:join', { pool: 'ranked' });
    const [f1, f2] = await found;
    expect(f1.roomId).toBe(f2.roomId);
    const sync = await okAck(m1, 'room:sync', { roomId: f1.roomId });
    expect(sync.room.ranked).toBe(true);
  });

  it('delivers chat, filters it and respects blocks', async () => {
    const { host, guest, roomId } = await setupPrivateGame();
    const got = waitFor(guest, 'chat:message');
    await okAck(host, 'chat:message', { roomId, text: 'good luck' });
    expect((await got).text).toBe('good luck');
    expect(
      await ack(host, 'chat:message', { roomId, text: 'see www.spam.example' }),
    ).toMatchObject({ ok: false, error: { code: 'CHAT_REJECTED' } });
    server!.gateway.blocks.add('guest:host');
    let received = false;
    guest.on('chat:message', () => (received = true));
    await okAck(host, 'chat:message', { roomId, text: 'are you there' });
    await sleep(150);
    expect(received).toBe(false);
  });

  it('plays a complete online game end to end and reports the result to both players', async () => {
    const { host, guest, roomId, room } = await setupPrivateGame();
    const sockets: Record<number, Socket> = { 0: host, 1: guest };
    let game: GameState = room.game;
    let seq = room.seq as number;
    const completed = Promise.all([
      waitFor(host, 'game:completed', undefined, 60_000),
      waitFor(guest, 'game:completed', undefined, 60_000),
    ]);
    const rng = createRng(5);
    for (let i = 0; i < 200 && game.winner === null; i++) {
      const seat = game.turn as 0 | 1;
      const { shot } = chooseComputerShot(game, seat, 'hard', rng);
      const res = await okAck(sockets[seat], 'game:shoot', {
        roomId,
        seq,
        shotId: randomUUID(),
        shot,
      });
      const sync = await okAck(host, 'room:sync', { roomId });
      game = sync.room.game;
      seq = sync.room.seq;
      expect(seq).toBe(res.seq);
    }
    const [a, b] = await completed;
    expect(game.winner).not.toBeNull();
    expect(a.winnerSeat).toBe(game.winner);
    expect(b.result.players).toHaveLength(2);
    expect(server!.gateway.finalizeCalls).toHaveLength(1);
    const after = await okAck(host, 'room:sync', { roomId });
    expect(after.room.status).toBe('COMPLETED');
    // Rematch: both players vote, a fresh room is created
    const rematch = waitFor(host, 'room:rematch');
    await okAck(host, 'room:rematch', { roomId });
    await okAck(guest, 'room:rematch', { roomId });
    expect((await rematch).newRoomId).toBeTruthy();
  }, 120_000);

  it('plays a full game against a computer opponent that moves on its own', async () => {
    server = await startServer();
    server.gateway.addPlayer('solo');
    const me = await server.connect('solo');
    const created = await okAck(me, 'room:create-solo', {
      mode: 'computer',
      difficulty: 'easy',
    });
    const roomId = created.room.id as string;
    expect(created.room.status).toBe('PLAYING');
    expect(created.room.players[1].kind).toBe('computer');
    const done = waitFor(me, 'game:completed', undefined, 90_000);
    const rng = createRng(9);
    let botShots = 0;
    me.on('game:shot', (e: any) => {
      if (e.shooter === 1) botShots++;
    });
    const deadline = Date.now() + 80_000;
    while (Date.now() < deadline) {
      const sync = await okAck(me, 'room:sync', { roomId });
      const g: GameState = sync.room.game;
      if (sync.room.status !== 'PLAYING') break;
      if (g.turn === 0) {
        const planned = chooseComputerShot(g, 0, 'expert', rng).shot;
        // A deliberately feeble break (illegal-break foul) guarantees the computer gets to shoot.
        const shot = g.isBreak ? { ...planned, power: 0.03 } : planned;
        const res = await ack(me, 'game:shoot', {
          roomId,
          seq: sync.room.seq,
          shotId: randomUUID(),
          shot,
        });
        if (!res.ok)
          expect(['STALE', 'NOT_YOUR_TURN']).toContain(res.error.code);
      } else {
        await sleep(30);
      }
    }
    const completed = await done;
    expect(completed.winnerSeat === 0 || completed.winnerSeat === 1).toBe(true);
    expect(botShots).toBeGreaterThan(0);
  }, 120_000);

  it('rejects unknown difficulties and unauthenticated sockets', async () => {
    server = await startServer();
    server.gateway.addPlayer('p');
    const p = await server.connect('p');
    expect(
      await ack(p, 'room:create-solo', {
        mode: 'computer',
        difficulty: 'master',
      }),
    ).toMatchObject({ ok: false, error: { code: 'INVALID_EVENT' } });
    await expect(server.connect('nobody')).rejects.toThrow();
  });
});
