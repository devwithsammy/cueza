'use client';

import { createPlayback, sample, type Playback } from '@/game/animator';
import { drawScene, fitViewport, VIEW_H, VIEW_W } from '@/game/render';
import {
  chooseComputerShot,
  createGame,
  createRng,
  playShot,
  type GameState,
} from '@tamatsuki/engine';
import { useEffect, useRef } from 'react';

/** Decorative: two local computer players trade shots on the landing page using the real engine. */
export function DemoTable() {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const wrapRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const canvas = canvasRef.current!;
    const wrap = wrapRef.current!;
    const ctx = canvas.getContext('2d')!;
    const reduce = window.matchMedia(
      '(prefers-reduced-motion: reduce)',
    ).matches;
    let seed = 11;
    let game: GameState = createGame(seed);
    const rng = createRng(99);
    let playback: Playback | null = null;
    let nextShotAt = performance.now() + 900;
    let raf = 0;

    const resize = () => {
      const dpr = Math.min(2, window.devicePixelRatio || 1);
      const vp = fitViewport(
        wrap.clientWidth,
        wrap.clientWidth * (VIEW_H / VIEW_W),
        dpr,
      );
      canvas.width = Math.round(vp.width * dpr);
      canvas.height = Math.round(vp.height * dpr);
      canvas.style.width = `${vp.width}px`;
      canvas.style.height = `${vp.height}px`;
      return vp;
    };
    let vp = resize();
    const ro = new ResizeObserver(() => (vp = resize()));
    ro.observe(wrap);

    const frame = (now: number) => {
      let balls = game.balls;
      let sinking = new Map<number, { x: number; y: number; p: number }>();
      if (playback) {
        const s = sample(playback, now);
        balls = s.balls;
        sinking = s.sinking;
        if (s.done) {
          playback = null;
          nextShotAt = now + 700;
        }
      } else if (now >= nextShotAt && !reduce) {
        if (game.winner !== null || game.shotCount > 60) {
          game = createGame(++seed);
          nextShotAt = now + 1200;
        } else {
          const { shot } = chooseComputerShot(
            game,
            game.turn,
            game.turn === 0 ? 'hard' : 'medium',
            rng,
          );
          const r = playShot(game, game.turn, shot, { recordFps: 60 });
          playback = createPlayback(
            r.sim.trajectory!,
            r.sim.balls.map((b) => b.id),
            r.sim.events.pocketed,
            now,
          );
          game = r.state;
        }
      }
      drawScene(ctx, vp, {
        balls,
        sinking,
        aim: null,
        placement: null,
        highlightIds: new Set(),
        cueVisible: false,
        cuePull: 0,
      });
      raf = requestAnimationFrame(frame);
    };
    raf = requestAnimationFrame(frame);
    return () => {
      cancelAnimationFrame(raf);
      ro.disconnect();
    };
  }, []);

  return (
    <div ref={wrapRef} className="w-full">
      <canvas
        ref={canvasRef}
        className="block w-full rounded-[28px] shadow-[0_40px_120px_-30px_rgba(0,0,0,0.9)]"
        aria-label="Two computer players demonstrating a game of 8-ball"
        role="img"
      />
    </div>
  );
}
