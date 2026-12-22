'use client';

import { AppShell } from '@/components/AppShell';
import { Spinner } from '@/components/ui/bits';
import { useAuth } from '@/lib/stores/auth';
import { useRouter } from 'next/navigation';
import { useEffect } from 'react';

export default function MyProfileRedirect() {
  const username = useAuth((s) => s.profile?.username);
  const router = useRouter();
  useEffect(() => {
    if (username) router.replace(`/profile/${username}`);
  }, [username, router]);
  return (
    <AppShell>
      <Spinner />
    </AppShell>
  );
}
