'use client';

import { useEffect, useState } from 'react';

/** Time left for the current shot, drawn along the table's top rail. Turns gold, then red for the last 10 seconds. */
export function ShotClockBar({
  deadline,
  totalSeconds,
}: {
  deadline: number;
  totalSeconds: number;
}) {
  const [left, setLeft] = useState(() => deadline - Date.now());
  useEffect(() => {
    const t = setInterval(() => setLeft(deadline - Date.now()), 200);
    return () => clearInterval(t);
  }, [deadline]);

  const fraction = Math.max(0, Math.min(1, left / (totalSeconds * 1000)));
  const color =
    left <= 10_000
      ? 'bg-danger'
      : left <= 20_000
        ? 'bg-brass-400'
        : 'bg-felt-400';
  return (
    <div
      className="pointer-events-none absolute inset-x-[4%] top-[1.6%] h-1 overflow-hidden rounded-full bg-ink-950/70 md:h-1.5"
      aria-hidden
    >
      <div
        className={`h-full origin-left rounded-full transition-[transform,background-color] duration-200 ease-linear ${color}`}
        style={{ transform: `scaleX(${fraction})` }}
      />
    </div>
  );
}
