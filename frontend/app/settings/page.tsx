'use client';

import { AppShell } from '@/components/AppShell';
import { Field } from '@/components/AuthCard';
import { Button } from '@/components/ui/Button';
import { Avatar, ErrorText, PageHeader, timeAgo } from '@/components/ui/bits';
import { api, errorMessage } from '@/lib/api';
import { useApi } from '@/lib/hooks';
import { useAuth } from '@/lib/stores/auth';
import type { PlayerSettings } from '@/lib/types';
import { useRouter } from 'next/navigation';
import { useRef, useState, type FormEvent } from 'react';

export default function SettingsPage() {
  return (
    <AppShell>
      <Settings />
    </AppShell>
  );
}

function useAction() {
  const [state, setState] = useState<{
    busy: boolean;
    msg: string;
    err: string;
  }>({ busy: false, msg: '', err: '' });
  const run = async (fn: () => Promise<string | void>) => {
    setState({ busy: true, msg: '', err: '' });
    try {
      const msg = await fn();
      setState({ busy: false, msg: msg ?? 'Saved.', err: '' });
    } catch (e) {
      setState({ busy: false, msg: '', err: errorMessage(e) });
    }
  };
  return { ...state, run };
}

function Settings() {
  const { profile, user, settings, reloadMe, logout } = useAuth();
  const router = useRouter();
  const fileRef = useRef<HTMLInputElement>(null);
  const profileAct = useAction();
  const avatarAct = useAction();
  const prefsAct = useAction();
  const pwAct = useAction();
  const verifyAct = useAction();
  const sessions = useApi<{
    sessions: {
      id: string;
      userAgent: string;
      ip: string;
      lastUsedAt: string;
    }[];
  }>('/api/auth/sessions');
  if (!profile || !user || !settings) return null;

  const saveProfile = (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const f = new FormData(e.currentTarget);
    void profileAct.run(async () => {
      await api('/api/users/me', {
        method: 'PATCH',
        body: {
          displayName: f.get('displayName'),
          preferredMode: f.get('preferredMode'),
        },
      });
      await reloadMe();
    });
  };
  const savePref = (patch: Partial<PlayerSettings>) =>
    prefsAct.run(async () => {
      await api('/api/users/me', {
        method: 'PATCH',
        body: { settings: patch },
      });
      await reloadMe();
    });

  return (
    <div className="mx-auto max-w-3xl space-y-6">
      <PageHeader title="Settings" />

      <section className="panel p-6">
        <h2 className="font-semibold">Profile</h2>
        <div className="mt-5 flex items-center gap-5">
          <Avatar src={profile.avatar} name={profile.displayName} size={72} />
          <div>
            <input
              ref={fileRef}
              type="file"
              accept="image/png,image/jpeg,image/webp"
              className="hidden"
              onChange={(e) => {
                const file = e.target.files?.[0];
                if (!file) return;
                const body = new FormData();
                body.append('avatar', file);
                void avatarAct.run(async () => {
                  await api('/api/users/me/avatar', { method: 'POST', body });
                  await reloadMe();
                  return 'Avatar updated.';
                });
                e.target.value = '';
              }}
            />
            <Button
              onClick={() => fileRef.current?.click()}
              loading={avatarAct.busy}
            >
              Upload avatar
            </Button>
            <p className="mt-1.5 text-xs text-ink-400">
              PNG, JPEG or WebP, up to 1 MB.
            </p>
            {avatarAct.msg && (
              <p className="text-xs text-felt-400">{avatarAct.msg}</p>
            )}
            <ErrorText>{avatarAct.err}</ErrorText>
          </div>
        </div>
        <form onSubmit={saveProfile} className="mt-6 grid gap-4 sm:grid-cols-2">
          <Field label="Display name">
            <input
              name="displayName"
              defaultValue={profile.displayName}
              minLength={2}
              maxLength={32}
              required
              className="w-full"
            />
          </Field>
          <Field label="Preferred mode">
            <select
              name="preferredMode"
              defaultValue={profile.preferredMode}
              className="w-full"
            >
              <option value="online">Online</option>
              <option value="computer">Computer</option>
              <option value="ai">AI</option>
            </select>
          </Field>
          <div className="flex items-center gap-3 sm:col-span-2">
            <Button type="submit" variant="primary" loading={profileAct.busy}>
              Save profile
            </Button>
            {profileAct.msg && (
              <span className="text-sm text-felt-400">{profileAct.msg}</span>
            )}
            <ErrorText>{profileAct.err}</ErrorText>
          </div>
        </form>
      </section>

      <section className="panel p-6">
        <h2 className="font-semibold">Gameplay</h2>
        <div className="mt-4 space-y-4">
          <Toggle
            label="Sound effects"
            checked={settings.sound}
            onChange={(v) => savePref({ sound: v })}
          />
          <Toggle
            label="Aiming guide (ghost ball and paths)"
            checked={settings.aimGuide}
            onChange={(v) => savePref({ aimGuide: v })}
          />
          <Field label="Who can invite me to private rooms">
            <select
              value={settings.allowInvites}
              onChange={(e) =>
                savePref({
                  allowInvites: e.target
                    .value as PlayerSettings['allowInvites'],
                })
              }
              className="w-full sm:w-64"
            >
              <option value="friends">Friends only</option>
              <option value="nobody">Nobody</option>
            </select>
          </Field>
          <ErrorText>{prefsAct.err}</ErrorText>
        </div>
      </section>

      <section id="account" className="panel p-6">
        <h2 className="font-semibold">Account</h2>
        <p className="mt-2 text-sm text-ink-400">
          {user.email} ·{' '}
          {user.emailVerified ? (
            <span className="text-felt-400">verified</span>
          ) : (
            <span className="text-brass-200">not verified</span>
          )}
        </p>
        {!user.emailVerified && (
          <div className="mt-3 flex items-center gap-3">
            <Button
              size="sm"
              loading={verifyAct.busy}
              onClick={() =>
                verifyAct.run(
                  async () =>
                    (
                      await api<{ message: string }>(
                        '/api/auth/resend-verification',
                        { method: 'POST' },
                      )
                    ).message,
                )
              }
            >
              Resend verification email
            </Button>
            {verifyAct.msg && (
              <span className="text-sm text-felt-400">{verifyAct.msg}</span>
            )}
          </div>
        )}
        <form
          className="mt-6 grid gap-4 sm:grid-cols-2"
          onSubmit={(e) => {
            e.preventDefault();
            const f = new FormData(e.currentTarget);
            if (f.get('password') !== f.get('confirm'))
              return void pwAct.run(async () => {
                throw new Error('New passwords do not match.');
              });
            void pwAct.run(async () => {
              await api('/api/auth/change-password', {
                method: 'POST',
                body: {
                  current: f.get('current'),
                  password: f.get('password'),
                },
              });
              await logout();
              router.push('/login');
            });
          }}
        >
          <Field label="Current password">
            <input
              name="current"
              type="password"
              autoComplete="current-password"
              required
              className="w-full"
            />
          </Field>
          <div />
          <Field label="New password">
            <input
              name="password"
              type="password"
              autoComplete="new-password"
              minLength={8}
              required
              className="w-full"
            />
          </Field>
          <Field label="Confirm new password">
            <input
              name="confirm"
              type="password"
              autoComplete="new-password"
              minLength={8}
              required
              className="w-full"
            />
          </Field>
          <div className="flex items-center gap-3 sm:col-span-2">
            <Button type="submit" loading={pwAct.busy}>
              Change password
            </Button>
            <ErrorText>{pwAct.err}</ErrorText>
          </div>
        </form>
      </section>

      <section className="panel p-6">
        <div className="flex items-center justify-between">
          <h2 className="font-semibold">Active sessions</h2>
          <Button
            size="sm"
            variant="danger"
            onClick={async () => {
              await api('/api/auth/logout-all', { method: 'POST' });
              await logout();
              router.push('/login');
            }}
          >
            Sign out everywhere
          </Button>
        </div>
        <ul className="mt-3 divide-y divide-ink-800 text-sm">
          {sessions.data?.sessions.map((s) => (
            <li key={s.id} className="flex items-center gap-3 py-3">
              <span
                className="min-w-0 flex-1 truncate text-ink-300"
                title={s.userAgent}
              >
                {s.userAgent || 'Unknown device'}
              </span>
              <span className="text-xs text-ink-400">
                {s.ip} · {timeAgo(s.lastUsedAt)}
              </span>
              <Button
                size="sm"
                variant="ghost"
                onClick={async () => {
                  await api(`/api/auth/sessions/${s.id}`, { method: 'DELETE' });
                  await sessions.reload();
                }}
              >
                Revoke
              </Button>
            </li>
          ))}
        </ul>
      </section>
    </div>
  );
}

function Toggle({
  label,
  checked,
  onChange,
}: {
  label: string;
  checked: boolean;
  onChange(v: boolean): void;
}) {
  return (
    <label className="flex cursor-pointer items-center justify-between gap-4">
      <span className="text-sm">{label}</span>
      <button
        type="button"
        role="switch"
        aria-checked={checked}
        onClick={() => onChange(!checked)}
        className={`relative h-6 w-11 rounded-full transition-colors ${checked ? 'bg-felt-500' : 'bg-ink-700'}`}
      >
        <span
          className={`absolute top-0.5 size-5 rounded-full bg-white transition-transform ${checked ? 'translate-x-5' : 'translate-x-0.5'}`}
        />
      </button>
    </label>
  );
}
