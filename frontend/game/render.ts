/**
 * Canvas renderer for the pool table. Pure drawing: it knows nothing about
 * React, sockets or rules. Coordinates passed in are table millimetres (the
 * same units as the physics engine); the renderer maps them to pixels.
 */
import {
  BALL_RADIUS,
  CUSHIONS,
  HEAD_STRING_X,
  POCKETS,
  TABLE_HEIGHT,
  TABLE_WIDTH,
  type Ball,
} from '@tamatsuki/engine';

export const RAIL = 150; // mm of wooden rail drawn around the cloth
export const VIEW_W = TABLE_WIDTH + RAIL * 2;
export const VIEW_H = TABLE_HEIGHT + RAIL * 2;

const BALL_COLORS: Record<number, string> = {
  1: '#f2c230',
  2: '#2457b8',
  3: '#d23a2e',
  4: '#5b2d91',
  5: '#ef7a26',
  6: '#1d7a46',
  7: '#7a2a24',
  8: '#141414',
};
export const ballColor = (id: number) =>
  id === 0 ? '#f6f2e8' : BALL_COLORS[id > 8 ? id - 8 : id];

export interface Viewport {
  scale: number; // px per mm
  dpr: number;
  width: number; // css px
  height: number;
}

export function fitViewport(
  cssWidth: number,
  cssHeight: number,
  dpr: number,
): Viewport {
  const scale = Math.min(cssWidth / VIEW_W, cssHeight / VIEW_H);
  return { scale, dpr, width: VIEW_W * scale, height: VIEW_H * scale };
}

/** Convert a pointer position (css px relative to the canvas) to table mm. */
export function toTable(vp: Viewport, px: number, py: number) {
  return { x: px / vp.scale - RAIL, y: py / vp.scale - RAIL };
}

export interface AimGuide {
  angle: number;
  power: number;
  showGuide: boolean;
  /** Ghost ball position and object-ball direction, when the line hits a ball. */
  hit: {
    ghostX: number;
    ghostY: number;
    targetId: number;
    objAngle: number;
    cueAngle: number;
  } | null;
  /** End of the line if it hits a cushion instead. */
  endX: number;
  endY: number;
  /** Legal to hit first? Colours the ghost ball. */
  legal: boolean;
}

export interface Scene {
  balls: Ball[];
  /** Balls currently dropping into pockets: id -> progress 0..1 */
  sinking: Map<number, { x: number; y: number; p: number }>;
  aim: AimGuide | null;
  /** Cue ball being placed with ball in hand */
  placement: {
    x: number;
    y: number;
    valid: boolean;
    zone: 'kitchen' | 'anywhere';
  } | null;
  highlightIds: Set<number>;
  cueVisible: boolean;
  cuePull: number; // 0..1 visual pull-back
}

let feltPattern: CanvasPattern | null = null;

function makeFeltPattern(ctx: CanvasRenderingContext2D) {
  const c = document.createElement('canvas');
  c.width = c.height = 96;
  const g = c.getContext('2d')!;
  g.fillStyle = '#146046';
  g.fillRect(0, 0, 96, 96);
  // Subtle cloth grain: deterministic noise so it does not shimmer between frames
  let seed = 7;
  const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  for (let i = 0; i < 1400; i++) {
    const v = rnd();
    g.fillStyle = v > 0.5 ? 'rgba(255,255,255,0.025)' : 'rgba(0,0,0,0.045)';
    g.fillRect(rnd() * 96, rnd() * 96, 1, 1);
  }
  return ctx.createPattern(c, 'repeat');
}

