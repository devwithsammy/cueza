'use client';

import { AuthCard, Field } from '@/components/AuthCard';
import { Button } from '@/components/ui/Button';
import { ErrorText } from '@/components/ui/bits';
import { errorMessage } from '@/lib/api';
import { useRouter } from '@/lib/navigation';
import { useAuth } from '@/lib/stores/auth';
import Link from 'next/link';
import { useEffect, useState, type FormEvent } from 'react';

export default function RegisterPage() {
  const { register, status } = useAuth();
  const router = useRouter();
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (status === 'authenticated') router.replace('/lobby');
  }, [status, router]);

  async function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const f = new FormData(e.currentTarget);
    if (f.get('password') !== f.get('confirm')) {
      setError('Passwords do not match.');
      return;
    }
    setBusy(true);
    setError('');
    try {
      await register(
        String(f.get('username')),
        String(f.get('email')),
        String(f.get('password')),
      );
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setBusy(false);
    }
  }

  return (
    <AuthCard
      title="Create your account"
      subtitle="Free forever. We'll email you a link to verify your address."
      footer={
        <>
          Already playing?{' '}
          <Link className="text-brass-200 hover:underline" href="/login">
            Sign in
          </Link>
        </>
      }
    >
      <form onSubmit={submit} className="space-y-4">
        <Field
          label="Username"
          hint="3–20 letters, numbers or underscores. This is how other players see you."
        >
          <input
            name="username"
            autoComplete="username"
            required
            minLength={3}
            maxLength={20}
            pattern="[A-Za-z0-9_]+"
            className="w-full"
            autoFocus
          />
        </Field>
        <Field label="Email">
          <input
            name="email"
            type="email"
            autoComplete="email"
            required
            className="w-full"
          />
        </Field>
        <Field
          label="Password"
          hint="At least 8 characters, with letters and numbers."
        >
          <input
            name="password"
            type="password"
            autoComplete="new-password"
            required
            minLength={8}
            className="w-full"
          />
        </Field>
        <Field label="Confirm password">
          <input
            name="confirm"
            type="password"
            autoComplete="new-password"
            required
            minLength={8}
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
          Create account
        </Button>
      </form>
    </AuthCard>
  );
}
