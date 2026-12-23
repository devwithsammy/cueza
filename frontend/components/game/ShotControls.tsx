'use client';

import { clampPower, MIN_POWER, useAim } from '@/lib/stores/aim';
import { useRef } from 'react';
import { Button } from '../ui/Button';

/**
 * Power meter and spin selector. The meter only sets the power: a mouse shoots
 * by clicking the table, and touch screens get a Shoot button. Keyboard input
 * lives in GameTable, because this component is mounted once per layout.
 */
export function ShotControls({
  enabled,
  needsPlacement,
  onShoot,
  orientation,
}: {
  enabled: boolean;
  needsPlacement: boolean;
  onShoot(): void;
  orientation: 'vertical' | 'horizontal';
}) {
  const power = useAim((s) => s.power);
  const charging = useAim((s) => s.charging);
  const trackRef = useRef<HTMLDivElement>(null);
  const ready = enabled && !needsPlacement;

  const setFromPointer = (e: React.PointerEvent) => {
    const rect = trackRef.current!.getBoundingClientRect();
    const raw =
      orientation === 'vertical'
        ? (rect.bottom - e.clientY) / rect.height
        : (e.clientX - rect.left) / rect.width;
    useAim.getState().set({ power: clampPower(raw) });
  };

  const vertical = orientation === 'vertical';
  return (
    <div
      className={`flex items-center gap-4 ${vertical ? 'flex-col' : 'flex-wrap'}`}
    >
      <div
        className={`flex items-center gap-2 ${vertical ? 'flex-col' : 'min-w-0 flex-1 flex-row-reverse'}`}
      >
        <span className="label">Power</span>
        <div
          ref={trackRef}
          role="slider"
          aria-label="Shot power"
          aria-orientation={orientation}
          aria-valuemin={MIN_POWER * 100}
          aria-valuemax={100}
          aria-valuenow={Math.round(power * 100)}
          tabIndex={ready ? 0 : -1}
          className={`relative touch-none overflow-hidden rounded-full border border-ink-700 bg-ink-900 ${vertical ? 'h-64 w-11 lg:h-80' : 'h-11 min-w-0 flex-1'} ${ready ? 'cursor-grab active:cursor-grabbing' : 'opacity-40'}`}
          onPointerDown={(e) => {
            if (!ready) return;
            (e.target as HTMLElement).setPointerCapture(e.pointerId);
            useAim.getState().set({ charging: true });
            setFromPointer(e);
          }}
          onPointerMove={(e) => charging && setFromPointer(e)}
          onPointerUp={() => useAim.getState().set({ charging: false })}
          onPointerCancel={() => useAim.getState().set({ charging: false })}
        >
          <div
            className={`absolute from-felt-500 via-brass-500 to-danger ${vertical ? 'bg-gradient-to-t' : 'bg-gradient-to-r'}`}
            style={
              vertical
                ? { left: 0, right: 0, bottom: 0, height: `${power * 100}%` }
                : { top: 0, bottom: 0, left: 0, width: `${power * 100}%` }
            }
          />
          <div className="num absolute inset-0 flex items-center justify-center text-xs font-bold text-white [text-shadow:0_0_4px_#000,0_1px_2px_#000]">
            {Math.round(power * 100)}
          </div>
        </div>
      </div>
      <SpinPicker enabled={ready} />
      <div className="hidden w-full any-pointer-coarse:block">
        <Button
          variant="primary"
          className="w-full max-md:px-1!"
          disabled={!ready}
          onClick={onShoot}
        >
          {enabled && needsPlacement && !vertical
            ? 'Tap the table to place the cue ball'
            : 'Shoot'}
        </Button>
      </div>
    </div>
  );
}

function SpinPicker({ enabled }: { enabled: boolean }) {
  const spin = useAim((s) => s.spin);
  const ref = useRef<HTMLDivElement>(null);
  const dragging = useRef(false);
  const update = (e: React.PointerEvent) => {
    const r = ref.current!.getBoundingClientRect();
    let side = ((e.clientX - r.left) / r.width) * 2 - 1;
    let top = -(((e.clientY - r.top) / r.height) * 2 - 1);
    const m = Math.hypot(side, top);
    if (m > 0.9) {
      side = (side / m) * 0.9;
      top = (top / m) * 0.9;
    }
    useAim.getState().set({ spin: { side, top } });
  };
  return (
    <div className="flex flex-col items-center gap-1.5">
      <div
        ref={ref}
        role="group"
        aria-label="Cue ball spin: drag the dot. Double-click to reset."
        className={`relative size-20 touch-none max-md:size-16 rounded-full bg-[radial-gradient(circle_at_35%_30%,#fff,#e9e3d6_45%,#b9b2a4)] shadow-inner ${enabled ? 'cursor-pointer' : 'opacity-40'}`}
        onPointerDown={(e) => {
          if (!enabled) return;
          dragging.current = true;
          (e.target as HTMLElement).setPointerCapture(e.pointerId);
          update(e);
        }}
        onPointerMove={(e) => dragging.current && update(e)}
        onPointerUp={() => (dragging.current = false)}
        onDoubleClick={() =>
          enabled && useAim.getState().set({ spin: { side: 0, top: 0 } })
        }
      >
        <span className="absolute inset-x-1/2 top-2 bottom-2 w-px -translate-x-1/2 bg-ink-950/15" />
        <span className="absolute inset-y-1/2 left-2 right-2 h-px -translate-y-1/2 bg-ink-950/15" />
        <span
          className="absolute size-3.5 -translate-x-1/2 -translate-y-1/2 rounded-full bg-danger ring-2 ring-white"
          style={{
            left: `${50 + spin.side * 50}%`,
            top: `${50 - spin.top * 50}%`,
          }}
        />
      </div>
      <span className="label">Spin</span>
    </div>
  );
}

export function FineAim({
  enabled,
  onChange,
}: {
  enabled: boolean;
  onChange(): void;
}) {
  const nudge = (d: number) => {
    const a = useAim.getState();
    a.set({ angle: a.angle + d });
    onChange();
  };
  const btn =
    'flex h-10 flex-1 items-center justify-center rounded-lg border border-ink-700 bg-ink-850 text-sm font-semibold text-ink-300 active:bg-ink-800 disabled:opacity-40';
  return (
    <div className="flex gap-2" aria-label="Fine aim">
      <button
        className={btn}
        disabled={!enabled}
        onClick={() => nudge(-0.02)}
        aria-label="Rotate left"
      >
        «
      </button>
      <button
        className={btn}
        disabled={!enabled}
        onClick={() => nudge(-0.003)}
        aria-label="Nudge left"
      >
        ‹
      </button>
      <button
        className={btn}
        disabled={!enabled}
        onClick={() => nudge(0.003)}
        aria-label="Nudge right"
      >
        ›
      </button>
      <button
        className={btn}
        disabled={!enabled}
        onClick={() => nudge(0.02)}
        aria-label="Rotate right"
      >
        »
      </button>
    </div>
  );
}