export function drawScene(
  ctx: CanvasRenderingContext2D,
  vp: Viewport,
  scene: Scene,
) {
  const { scale, dpr } = vp;
  ctx.setTransform(
    dpr * scale,
    0,
    0,
    dpr * scale,
    dpr * scale * RAIL,
    dpr * scale * RAIL,
  );
  ctx.clearRect(-RAIL, -RAIL, VIEW_W, VIEW_H);

  drawTable(ctx);
  if (scene.placement) drawKitchen(ctx, scene.placement.zone);

  // Shadows first so they never overlap other balls
  for (const b of scene.balls) if (!b.pocketed) drawShadow(ctx, b.x, b.y);
  for (const b of scene.balls) {
    if (b.pocketed) continue;
    if (b.id === 0 && scene.placement) continue;
    drawBall(ctx, b.id, b.x, b.y, 1, scene.highlightIds.has(b.id));
  }
  for (const [id, s] of scene.sinking)
    drawBall(ctx, id, s.x, s.y, 1 - s.p * 0.55, false, 1 - s.p);

  if (scene.placement) {
    ctx.globalAlpha = scene.placement.valid ? 0.95 : 0.55;
    drawShadow(ctx, scene.placement.x, scene.placement.y);
    drawBall(ctx, 0, scene.placement.x, scene.placement.y, 1, false);
    ctx.globalAlpha = 1;
    ctx.beginPath();
    ctx.arc(
      scene.placement.x,
      scene.placement.y,
      BALL_RADIUS + 9,
      0,
      Math.PI * 2,
    );
    ctx.strokeStyle = scene.placement.valid
      ? 'rgba(236,220,182,0.75)'
      : 'rgba(224,103,91,0.9)';
    ctx.lineWidth = 3;
    ctx.setLineDash([10, 8]);
    ctx.stroke();
    ctx.setLineDash([]);
  }

  const cue = scene.placement
    ? { x: scene.placement.x, y: scene.placement.y }
    : scene.balls.find((b) => b.id === 0 && !b.pocketed);
  if (scene.aim && cue) {
    if (scene.aim.showGuide) drawGuide(ctx, cue.x, cue.y, scene.aim);
    if (scene.cueVisible)
      drawCue(ctx, cue.x, cue.y, scene.aim.angle, scene.cuePull);
  }
}

function drawTable(ctx: CanvasRenderingContext2D) {
  const W = TABLE_WIDTH;
  const H = TABLE_HEIGHT;
  // Wooden frame
  const wood = ctx.createLinearGradient(0, -RAIL, 0, H + RAIL);
  wood.addColorStop(0, '#3b2416');
  wood.addColorStop(0.5, '#2a190f');
  wood.addColorStop(1, '#3b2416');
  roundRect(ctx, -RAIL, -RAIL, W + RAIL * 2, H + RAIL * 2, 70);
  ctx.fillStyle = wood;
  ctx.fill();
  // Inner bevel line on the wood
  roundRect(
    ctx,
    -RAIL + 18,
    -RAIL + 18,
    W + RAIL * 2 - 36,
    H + RAIL * 2 - 36,
    54,
  );
  ctx.strokeStyle = 'rgba(207,170,98,0.18)';
  ctx.lineWidth = 3;
  ctx.stroke();

  // Cushion rubber (slightly darker felt) under the cloth edge
  ctx.fillStyle = '#0f4a36';
  ctx.fillRect(-55, -55, W + 110, H + 110);

  // Cloth
  if (!feltPattern) feltPattern = makeFeltPattern(ctx);
  ctx.fillStyle = feltPattern ?? '#146046';
  ctx.fillRect(0, 0, W, H);
  const light = ctx.createRadialGradient(
    W / 2,
    H / 2,
    50,
    W / 2,
    H / 2,
    W * 0.62,
  );
  light.addColorStop(0, 'rgba(255,255,255,0.07)');
  light.addColorStop(1, 'rgba(0,0,0,0.28)');
  ctx.fillStyle = light;
  ctx.fillRect(0, 0, W, H);

  // Cushion noses (draw the actual collision segments so what you see is what the physics uses)
  ctx.lineCap = 'round';
  for (const s of CUSHIONS) {
    ctx.beginPath();
    ctx.moveTo(s.ax, s.ay);
    ctx.lineTo(s.bx, s.by);
    ctx.strokeStyle = '#0b3a2a';
    ctx.lineWidth = 16;
    ctx.stroke();
  }

  // Pockets
  for (const p of POCKETS) {
    const r = p.id === 1 || p.id === 4 ? 58 : 66;
    const cx = p.id === 1 || p.id === 4 ? p.x : p.x + (p.x < 0 ? 18 : -18);
    const cy =
      p.id === 1 || p.id === 4
        ? p.y + (p.y < 0 ? 14 : -14)
        : p.y + (p.y < 0 ? 18 : -18);
    const g = ctx.createRadialGradient(cx, cy, 4, cx, cy, r);
    g.addColorStop(0, '#000');
    g.addColorStop(0.75, '#050505');
    g.addColorStop(1, '#1a120b');
    ctx.beginPath();
    ctx.arc(cx, cy, r, 0, Math.PI * 2);
    ctx.fillStyle = g;
    ctx.fill();
  }

  // Diamonds (sights) on the rails
  ctx.fillStyle = 'rgba(236,220,182,0.75)';
  for (let i = 1; i < 8; i++) {
    if (i === 4) continue;
    const x = (W / 8) * i;
    diamond(ctx, x, -RAIL / 2 - 8);
    diamond(ctx, x, H + RAIL / 2 + 8);
  }
  for (let i = 1; i < 4; i++) {
    const y = (H / 4) * i;
    diamond(ctx, -RAIL / 2 - 8, y);
    diamond(ctx, W + RAIL / 2 + 8, y);
  }

  // Head string and foot spot
  ctx.strokeStyle = 'rgba(255,255,255,0.06)';
  ctx.lineWidth = 3;
  ctx.beginPath();
  ctx.moveTo(HEAD_STRING_X, 0);
  ctx.lineTo(HEAD_STRING_X, H);
  ctx.stroke();
  ctx.fillStyle = 'rgba(255,255,255,0.12)';
  ctx.beginPath();
  ctx.arc(W * 0.75, H / 2, 6, 0, Math.PI * 2);
  ctx.fill();
}

