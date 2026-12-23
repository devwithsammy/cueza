'use client';

import { useState } from 'react';

const KEY = 'desktop-notice-dismissed';

function wasDismissed() {
  try {
    return localStorage.getItem(KEY) === '1';
  } catch {
    return false;
  }
}

/** Tells phone and tablet players the game is best on a PC, until they dismiss it. */
export function DesktopNotice() {
  // Only rendered once signed in, so never on the server
  const [dismissed, setDismissed] = useState(wasDismissed);
  if (dismissed) return null;

  const dismiss = () => {
    setDismissed(true);
    try {
      localStorage.setItem(KEY, '1');
    } catch {
      // Storage blocked: it stays hidden until the next page
    }
  };

  return (
    <div
      role="note"
      className="hidden border-b border-ink-800 bg-ink-900 pointer-coarse:block"
    >
      <div className="mx-auto flex max-w-7xl items-center gap-3 px-4 py-2 text-sm sm:px-6">
        <svg
          viewBox="0 0 24 24"
          className="size-5 shrink-0 text-brass-400"
          fill="none"
          stroke="currentColor"
          strokeWidth="1.8"
          aria-hidden
        >
          <rect x="3" y="4" width="18" height="12" rx="2" />
          <path d="M12 16v4M8 20h8" />
        </svg>
        <p className="min-w-0 flex-1 text-ink-300">
          <b className="font-semibold text-ink-100">Best played on a PC.</b> A
          bigger table and a mouse make aiming easier.
        </p>
        <button
          onClick={dismiss}
          className="-mr-2 h-10 shrink-0 rounded-lg px-3 font-semibold text-brass-200 active:bg-ink-800"
        >
          Got it
        </button>
      </div>
    </div>
  );
}
