'use client';

import { create } from 'zustand';
import { api, ApiError, setTokenSource } from '../api';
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

/** Waits between start-up attempts: long enough for a sleeping API to wake (about a minute). */
const BOOT_RETRY_MS = [0, 1000, 2000, 4000, 8000, 15000, 15000, 15000, 15000];

const requestRefresh = () =>
  fetch('/api/auth/refresh', {
    method: 'POST',
    credentials: 'include',
    headers: { 'X-Requested-With': 'tamatsuki' },
  });

/**
 * Refresh tokens work once, and the API ends the session if one is reused. All
 * tabs share the cookie, so they take turns and each sends the latest token.
 */
async function refreshInTurn(): Promise<Response> {
  // Web Locks are missing on plain-HTTP origins other than localhost
  if (!navigator.locks) return requestRefresh();
  return await navigator.locks.request('tamatsuki-refresh', requestRefresh);
}

let refreshing: Promise<string | null> | null = null;

/**
 * One refresh at a time: concurrent 401s share the same rotation request. Only
 * a 401 means signed out; on any other failure the session is left alone.
 */
async function refreshAccessToken(): Promise<string | null> {
  if (!refreshing) {
    refreshing = (async () => {
      try {
        const res = await refreshInTurn();
        if (res.status === 401) {
          useAuth.setState({
            accessToken: null,
            user: null,
            profile: null,
            status: 'guest',
          });
          return null;
        }
        if (!res.ok) return null;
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
    for (const delay of BOOT_RETRY_MS) {
      if (delay) await new Promise((resolve) => setTimeout(resolve, delay));
      // Signed in through the form, or found to be signed out, in the meantime
      if (get().status !== 'loading') return;
      if (await refreshAccessToken()) {
        try {
          await get().reloadMe();
          set({ status: 'authenticated' });
          return;
        } catch {
          // Try again
        }
      }
      if (get().status !== 'loading') return;
    }
    set({ status: 'guest', accessToken: null, user: null });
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
