import { create } from 'zustand';
import { api, getStoredToken, setStoredToken } from '@/services/api';
import type { User, UserSettings } from '@/types';

interface AuthState {
  user: User | null;
  loading: boolean;
  initialized: boolean;
  error: string | null;
  initialize: () => Promise<void>;
  login: (identifier: string, password: string) => Promise<void>;
  register: (email: string, username: string, password: string, displayName?: string) => Promise<void>;
  logout: () => Promise<void>;
  updateSettings: (partial: Partial<{
    theme: string;
    editor_font_size: number;
    autosave_enabled: boolean;
    autosave_interval_ms: number;
    tab_size: number;
    verilog_standard: string;
    show_minimap: boolean;
  }>) => Promise<void>;
  refreshUser: () => Promise<void>;
}

let initPromise: Promise<void> | null = null;

export const useAuthStore = create<AuthState>((set, get) => ({
  user: null,
  loading: false,
  initialized: false,
  error: null,

  initialize: async () => {
    if (get().initialized) return;
    if (initPromise) return initPromise;
    set({ loading: true, error: null });
    initPromise = (async () => {
      try {
        const res = await api.me();
        set({ user: res.user, initialized: true, loading: false });
      } catch {
        if (getStoredToken()) {
          setStoredToken(null);
        }
        set({ user: null, initialized: true, loading: false });
      } finally {
        initPromise = null;
      }
    })();
    return initPromise;
  },

  login: async (identifier, password) => {
    set({ loading: true, error: null });
    try {
      const res = await api.login({ identifier, password });
      setStoredToken(res.accessToken);
      set({ user: res.user, loading: false, initialized: true });
    } catch (err) {
      set({ loading: false, error: err instanceof Error ? err.message : 'Login failed' });
      throw err;
    }
  },

  register: async (email, username, password, displayName) => {
    set({ loading: true, error: null });
    try {
      const res = await api.register({ email, username, password, display_name: displayName });
      setStoredToken(res.accessToken);
      set({ user: res.user, loading: false, initialized: true });
    } catch (err) {
      set({ loading: false, error: err instanceof Error ? err.message : 'Registration failed' });
      throw err;
    }
  },

  logout: async () => {
    try {
      await api.logout();
    } catch {
      // ignore
    }
    setStoredToken(null);
    // Re-check local dev mode session if enabled
    try {
      const res = await api.me();
      set({ user: res.user, error: null });
    } catch {
      set({ user: null, error: null });
    }
  },

  updateSettings: async (partial) => {
    try {
      const updated: UserSettings = await api.updateSettings(partial);
      const current = get().user;
      if (current) {
        set({ user: { ...current, settings: updated }, error: null });
      }
    } catch (err) {
      set({ error: err instanceof Error ? err.message : 'Failed to save workspace settings' });
    }
  },

  refreshUser: async () => {
    try {
      const res = await api.me();
      set({ user: res.user });
    } catch {
      // ignore
    }
  },
}));