function drawKitchen(
  ctx: CanvasRenderingContext2D,
  zone: 'kitchen' | 'anywhere',
) {
  if (zone !== 'kitchen') return;
  ctx.fillStyle = 'rgba(236,220,182,0.05)';
  ctx.fillRect(0, 0, HEAD_STRING_X, TABLE_HEIGHT);
  ctx.strokeStyle = 'rgba(236,220,182,0.35)';
  ctx.setLineDash([16, 14]);
  ctx.lineWidth = 3;
  ctx.beginPath();
  ctx.moveTo(HEAD_STRING_X, 0);
  ctx.lineTo(HEAD_STRING_X, TABLE_HEIGHT);
  ctx.stroke();
  ctx.setLineDash([]);
}

function diamond(ctx: CanvasRenderingContext2D, x: number, y: number) {
  ctx.beginPath();
  ctx.moveTo(x, y - 11);
  ctx.lineTo(x + 7, y);
  ctx.lineTo(x, y + 11);
  ctx.lineTo(x - 7, y);
  ctx.closePath();
  ctx.fill();
}

function drawShadow(ctx: CanvasRenderingContext2D, x: number, y: number) {
  ctx.beginPath();
  ctx.ellipse(
    x + 7,
    y + 9,
    BALL_RADIUS * 1.02,
    BALL_RADIUS * 0.9,
    0,
    0,
    Math.PI * 2,
  );
  ctx.fillStyle = 'rgba(0,0,0,0.32)';
  ctx.fill();
}

export function drawBall(
  ctx: CanvasRenderingContext2D,
  id: number,
  x: number,
  y: number,
  size = 1,
  highlight = false,
  alpha = 1,
) {
  const r = BALL_RADIUS * size;
  ctx.save();
  ctx.globalAlpha *= alpha;
  ctx.beginPath();
  ctx.arc(x, y, r, 0, Math.PI * 2);
  ctx.clip();
  const stripe = id > 8;
  ctx.fillStyle = stripe ? '#f6f2e8' : ballColor(id);
  ctx.fillRect(x - r, y - r, r * 2, r * 2);
  if (stripe) {
    ctx.fillStyle = ballColor(id);
    ctx.fillRect(x - r, y - r * 0.52, r * 2, r * 1.04);
  }
  if (id !== 0) {
    ctx.beginPath();
    ctx.arc(x, y, r * 0.46, 0, Math.PI * 2);
    ctx.fillStyle = '#f6f2e8';
    ctx.fill();
    ctx.fillStyle = '#121212';
    ctx.font = `700 ${r * (id > 9 ? 0.5 : 0.58)}px ui-sans-serif, system-ui, sans-serif`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(String(id), x, y + r * 0.04);
  } else {
    ctx.beginPath();
    ctx.arc(x + r * 0.28, y - r * 0.05, r * 0.09, 0, Math.PI * 2);
    ctx.fillStyle = 'rgba(200,40,40,0.5)';
    ctx.fill();
  }
  // Shading and specular highlight
  const shade = ctx.createRadialGradient(
    x - r * 0.35,
    y - r * 0.4,
    r * 0.1,
    x,
    y,
    r * 1.05,
  );
  shade.addColorStop(0, 'rgba(255,255,255,0.55)');
  shade.addColorStop(0.25, 'rgba(255,255,255,0.08)');
  shade.addColorStop(0.75, 'rgba(0,0,0,0.12)');
  shade.addColorStop(1, 'rgba(0,0,0,0.5)');
  ctx.fillStyle = shade;
  ctx.fillRect(x - r, y - r, r * 2, r * 2);
  ctx.restore();
  if (highlight) {
    ctx.beginPath();
    ctx.arc(x, y, r + 7, 0, Math.PI * 2);
    ctx.strokeStyle = 'rgba(207,170,98,0.55)';
    ctx.lineWidth = 3;
    ctx.stroke();
  }
}

