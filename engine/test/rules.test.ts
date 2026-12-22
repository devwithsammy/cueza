import { describe, expect, it } from 'vitest';
import {
  applyRules,
  applyTimeout,
  createGame,
  FOOT_SPOT,
  HEAD_STRING_X,
  isValidPlacement,
  legalTargets,
  rackBalls,
  validateShot,
  type Ball,
  type GameState,
  type SimulationResult,
} from '../src';

const shot = { angle: 0, power: 0.5, spin: { side: 0, top: 0 } };

function sim(
  balls: Ball[],
  partial: Partial<SimulationResult['events']>,
  pocketIds: number[] = [],
): SimulationResult {
  const pocketed = pocketIds.map((id, i) => ({
    ballId: id,
    pocketId: 0,
    t: i,
  }));
  return {
    balls: balls.map((b) => ({
      ...b,
      pocketed: b.pocketed || pocketIds.includes(b.id),
    })),
    duration: 1,
    events: {
      firstContact: null,
      railAfterContact: true,
      objectBallsToRail: 4,
      pocketed,
      cueBallPocketed: pocketIds.includes(0),
      collisions: 1,
      ...partial,
    },
  };
}

function midGame(
  groups: GameState['groups'] = ['solids', 'stripes'],
): GameState {
  return { ...createGame(1), isBreak: false, ballInHand: null, groups };
}

describe('rack', () => {
  it('has 16 balls, the 8 in the centre and mixed back corners', () => {
    const balls = rackBalls(5);
    expect(balls).toHaveLength(16);
    expect(new Set(balls.map((b) => b.id)).size).toBe(16);
    const eight = balls.find((b) => b.id === 8)!;
    expect(eight.y).toBeCloseTo(FOOT_SPOT.y, 5);
  });
});

describe('8-ball rules', () => {
  it('a scratch is a foul and gives the opponent ball in hand', () => {
    const s = midGame();
    const { state, outcome } = applyRules(
      s,
      0,
      shot,
      sim(s.balls, { firstContact: 1 }, [0]),
    );
    expect(outcome.fouls).toContain('scratch');
    expect(state.turn).toBe(1);
    expect(state.ballInHand).toBe('anywhere');
  });

  it('hitting the opponent’s ball first is a foul', () => {
    const s = midGame();
    const { outcome } = applyRules(
      s,
      0,
      shot,
      sim(s.balls, { firstContact: 9 }),
    );
    expect(outcome.fouls).toContain('wrong-ball-first');
  });

  it('no rail after contact is a foul', () => {
    const s = midGame();
    const { outcome } = applyRules(
      s,
      0,
      shot,
      sim(s.balls, { firstContact: 1, railAfterContact: false }),
    );
    expect(outcome.fouls).toEqual(['no-rail']);
  });

  it('pocketing your own ball keeps the turn', () => {
    const s = midGame();
    const { state, outcome } = applyRules(
      s,
      0,
      shot,
      sim(s.balls, { firstContact: 2 }, [2]),
    );
    expect(outcome.fouls).toHaveLength(0);
    expect(outcome.continuesTurn).toBe(true);
    expect(state.turn).toBe(0);
  });

  it('assigns groups on an open table from the first pocketed ball', () => {
    const s = midGame([null, null]);
    const { state, outcome } = applyRules(
      s,
      1,
      shot,
      sim(s.balls, { firstContact: 12 }, [12]),
    );
    expect(outcome.groupAssigned).toEqual({ seat: 1, group: 'stripes' });
    expect(state.groups).toEqual(['solids', 'stripes']);
    expect(state.turn).toBe(1);
  });

  it('the 8 cannot be hit first on an open table', () => {
    const s = midGame([null, null]);
    expect(
      applyRules(s, 0, shot, sim(s.balls, { firstContact: 8 })).outcome.fouls,
    ).toContain('wrong-ball-first');
    expect(legalTargets(s, 0)).not.toContain(8);
  });

  it('pocketing the 8 early loses', () => {
    const s = midGame();
    const { state } = applyRules(
      s,
      0,
      shot,
      sim(s.balls, { firstContact: 1 }, [8]),
    );
    expect(state.winner).toBe(1);
    expect(state.winReason).toMatch(/too early/);
  });

  it('pocketing the 8 after clearing your group wins', () => {
    const s = midGame();
    s.balls = s.balls.map((b) =>
      b.id >= 1 && b.id <= 7 ? { ...b, pocketed: true } : b,
    );
    expect(legalTargets(s, 0)).toEqual([8]);
    const { state, outcome } = applyRules(
      s,
      0,
      shot,
      sim(s.balls, { firstContact: 8 }, [8]),
    );
    expect(state.winner).toBe(0);
    expect(outcome.gameOver?.winner).toBe(0);
  });

  it('scratching while pocketing the 8 loses', () => {
    const s = midGame();
    s.balls = s.balls.map((b) =>
      b.id >= 1 && b.id <= 7 ? { ...b, pocketed: true } : b,
    );
    const { state } = applyRules(
      s,
      0,
      shot,
      sim(s.balls, { firstContact: 8 }, [8, 0]),
    );
    expect(state.winner).toBe(1);
  });

  it('the 8 on the break is re-spotted, not a loss', () => {
    const s = createGame(2);
    const { state, outcome } = applyRules(
      s,
      0,
      shot,
      sim(s.balls, { firstContact: 1 }, [8, 3]),
    );
    expect(state.winner).toBeNull();
    expect(outcome.eightRespotted).toBe(true);
    expect(state.balls.find((b) => b.id === 8)!.pocketed).toBe(false);
    expect(state.isBreak).toBe(false);
    expect(state.groups).toEqual([null, null]); // table stays open after the break
  });

  it('a weak break is a foul', () => {
    const s = createGame(2);
    const { outcome, state } = applyRules(
      s,
      0,
      shot,
      sim(s.balls, { firstContact: 1, objectBallsToRail: 2 }),
    );
    expect(outcome.fouls).toContain('illegal-break');
    expect(state.turn).toBe(1);
  });

  it('a scratch on the break gives ball in hand behind the head string', () => {
    const s = createGame(2);
    const { state } = applyRules(
      s,
      0,
      shot,
      sim(s.balls, { firstContact: 1 }, [0, 4]),
    );
    expect(state.ballInHand).toBe('kitchen');
    expect(state.turn).toBe(1);
  });

  it('a shot clock timeout is a foul', () => {
    const s = midGame();
    const { state, outcome } = applyTimeout(s, 0);
    expect(outcome.fouls).toEqual(['timeout']);
    expect(state.turn).toBe(1);
    expect(state.ballInHand).toBe('anywhere');
  });
});

