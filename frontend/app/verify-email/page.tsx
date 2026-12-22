'use client';

import { AuthCard } from '@/components/AuthCard';
import { ButtonLink } from '@/components/ui/Button';
import { ErrorText, Spinner } from '@/components/ui/bits';
import { api, errorMessage } from '@/lib/api';
import { useAuth } from '@/lib/stores/auth';
import { useSearchParams } from 'next/navigation';
import { Suspense, useEffect, useRef, useState } from 'react';

function Verify() {
  const token = useSearchParams().get('token') ?? '';
  const [state, setState] = useState<'working' | 'done' | 'error'>('working');
  const [error, setError] = useState('');
  const started = useRef(false);

  useEffect(() => {
    if (started.current) return;
    started.current = true;
    if (!token) {
      setState('error');
      setError('This link is missing its verification token.');
      return;
    }
    api('/api/auth/verify-email', {
      method: 'POST',
      body: { token },
      noRetry: true,
    })
      .then(() => {
        setState('done');
        if (useAuth.getState().status === 'authenticated')
          void useAuth.getState().reloadMe();
      })
      .catch((err) => {
        setState('error');
        setError(errorMessage(err));
      });
  }, [token]);

  return (
    <AuthCard title="Email verification">
      {state === 'working' && <Spinner label="Checking your link…" />}
      {state === 'done' && (
        <div className="space-y-4">
          <p className="text-felt-400">Your email is verified. Thanks!</p>
          <ButtonLink href="/lobby" variant="primary">
            Go to the lobby
          </ButtonLink>
        </div>
      )}
      {state === 'error' && <ErrorText>{error}</ErrorText>}
    </AuthCard>
  );
}

export default function VerifyEmailPage() {
  return (
    <Suspense>
      <Verify />
    </Suspense>
  );
}
