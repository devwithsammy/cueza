'use client';

import { AppShell } from '@/components/AppShell';
import { Field } from '@/components/AuthCard';
import { Button } from '@/components/ui/Button';
import { AVATARS } from '@/components/ui/avatars';
import { Avatar, ErrorText, PageHeader, timeAgo } from '@/components/ui/bits';
import { api, errorMessage } from '@/lib/api';
import { useApi } from '@/lib/hooks';
import { useRouter } from '@/lib/navigation';
import { useAuth } from '@/lib/stores/auth';
import type { PlayerSettings } from '@/lib/types';
import { useState, type FormEvent } from 'react';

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
  // Old uploaded avatars are no longer shown, so they count as initials
  const currentAvatar =
    profile.avatar && AVATARS[profile.avatar] ? profile.avatar : null;
  const chooseAvatar = (avatar: string | null) =>
    avatarAct.run(async () => {
      await api('/api/users/me', { method: 'PATCH', body: { avatar } });
      await reloadMe();
      return 'Avatar updated.';
    });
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
        <div className="mt-5 flex flex-col gap-5 sm:flex-row">
          <Avatar src={profile.avatar} name={profile.displayName} size={88} />
          <div className="min-w-0 flex-1">
            <div className="label">Choose your avatar</div>
            <div className="mt-3 flex flex-wrap gap-2.5">
              {[null, ...Object.keys(AVATARS)].map((id) => {
                const label = id ? AVATARS[id].label : 'My initials';
                const selected = id === currentAvatar;
                return (
                  <button
                    key={id ?? 'initials'}
                    type="button"
                    title={label}
                    aria-label={label}
                    aria-pressed={selected}
                    disabled={avatarAct.busy}
                    onClick={() => !selected && chooseAvatar(id)}
                    className={`flex rounded-full p-0.5 ring-2 transition-shadow ${selected ? 'ring-brass-400' : 'ring-transparent hover:ring-ink-600'}`}
                  >
                    <Avatar src={id} name={profile.displayName} size={48} />
                  </button>
                );
              })}
            </div>
            {avatarAct.msg && (
              <p className="mt-2 text-xs text-felt-400" role="status">
                {avatarAct.msg}
              </p>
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
        className={`relative h-6 w-11 shrink-0 rounded-full transition-colors ${checked ? 'bg-felt-500' : 'bg-ink-700'}`}
      >
        <span
          className={`absolute top-0.5 left-0.5 size-5 rounded-full bg-white transition-transform ${checked ? 'translate-x-5' : 'translate-x-0'}`}
        />
      </button>
    </label>
  );
}