describe('shot validation', () => {
  it('rejects shots out of turn, bad power, bad spin and missing placement', () => {
    const s = createGame(1);
    const place = { x: 500, y: 635 };
    expect(validateShot(s, 1, { ...shot, cueBall: place })).toMatch(
      /not your turn/,
    );
    expect(validateShot(s, 0, { ...shot, power: 2, cueBall: place })).toMatch(
      /power/,
    );
    expect(
      validateShot(s, 0, {
        ...shot,
        spin: { side: 1, top: 1 },
        cueBall: place,
      }),
    ).toMatch(/spin/);
    expect(validateShot(s, 0, shot)).toMatch(/Place the cue ball/);
    expect(validateShot(s, 0, { ...shot, angle: NaN, cueBall: place })).toMatch(
      /aim/,
    );
    expect(validateShot(s, 0, { ...shot, cueBall: place })).toBeNull();
  });

  it('rejects placement outside the kitchen on the break or on top of a ball', () => {
    const s = createGame(1);
    expect(
      isValidPlacement(s.balls, { x: HEAD_STRING_X + 10, y: 600 }, 'kitchen'),
    ).toBe(false);
    expect(
      isValidPlacement(s.balls, { x: HEAD_STRING_X + 10, y: 600 }, 'anywhere'),
    ).toBe(true);
    expect(
      isValidPlacement(
        s.balls,
        { x: FOOT_SPOT.x + 5, y: FOOT_SPOT.y },
        'anywhere',
      ),
    ).toBe(false);
    expect(isValidPlacement(s.balls, { x: 5, y: 600 }, 'anywhere')).toBe(false);
  });

  it('rejects a placement when the shooter does not have ball in hand', () => {
    const s = midGame();
    expect(
      validateShot(s, 0, { ...shot, cueBall: { x: 400, y: 400 } }),
    ).toMatch(/ball in hand/);
  });
});
