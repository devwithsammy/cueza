'use client';

import { AuthCard, Field } from '@/components/AuthCard';
import { Button } from '@/components/ui/Button';
import { ErrorText } from '@/components/ui/bits';
import { api, errorMessage } from '@/lib/api';
import Link from 'next/link';
import { useState, type FormEvent } from 'react';

export default function ForgotPasswordPage() {
  const [sent, setSent] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  async function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setBusy(true);
    setError('');
    try {
      const res = await api<{ message: string }>('/api/auth/forgot-password', {
        method: 'POST',
        body: { email: new FormData(e.currentTarget).get('email') },
        noRetry: true,
      });
      setSent(res.message);
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setBusy(false);
    }
  }

  return (
    <AuthCard
      title="Reset your password"
      subtitle="Enter the email you signed up with."
      footer={
        <Link className="text-brass-200 hover:underline" href="/login">
          Back to sign in
        </Link>
      }
    >
      {sent ? (
        <p className="text-sm text-felt-400" role="status">
          {sent}
        </p>
      ) : (
        <form onSubmit={submit} className="space-y-4">
          <Field label="Email">
            <input
              name="email"
              type="email"
              autoComplete="email"
              required
              className="w-full"
              autoFocus
            />
          </Field>
          <ErrorText>{error}</ErrorText>
          <Button
            type="submit"
            variant="primary"
            className="w-full"
            loading={busy}
          >
            Send reset link
          </Button>
        </form>
      )}
    </AuthCard>
  );
}