function drawGuide(
  ctx: CanvasRenderingContext2D,
  cx: number,
  cy: number,
  aim: AimGuide,
) {
  const dx = Math.cos(aim.angle);
  const dy = Math.sin(aim.angle);
  const sx = cx + dx * (BALL_RADIUS + 4);
  const sy = cy + dy * (BALL_RADIUS + 4);
  const ex = aim.hit ? aim.hit.ghostX : aim.endX;
  const ey = aim.hit ? aim.hit.ghostY : aim.endY;
  ctx.strokeStyle = 'rgba(255,255,255,0.55)';
  ctx.lineWidth = 3;
  ctx.setLineDash([14, 12]);
  ctx.beginPath();
  ctx.moveTo(sx, sy);
  ctx.lineTo(ex, ey);
  ctx.stroke();
  ctx.setLineDash([]);
  if (aim.hit) {
    ctx.beginPath();
    ctx.arc(aim.hit.ghostX, aim.hit.ghostY, BALL_RADIUS, 0, Math.PI * 2);
    ctx.strokeStyle = aim.legal
      ? 'rgba(255,255,255,0.75)'
      : 'rgba(224,103,91,0.9)';
    ctx.lineWidth = 3;
    ctx.stroke();
    if (aim.legal) {
      const len = 260;
      // Object ball path
      ctx.strokeStyle = 'rgba(236,220,182,0.8)';
      ctx.beginPath();
      const ox = aim.hit.ghostX + Math.cos(aim.hit.objAngle) * BALL_RADIUS * 2;
      const oy = aim.hit.ghostY + Math.sin(aim.hit.objAngle) * BALL_RADIUS * 2;
      ctx.moveTo(ox, oy);
      ctx.lineTo(
        ox + Math.cos(aim.hit.objAngle) * len,
        oy + Math.sin(aim.hit.objAngle) * len,
      );
      ctx.stroke();
      // Cue ball tangent path
      ctx.strokeStyle = 'rgba(255,255,255,0.35)';
      ctx.beginPath();
      ctx.moveTo(aim.hit.ghostX, aim.hit.ghostY);
      ctx.lineTo(
        aim.hit.ghostX + Math.cos(aim.hit.cueAngle) * len * 0.6,
        aim.hit.ghostY + Math.sin(aim.hit.cueAngle) * len * 0.6,
      );
      ctx.stroke();
    } else {
      ctx.strokeStyle = 'rgba(224,103,91,0.9)';
      ctx.beginPath();
      ctx.moveTo(aim.hit.ghostX - 14, aim.hit.ghostY - 14);
      ctx.lineTo(aim.hit.ghostX + 14, aim.hit.ghostY + 14);
      ctx.moveTo(aim.hit.ghostX + 14, aim.hit.ghostY - 14);
      ctx.lineTo(aim.hit.ghostX - 14, aim.hit.ghostY + 14);
      ctx.stroke();
    }
  }
}

function drawCue(
  ctx: CanvasRenderingContext2D,
  cx: number,
  cy: number,
  angle: number,
  pull: number,
) {
  const gap = BALL_RADIUS + 14 + pull * 260;
  const length = 1450;
  const dx = Math.cos(angle);
  const dy = Math.sin(angle);
  const tipX = cx - dx * gap;
  const tipY = cy - dy * gap;
  const buttX = tipX - dx * length;
  const buttY = tipY - dy * length;
  ctx.save();
  ctx.lineCap = 'round';
  // Shadow
  ctx.strokeStyle = 'rgba(0,0,0,0.35)';
  ctx.lineWidth = 22;
  ctx.beginPath();
  ctx.moveTo(tipX + 10, tipY + 14);
  ctx.lineTo(buttX + 10, buttY + 14);
  ctx.stroke();
  // Shaft (maple) to butt (dark wood)
  const grad = ctx.createLinearGradient(tipX, tipY, buttX, buttY);
  grad.addColorStop(0, '#e9dcc0');
  grad.addColorStop(0.55, '#d4b98a');
  grad.addColorStop(0.62, '#b8934a');
  grad.addColorStop(0.64, '#2a1a10');
  grad.addColorStop(1, '#170d07');
  ctx.strokeStyle = grad;
  ctx.lineWidth = 15;
  ctx.beginPath();
  ctx.moveTo(tipX, tipY);
  ctx.lineTo(buttX, buttY);
  ctx.stroke();
  // Tip
  ctx.strokeStyle = '#3a6ea8';
  ctx.lineWidth = 13;
  ctx.beginPath();
  ctx.moveTo(tipX, tipY);
  ctx.lineTo(tipX - dx * 10, tipY - dy * 10);
  ctx.stroke();
  ctx.restore();
}

function roundRect(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number,
) {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}
