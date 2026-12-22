'use client';

import { create } from 'zustand';
import { api } from '../api';

export interface AppNotification {
  id: string;
  type: 'friend-request' | 'friend-accepted' | 'match-invite' | 'system';
  data: Record<string, any>;
  read: boolean;
  createdAt: string;
}

interface NotificationStore {
  items: AppNotification[];
  unread: number;
  activeRoomId: string | null;
  load(): Promise<void>;
  add(n: AppNotification): void;
  remove(ids: string[]): void;
  markRead(): Promise<void>;
  setActiveRoom(id: string | null): void;
}

export const useNotifications = create<NotificationStore>((set, get) => ({
  items: [],
  unread: 0,
  activeRoomId: null,
  async load() {
    const data = await api<{
      notifications: AppNotification[];
      unread: number;
    }>('/api/social/notifications');
    set({ items: data.notifications, unread: data.unread });
  },
  add(n) {
    set({ items: [n, ...get().items].slice(0, 40), unread: get().unread + 1 });
  },
  remove(ids) {
    const { items, unread } = get();
    const gone = items.filter((i) => ids.includes(i.id));
    set({
      items: items.filter((i) => !ids.includes(i.id)),
      unread: Math.max(0, unread - gone.filter((i) => !i.read).length),
    });
  },
  async markRead() {
    if (get().unread === 0) return;
    set({ unread: 0, items: get().items.map((i) => ({ ...i, read: true })) });
    await api('/api/social/notifications/read', { method: 'POST' });
  },
  setActiveRoom(id) {
    set({ activeRoomId: id });
  },
}));
