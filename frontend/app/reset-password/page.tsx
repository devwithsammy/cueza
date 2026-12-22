'use client';

import { AuthCard, Field } from '@/components/AuthCard';
import { Button } from '@/components/ui/Button';
import { ErrorText } from '@/components/ui/bits';
import { api, errorMessage } from '@/lib/api';
import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import { Suspense, useState, type FormEvent } from 'react';

function ResetForm() {
  const token = useSearchParams().get('token') ?? '';
  const [done, setDone] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  async function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const f = new FormData(e.currentTarget);
    if (f.get('password') !== f.get('confirm'))
      return setError('Passwords do not match.');
    setBusy(true);
    setError('');
    try {
      const res = await api<{ message: string }>('/api/auth/reset-password', {
        method: 'POST',
        body: { token, password: f.get('password') },
        noRetry: true,
      });
      setDone(res.message);
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setBusy(false);
    }
  }

  return (
    <AuthCard
      title="Choose a new password"
      footer={
        <Link className="text-brass-200 hover:underline" href="/login">
          Back to sign in
        </Link>
      }
    >
      {!token ? (
        <ErrorText>
          This link is missing its reset token. Request a new one.
        </ErrorText>
      ) : done ? (
        <p className="text-sm text-felt-400" role="status">
          {done}
        </p>
      ) : (
        <form onSubmit={submit} className="space-y-4">
          <Field
            label="New password"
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
            Update password
          </Button>
        </form>
      )}
    </AuthCard>
  );
}

export default function ResetPasswordPage() {
  return (
    <Suspense>
      <ResetForm />
    </Suspense>
  );
}
