'use client';

import {
  Analytics as VercelAnalytics,
  type BeforeSendEvent,
} from '@vercel/analytics/next';

/**
 * Query strings here can hold password reset tokens, email verification tokens
 * and private room codes, so only campaign (utm_*) parameters are reported.
 */
function redactUrl(event: BeforeSendEvent): BeforeSendEvent {
  const url = new URL(event.url, window.location.origin);
  for (const key of [...url.searchParams.keys()]) {
    if (!key.startsWith('utm_')) url.searchParams.delete(key);
  }
  url.hash = '';
  return { ...event, url: url.toString() };
}

/** Vercel Web Analytics. Collects data only when deployed on Vercel. */
export function Analytics() {
  return <VercelAnalytics beforeSend={redactUrl} />;
}
