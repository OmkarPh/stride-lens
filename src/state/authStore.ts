import { create } from 'zustand';
import { Browser } from '@capacitor/browser';
import { Capacitor } from '@capacitor/core';
import { DEFAULT_CLOUD_SYNC_URL, loadCloudSyncConfig, saveCloudSyncConfig } from '../core/sync/cloudSync';

const AUTH_STORAGE_KEY = 'stridelens:auth';

export interface AuthUser {
  id: string;
  email: string | null;
  displayName: string;
  authProvider: string;
  avatarUrl?: string | null;
}

interface PersistedAuth {
  sessionToken: string;
  user: AuthUser;
  mcpToken: string;
}

const DEFAULT_API_ORIGIN = DEFAULT_CLOUD_SYNC_URL.replace(/\/api\/sync\/?$/, '').replace(/\/+$/, '');

function apiOrigin(): string {
  const syncUrl = loadCloudSyncConfig().syncUrl || DEFAULT_CLOUD_SYNC_URL;
  const origin = syncUrl.replace(/\/api\/sync\/?$/, '').replace(/\/+$/, '');
  if (!origin || !/^https?:\/\//i.test(origin) || /^https?:\/\/stride-lens\.vercel\.app$/i.test(origin)) {
    return DEFAULT_API_ORIGIN;
  }
  return origin;
}

