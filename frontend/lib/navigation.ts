'use client';

import { useRouter as useNextRouter } from 'next/navigation';
import { useTopLoader } from 'nextjs-toploader';
import { useMemo, useRef } from 'react';

/**
 * Next's router, plus the top loading bar on push and replace. Links trigger the
 * bar by themselves; navigation from code does not.
 *
 * Use this instead of `nextjs-toploader/app`, whose useRouter returns a new
 * object on every render and would re-run any effect that depends on it (the
 * game page would reset its socket wiring).
 */
export function useRouter() {
  const router = useNextRouter();
  const loader = useRef(useTopLoader());
  return useMemo(() => {
    const begin = (href: string) => {
      // Going to the current URL never finishes a navigation, so never start the bar
      if (new URL(href, location.href).href !== location.href)
        loader.current.start();
    };
    return {
      ...router,
      push: (...args: Parameters<typeof router.push>) => {
        begin(args[0]);
        router.push(...args);
      },
      replace: (...args: Parameters<typeof router.replace>) => {
        begin(args[0]);
        router.replace(...args);
      },
    };
  }, [router]);
}
