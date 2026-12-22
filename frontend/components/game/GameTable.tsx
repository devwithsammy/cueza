'use client';

import { computeAim } from '@/game/aim';
import { sample } from '@/game/animator';
import {
  drawScene,
  fitViewport,
  toTable,
  VIEW_H,
  VIEW_W,
  type Scene,
} from '@/game/render';
import { useAim } from '@/lib/stores/aim';
import { useGame } from '@/lib/stores/game';
import {
  BALL_RADIUS,
  isValidPlacement,
  legalTargets,
  TABLE_HEIGHT,
  TABLE_WIDTH,
  type GameState,
  type Seat,
} from '@tamatsuki/engine';
import { useEffect, useRef } from 'react';

interface Props {
  mySeat: Seat | null;
  canShoot: boolean;
  showGuide: boolean;
  onAimChange(aim: {
    angle: number;
    power: number;
    cueBall?: { x: number; y: number };
  }): void;
}

/**
 * The table canvas. Mouse: move to aim, click the cue ball (with ball in hand)
 * to pick it up and click again to place it. Touch: drag anywhere to point the
 * cue. Arrow keys fine-tune the aim (hold Shift for bigger steps).
 */
export function GameTable({ mySeat, canShoot, showGuide, onAimChange }: Props) {
  const wrapRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const vpRef = useRef(fitViewport(800, 400, 1));
  const propsRef = useRef({ mySeat, canShoot, showGuide, onAimChange });
  propsRef.current = { mySeat, canShoot, showGuide, onAimChange };

  // Render loop
  useEffect(() => {
    const canvas = canvasRef.current!;
    const wrap = wrapRef.current!;
    const ctx = canvas.getContext('2d')!;
    let raf = 0;

    const resize = () => {
      const dpr = Math.min(2, window.devicePixelRatio || 1);
      const maxH = window.innerHeight * 0.72;
      const width = Math.min(wrap.clientWidth, maxH * (VIEW_W / VIEW_H));
      const vp = fitViewport(width, width * (VIEW_H / VIEW_W), dpr);
      canvas.width = Math.round(vp.width * dpr);
      canvas.height = Math.round(vp.height * dpr);
      canvas.style.width = `${vp.width}px`;
      canvas.style.height = `${vp.height}px`;
      vpRef.current = vp;
    };
    resize();
    const ro = new ResizeObserver(resize);
    ro.observe(wrap);
    window.addEventListener('resize', resize);

    const frame = (now: number) => {
      const g = useGame.getState();
      const a = useAim.getState();
      const p = propsRef.current;
      const game = g.room?.game;
      if (!game) {
        raf = requestAnimationFrame(frame);
        return;
      }
      const scene: Scene = {
        balls: game.balls,
        sinking: new Map(),
        aim: null,
        placement: null,
        highlightIds: new Set(),
        cueVisible: false,
        cuePull: 0,
      };

      if (g.playback) {
        const s = sample(g.playback, now);
        scene.balls = s.balls;
        scene.sinking = s.sinking;
        if (s.done) g.finishPlayback();
      } else if (p.canShoot && p.mySeat !== null) {
        const placing = game.ballInHand && !a.placed;
        const cue = a.cueBall ?? game.balls.find((b) => b.id === 0)!;
        if (game.ballInHand && a.cueBall) {
          scene.placement = {
            x: a.cueBall.x,
            y: a.cueBall.y,
            valid: isValidPlacement(game.balls, a.cueBall, game.ballInHand),
            zone: game.ballInHand,
          };
        }
        if (!placing) {
          scene.aim = computeAim(
            game.balls,
            cue.x,
            cue.y,
            a.angle,
            a.power,
            legalTargets(game, p.mySeat),
            p.showGuide,
          );
          scene.cueVisible = true;
          scene.cuePull = a.power;
        }
        for (const id of legalTargets(game, p.mySeat))
          scene.highlightIds.add(id);
      } else if (g.opponentAim && now - g.opponentAim.at < 4000) {
        const o = g.opponentAim;
        const cue = o.cueBall ?? game.balls.find((b) => b.id === 0)!;
        if (o.cueBall && game.ballInHand)
          scene.placement = {
            x: o.cueBall.x,
            y: o.cueBall.y,
            valid: true,
            zone: game.ballInHand,
          };
        scene.aim = {
          ...computeAim(game.balls, cue.x, cue.y, o.angle, o.power, [], false),
          showGuide: false,
        };
        scene.cueVisible = true;
        scene.cuePull = o.power;
      }
      drawScene(ctx, vpRef.current, scene);
      raf = requestAnimationFrame(frame);
    };
    raf = requestAnimationFrame(frame);
    return () => {
      cancelAnimationFrame(raf);
      ro.disconnect();
      window.removeEventListener('resize', resize);
    };
  }, []);

  // Pointer and keyboard input
  useEffect(() => {
    const canvas = canvasRef.current!;
    const pos = (e: PointerEvent) => {
      const rect = canvas.getBoundingClientRect();
      return toTable(
        vpRef.current,
        e.clientX - rect.left,
        e.clientY - rect.top,
      );
    };
    const game = (): GameState | null => useGame.getState().room?.game ?? null;
    const active = () =>
      propsRef.current.canShoot &&
      !useGame.getState().playback &&
      !useAim.getState().charging;
    const cuePos = (g: GameState) =>
      useAim.getState().cueBall ?? g.balls.find((b) => b.id === 0)!;
    const clampTable = (p: { x: number; y: number }) => ({
      x: Math.max(BALL_RADIUS, Math.min(TABLE_WIDTH - BALL_RADIUS, p.x)),
      y: Math.max(BALL_RADIUS, Math.min(TABLE_HEIGHT - BALL_RADIUS, p.y)),
    });
    const emit = () => {
      const a = useAim.getState();
      propsRef.current.onAimChange({
        angle: a.angle,
        power: a.power,
        ...(a.cueBall ? { cueBall: a.cueBall } : {}),
      });
    };

    const move = (e: PointerEvent) => {
      const g = game();
      if (!g || !active()) return;
      const p = pos(e);
      const a = useAim.getState();
      if (g.ballInHand && !a.placed) {
        a.set({ cueBall: clampTable(p) });
      } else {
        if (e.pointerType !== 'mouse' && e.buttons === 0) return;
        const c = cuePos(g);
        if (Math.hypot(p.x - c.x, p.y - c.y) < BALL_RADIUS * 1.5) return;
        a.set({ angle: Math.atan2(p.y - c.y, p.x - c.x) });
      }
      emit();
    };

    const down = (e: PointerEvent) => {
      const g = game();
      if (!g || !active()) return;
      const p = pos(e);
      const a = useAim.getState();
      if (g.ballInHand) {
        if (!a.placed) {
          const spot = clampTable(p);
          if (isValidPlacement(g.balls, spot, g.ballInHand))
            a.set({ cueBall: spot, placed: true });
          emit();
          return;
        }
        const c = cuePos(g);
        if (Math.hypot(p.x - c.x, p.y - c.y) < BALL_RADIUS * 2) {
          a.set({ placed: false, cueBall: clampTable(p) });
          emit();
          return;
        }
      }
      canvas.setPointerCapture(e.pointerId);
      move(e);
    };

    const key = (e: KeyboardEvent) => {
      if (!active() || (e.target as HTMLElement)?.tagName === 'INPUT') return;
      const a = useAim.getState();
      const step = e.shiftKey ? 0.02 : 0.0025;
      if (e.key === 'ArrowLeft') a.set({ angle: a.angle - step });
      else if (e.key === 'ArrowRight') a.set({ angle: a.angle + step });
      else return;
      e.preventDefault();
      emit();
    };

    canvas.addEventListener('pointermove', move);
    canvas.addEventListener('pointerdown', down);
    window.addEventListener('keydown', key);
    return () => {
      canvas.removeEventListener('pointermove', move);
      canvas.removeEventListener('pointerdown', down);
      window.removeEventListener('keydown', key);
    };
  }, []);

  return (
    <div ref={wrapRef} className="flex w-full justify-center">
      <canvas
        ref={canvasRef}
        className={`block touch-none select-none rounded-[22px] shadow-[0_30px_90px_-25px_rgba(0,0,0,0.85)] ${canShoot ? 'cursor-crosshair' : 'cursor-default'}`}
        aria-label="Pool table"
        role="img"
        tabIndex={0}
      />
    </div>
  );
}
