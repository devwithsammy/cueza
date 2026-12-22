'use client';

import { create } from 'zustand';
import { api, ApiError, setTokenSource } from '../api';
import { API_URL } from '../config';
import type { PlayerSettings, Profile, User } from '../types';

interface AuthState {
  status: 'loading' | 'authenticated' | 'guest';
  accessToken: string | null;
  user: User | null;
  profile: Profile | null;
  settings: PlayerSettings | null;
  bootstrap(): Promise<void>;
  login(login: string, password: string): Promise<void>;
  register(username: string, email: string, password: string): Promise<void>;
  logout(): Promise<void>;
  reloadMe(): Promise<void>;
  setProfile(profile: Profile): void;
}

let refreshing: Promise<string | null> | null = null;

/** One refresh at a time: concurrent 401s share the same rotation request. */
async function refreshAccessToken(): Promise<string | null> {
  if (!refreshing) {
    refreshing = (async () => {
      try {
        const res = await fetch(`${API_URL}/api/auth/refresh`, {
          method: 'POST',
          credentials: 'include',
          headers: { 'X-Requested-With': 'tamatsuki' },
        });
        if (!res.ok) {
          useAuth.setState({
            accessToken: null,
            user: null,
            profile: null,
            status: 'guest',
          });
          return null;
        }
        const data = await res.json();
        useAuth.setState({ accessToken: data.accessToken, user: data.user });
        return data.accessToken as string;
      } catch {
        return null;
      } finally {
        setTimeout(() => (refreshing = null), 0);
      }
    })();
  }
  return refreshing;
}

export const useAuth = create<AuthState>((set, get) => ({
  status: 'loading',
  accessToken: null,
  user: null,
  profile: null,
  settings: null,

  async bootstrap() {
    const token = await refreshAccessToken();
    if (!token) {
      set({ status: 'guest' });
      return;
    }
    try {
      await get().reloadMe();
      set({ status: 'authenticated' });
    } catch {
      set({ status: 'guest', accessToken: null, user: null });
    }
  },

  async login(login, password) {
    const data = await api<{ accessToken: string; user: User }>(
      '/api/auth/login',
      { method: 'POST', body: { login, password }, noRetry: true },
    );
    set({ accessToken: data.accessToken, user: data.user });
    await get().reloadMe();
    set({ status: 'authenticated' });
  },

  async register(username, email, password) {
    const data = await api<{ accessToken: string; user: User }>(
      '/api/auth/register',
      { method: 'POST', body: { username, email, password }, noRetry: true },
    );
    set({ accessToken: data.accessToken, user: data.user });
    await get().reloadMe();
    set({ status: 'authenticated' });
  },

  async logout() {
    try {
      await api('/api/auth/logout', { method: 'POST', noRetry: true });
    } catch (error) {
      if (!(error instanceof ApiError)) throw error;
    }
    set({ accessToken: null, user: null, profile: null, status: 'guest' });
  },

  async reloadMe() {
    const me = await api<{
      user: User;
      profile: Profile;
      settings: PlayerSettings;
    }>('/api/users/me');
    set({ user: me.user, profile: me.profile, settings: me.settings });
  },

  setProfile(profile) {
    set({ profile });
  },
}));

setTokenSource({
  get: () => useAuth.getState().accessToken,
  refresh: refreshAccessToken,
});
export { refreshAccessToken };
