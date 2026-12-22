'use client';

import { AuthCard, Field } from '@/components/AuthCard';
import { Button } from '@/components/ui/Button';
import { ErrorText } from '@/components/ui/bits';
import { errorMessage } from '@/lib/api';
import { useRouter } from '@/lib/navigation';
import { useAuth } from '@/lib/stores/auth';
import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import { Suspense, useEffect, useState, type FormEvent } from 'react';

function LoginForm() {
  const { login, status } = useAuth();
  const router = useRouter();
  const params = useSearchParams();
  const next = params.get('next')?.startsWith('/')
    ? params.get('next')!
    : '/lobby';
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (status === 'authenticated') router.replace(next);
  }, [status, router, next]);

  async function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const f = new FormData(e.currentTarget);
    setBusy(true);
    setError('');
    try {
      await login(String(f.get('login')), String(f.get('password')));
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setBusy(false);
    }
  }

  return (
    <AuthCard
      title="Welcome back"
      subtitle="Sign in to pick up where you left off."
      footer={
        <>
          New here?{' '}
          <Link className="text-brass-200 hover:underline" href="/register">
            Create an account
          </Link>
        </>
      }
    >
      <form onSubmit={submit} className="space-y-4">
        <Field label="Username or email">
          <input
            name="login"
            autoComplete="username"
            required
            className="w-full"
            autoFocus
          />
        </Field>
        <Field label="Password">
          <input
            name="password"
            type="password"
            autoComplete="current-password"
            required
            className="w-full"
          />
        </Field>
        <ErrorText>{error}</ErrorText>
        <Button
          type="submit"
          variant="primary"
          className="w-full"
          loading={busy}
        >
          Sign in
        </Button>
        <p className="text-center text-sm">
          <Link
            href="/forgot-password"
            className="text-ink-400 hover:text-ink-100"
          >
            Forgot your password?
          </Link>
        </p>
      </form>
    </AuthCard>
  );
}

export default function LoginPage() {
  return (
    <Suspense>
      <LoginForm />
    </Suspense>
  );
}
