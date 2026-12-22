'use client';

import { AppShell } from '@/components/AppShell';
import { FriendActions, type FriendsData } from '@/components/FriendActions';
import { MatchRow } from '@/components/MatchRow';
import { Button, ButtonLink } from '@/components/ui/Button';
import {
  Avatar,
  ErrorText,
  RankBadge,
  Spinner,
  Stat,
  XpBar,
  pct,
  titleCase,
} from '@/components/ui/bits';
import { api, errorMessage } from '@/lib/api';
import { useApi } from '@/lib/hooks';
import { useAuth } from '@/lib/stores/auth';
import type { MatchSummary, PlayerCard, Profile } from '@/lib/types';
import { useParams } from 'next/navigation';
import { useState } from 'react';

export default function ProfilePage() {
  return (
    <AppShell>
      <ProfileView />
    </AppShell>
  );
}

function ProfileView() {
  const { username } = useParams<{ username: string }>();
  const me = useAuth((s) => s.user!);
  const { data, error, loading } = useApi<{
    profile: Profile;
    online: boolean;
  }>(`/api/users/${encodeURIComponent(username)}`);
  const p = data?.profile;
  const matches = useApi<{ matches: MatchSummary[] }>(
    p ? `/api/matches?userId=${p.userId}` : null,
  );
  const friends = useApi<FriendsData>(
    p && p.userId !== me.id ? '/api/social/friends' : null,
    15000,
  );
  const blocks = useApi<{ blocked: PlayerCard[] }>(
    p && p.userId !== me.id ? '/api/social/blocks' : null,
  );
  const [msg, setMsg] = useState('');
  const [err, setErr] = useState('');
  const [reportOpen, setReportOpen] = useState(false);

  if (loading && !data) return <Spinner />;
  if (error || !p) return <ErrorText>{error || 'Player not found.'}</ErrorText>;
  const isMe = p.userId === me.id;
  const blocksReady = !!(blocks.data || blocks.error);
  const blocked = !!blocks.data?.blocked.some((b) => b.userId === p.userId);

  const act = async (fn: () => Promise<unknown>, done: string) => {
    setErr('');
    setMsg('');
    try {
      await fn();
      setMsg(done);
    } catch (e) {
      setErr(errorMessage(e));
    }
    // Also after an error: it usually means the other player changed something
    await Promise.all([friends.reload(), blocks.reload()]);
  };

  return (
    <div className="space-y-6">
      <section className="panel flex flex-wrap items-center gap-6 p-6 sm:p-8">
        <Avatar
          src={p.avatar}
          name={p.displayName}
          size={96}
          online={data.online}
        />
        <div className="min-w-0 flex-1">
          <h1 className="font-display text-3xl font-semibold">
            {p.displayName}
          </h1>
          <div className="mt-1 flex flex-wrap items-center gap-3 text-sm text-ink-400">
            <span>@{p.username}</span>
            <RankBadge rank={p.rank} />
            <span className="num">{p.rating} rating</span>
            <span>Joined {new Date(p.createdAt).toLocaleDateString()}</span>
          </div>
          <div className="mt-4 max-w-md">
            <XpBar
              xp={p.xp}
              floor={p.levelFloorXp}
              next={p.nextLevelXp}
              level={p.level}
            />
          </div>
        </div>
        <div className="flex flex-wrap gap-2">
          {isMe ? (
            <>
              <ButtonLink href="/settings">Edit profile</ButtonLink>
              <ButtonLink href="/stats">Statistics</ButtonLink>
            </>
          ) : (
            <>
              {blocksReady && !blocked && (
                <FriendActions data={friends.data} player={p} act={act} />
              )}
              <ButtonLink href={`/stats?u=${p.username}`}>
                Statistics
              </ButtonLink>
              {blocksReady && (
                <Button
                  variant="ghost"
                  onClick={() =>
                    blocked
                      ? act(
                          () =>
                            api(`/api/social/blocks/${p.userId}`, {
                              method: 'DELETE',
                            }),
                          'Player unblocked.',
                        )
                      : act(
                          () =>
                            api('/api/social/blocks', {
                              method: 'POST',
                              body: { userId: p.userId },
                            }),
                          'Player blocked.',
                        )
                  }
                >
                  {blocked ? 'Unblock' : 'Block'}
                </Button>
              )}
              <Button
                variant="ghost"
                onClick={() => setReportOpen(!reportOpen)}
              >
                Report
              </Button>
            </>
          )}
        </div>
      </section>
      {msg && (
        <p className="text-sm text-felt-400" role="status">
          {msg}
        </p>
      )}
      <ErrorText>{err}</ErrorText>
      {reportOpen && (
        <ReportForm
          userId={p.userId}
          onDone={(m) => {
            setReportOpen(false);
            setMsg(m);
          }}
        />
      )}

      <section className="panel grid grid-cols-2 gap-6 p-6 sm:grid-cols-4 lg:grid-cols-7">
        <Stat label="Matches" value={p.totalMatches} />
        <Stat label="Wins" value={p.wins} />
        <Stat label="Losses" value={p.losses} />
        <Stat label="Win rate" value={pct(p.winRate)} />
        <Stat label="Streak" value={p.winStreak} />
        <Stat label="Best streak" value={p.highestWinStreak} />
        <Stat label="Favourite" value={titleCase(p.preferredMode)} />
      </section>

      <section className="panel p-6">
        <h2 className="font-semibold">Recent matches</h2>
        {matches.data?.matches.length ? (
          <div className="mt-2 divide-y divide-ink-800">
            {matches.data.matches.map((m) => (
              <MatchRow key={m.id} m={m} />
            ))}
          </div>
        ) : (
          <p className="mt-2 text-sm text-ink-400">No matches yet.</p>
        )}
      </section>
    </div>
  );
}

function ReportForm({
  userId,
  onDone,
}: {
  userId: string;
  onDone(msg: string): void;
}) {
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  return (
    <form
      className="panel space-y-3 p-5"
      onSubmit={async (e) => {
        e.preventDefault();
        const f = new FormData(e.currentTarget);
        setBusy(true);
        try {
          const r = await api<{ message: string }>('/api/social/reports', {
            method: 'POST',
            body: {
              userId,
              reason: f.get('reason'),
              details: f.get('details'),
            },
          });
          onDone(r.message);
        } catch (err) {
          setError(errorMessage(err));
        } finally {
          setBusy(false);
        }
      }}
    >
      <h3 className="font-semibold">Report player</h3>
      <select name="reason" className="w-full" defaultValue="cheating">
        <option value="cheating">Cheating</option>
        <option value="abuse">Abusive behaviour</option>
        <option value="spam">Spam</option>
        <option value="name">Offensive name</option>
        <option value="other">Other</option>
      </select>
      <textarea
        name="details"
        maxLength={1000}
        rows={3}
        placeholder="What happened? (optional)"
        className="w-full"
      />
      <ErrorText>{error}</ErrorText>
      <Button type="submit" variant="danger" loading={busy}>
        Send report
      </Button>
    </form>
  );
}