function readPersistedAuth(): PersistedAuth | null {
  try {
    const raw = localStorage.getItem(AUTH_STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<PersistedAuth>;
    if (!parsed.sessionToken || !parsed.user?.id) return null;
    return {
      sessionToken: parsed.sessionToken,
      user: parsed.user,
      mcpToken: parsed.mcpToken || '',
    };
  } catch {
    return null;
  }
}

function writePersistedAuth(data: PersistedAuth | null): void {
  try {
    if (!data) {
      localStorage.removeItem(AUTH_STORAGE_KEY);
    } else {
      localStorage.setItem(AUTH_STORAGE_KEY, JSON.stringify(data));
    }
  } catch {
    // Ignore storage errors
  }
}

function syncMcpToCloudConfig(userId: string, mcpToken: string): void {
  const cfg = loadCloudSyncConfig();
  saveCloudSyncConfig({
    ...cfg,
    userId,
    mcpToken,
  });
}

interface AuthState {
  hydrated: boolean;
  user: AuthUser | null;
  sessionToken: string | null;
  mcpToken: string;
  authOpen: boolean;
  authReason: string | null;
  pendingCallback: (() => void) | null;
  hydrate: () => Promise<void>;
  openAuth: (opts?: { reason?: string; onAuthenticated?: () => void }) => void;
  closeAuth: () => void;
  signInWithEmail: (email: string, password: string) => Promise<void>;
  signUpWithEmail: (email: string, password: string, name?: string) => Promise<void>;
  startGoogleSignIn: () => Promise<void>;
  completeTokenSignIn: (token: string) => Promise<void>;
  rotateMcpToken: () => Promise<string>;
  deleteAccount: () => Promise<void>;
  signOut: () => void;
}

export const useAuthStore = create<AuthState>((set, get) => ({
  hydrated: false,
  user: null,
  sessionToken: null,
  mcpToken: '',
  authOpen: false,
  authReason: null,
  pendingCallback: null,

  hydrate: async () => {
    const saved = readPersistedAuth();
    if (saved) {
      set({
        hydrated: true,
        user: saved.user,
        sessionToken: saved.sessionToken,
        mcpToken: saved.mcpToken,
      });
    } else {
      set({ hydrated: true });
    }

    // Handle Google OAuth redirect hash (#auth_token=...) on Web/PWA
    if (typeof window !== 'undefined' && window.location.hash.includes('auth_token=')) {
      const params = new URLSearchParams(window.location.hash.slice(1));
      const token = params.get('auth_token');
      if (token) {
        try {
          window.history.replaceState(null, '', window.location.pathname + window.location.search);
        } catch {
          // ignore
        }
        await get().completeTokenSignIn(token).catch(() => {});
      }
    }
  },

  openAuth: (opts) => {
    set({
      authOpen: true,
      authReason: opts?.reason ?? null,
      pendingCallback: opts?.onAuthenticated ?? null,
    });
  },

  closeAuth: () => {
    set({ authOpen: false, authReason: null, pendingCallback: null });
  },

  signInWithEmail: async (email, password) => {
    const res = await fetch(`${apiOrigin()}/api/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email, password }),
    });
    const data = (await res.json().catch(() => ({}))) as {
      token?: string;
      user?: AuthUser;
      mcpToken?: string;
      error?: string;
    };
    if (!res.ok || !data.token || !data.user) {
      throw new Error(data.error || 'Sign in failed');
    }
    const persisted: PersistedAuth = {
      sessionToken: data.token,
      user: data.user,
      mcpToken: data.mcpToken || '',
    };
    writePersistedAuth(persisted);
    syncMcpToCloudConfig(data.user.id, persisted.mcpToken);
    const cb = get().pendingCallback;
    set({
      user: data.user,
      sessionToken: data.token,
      mcpToken: persisted.mcpToken,
      authOpen: false,
      authReason: null,
      pendingCallback: null,
    });
    cb?.();
  },

  signUpWithEmail: async (email, password, name) => {
    const res = await fetch(`${apiOrigin()}/api/auth/signup`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email, password, name }),
    });
    const data = (await res.json().catch(() => ({}))) as {
      token?: string;
      user?: AuthUser;
      mcpToken?: string;
      error?: string;
    };
    if (!res.ok || !data.token || !data.user) {
      throw new Error(data.error || 'Account creation failed');
    }
    const persisted: PersistedAuth = {
      sessionToken: data.token,
      user: data.user,
      mcpToken: data.mcpToken || '',
    };
    writePersistedAuth(persisted);
    syncMcpToCloudConfig(data.user.id, persisted.mcpToken);
    const cb = get().pendingCallback;
    set({
      user: data.user,
      sessionToken: data.token,
      mcpToken: persisted.mcpToken,
      authOpen: false,
      authReason: null,
      pendingCallback: null,
    });
    cb?.();
  },

  startGoogleSignIn: async () => {
    const origin = apiOrigin();
    if (Capacitor.isNativePlatform()) {
      await Browser.open({ url: `${origin}/api/auth/google/start?platform=android` });
    } else {
      const redirect = `${window.location.origin}${window.location.pathname}`;
      window.location.href = `${origin}/api/auth/google/start?platform=web&redirect=${encodeURIComponent(redirect)}`;
    }
  },

  completeTokenSignIn: async (token) => {
    const res = await fetch(`${apiOrigin()}/api/auth/me`, {
      headers: { Authorization: `Bearer ${token}` },
    });
    const data = (await res.json().catch(() => ({}))) as {
      user?: AuthUser;
      mcpToken?: string;
      error?: string;
    };
    if (!res.ok || !data.user) {
      throw new Error(data.error || 'Session verification failed');
    }
    const persisted: PersistedAuth = {
      sessionToken: token,
      user: data.user,
      mcpToken: data.mcpToken || '',
    };
    writePersistedAuth(persisted);
    syncMcpToCloudConfig(data.user.id, persisted.mcpToken);
    const cb = get().pendingCallback;
    set({
      user: data.user,
      sessionToken: token,
      mcpToken: persisted.mcpToken,
      authOpen: false,
      authReason: null,
      pendingCallback: null,
    });
    cb?.();
  },

  rotateMcpToken: async () => {
    const token = get().sessionToken;
    if (!token) throw new Error('Sign in required');
    const res = await fetch(`${apiOrigin()}/api/auth/mcp-token/rotate`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${token}` },
    });
    const data = (await res.json().catch(() => ({}))) as { mcpToken?: string; error?: string };
    if (!res.ok || !data.mcpToken) {
      throw new Error(data.error || 'Failed to rotate MCP token');
    }
    const cur = get();
    if (cur.user && cur.sessionToken) {
      writePersistedAuth({ sessionToken: cur.sessionToken, user: cur.user, mcpToken: data.mcpToken });
      syncMcpToCloudConfig(cur.user.id, data.mcpToken);
    }
    set({ mcpToken: data.mcpToken });
    return data.mcpToken;
  },

  deleteAccount: async () => {
    const token = get().sessionToken;
    if (!token) throw new Error('Sign in required');
    const res = await fetch(`${apiOrigin()}/api/auth/account`, {
      method: 'DELETE',
      headers: { Authorization: `Bearer ${token}` },
    });
    const data = (await res.json().catch(() => ({}))) as { ok?: boolean; error?: string };
    if (!res.ok || !data.ok) {
      throw new Error(data.error || 'Failed to delete account');
    }
    get().signOut();
  },

  signOut: () => {
    writePersistedAuth(null);
    const cfg = loadCloudSyncConfig();
    saveCloudSyncConfig({
      ...cfg,
      userId: undefined,
      syncKey: '',
      mcpToken: '',
      lastSyncedAt: undefined,
      lastSyncedCount: undefined,
      syncedSignatures: undefined,
    });
    set({
      user: null,
      sessionToken: null,
      mcpToken: '',
      authOpen: false,
      authReason: null,
      pendingCallback: null,
    });
  },
}));
