'use client';

import { setSoundEnabled } from '@/game/sound';
import { connectSocket, disconnectSocket } from '@/lib/socket';
import { useAuth } from '@/lib/stores/auth';
import {
  useNotifications,
  type AppNotification,
} from '@/lib/stores/notifications';
import { useEffect, type ReactNode } from 'react';

/** Restores the session from the refresh cookie and keeps the real-time connection alive while signed in. */
export function Providers({ children }: { children: ReactNode }) {
  const status = useAuth((s) => s.status);
  const bootstrap = useAuth((s) => s.bootstrap);
  const sound = useAuth((s) => s.settings?.sound ?? true);

  useEffect(() => {
    void bootstrap();
  }, [bootstrap]);

  useEffect(() => setSoundEnabled(sound), [sound]);

  useEffect(() => {
    if (status !== 'authenticated') {
      disconnectSocket();
      return;
    }
    const socket = connectSocket();
    const notifications = useNotifications.getState();
    notifications.load().catch(() => undefined);
    const onNotification = (n: AppNotification) =>
      useNotifications.getState().add(n);
    const onRemoved = ({ ids }: { ids: string[] }) =>
      useNotifications.getState().remove(ids);
    const onResume = ({ roomId }: { roomId: string }) =>
      useNotifications.getState().setActiveRoom(roomId);
    socket.on('notification', onNotification);
    socket.on('notification:removed', onRemoved);
    socket.on('room:resume', onResume);
    return () => {
      socket.off('notification', onNotification);
      socket.off('notification:removed', onRemoved);
      socket.off('room:resume', onResume);
    };
  }, [status]);

  return <>{children}</>;
}
