import { create } from 'zustand';
import type { AuthUser } from '../types/domain';

export interface DbConnectionErrorState {
  message: string;
  host?: string;
  port?: number;
  database?: string;
}

interface AuthState {
  accessToken: string | null;
  refreshToken: string | null;
  user: AuthUser | null;
  isHydrating: boolean;
  dbError: DbConnectionErrorState | null;
  setSession: (payload: { accessToken: string; refreshToken?: string; user: AuthUser }) => void;
  clearSession: () => void;
  setHydrating: (val: boolean) => void;
  setDbError: (err: DbConnectionErrorState | null) => void;
  can: (module: string, action: string) => boolean;
}

const REFRESH_STORAGE_KEY = 'exportdocs_rt';

export const useAuthStore = create<AuthState>((set, get) => ({
  accessToken: null,
  refreshToken: typeof window !== 'undefined' ? sessionStorage.getItem(REFRESH_STORAGE_KEY) : null,
  user: null,
  isHydrating: true,
  dbError: null,
  setSession: ({ accessToken, refreshToken, user }) => {
    if (refreshToken && typeof window !== 'undefined') {
      sessionStorage.setItem(REFRESH_STORAGE_KEY, refreshToken);
    }
    set((prev) => ({
      accessToken,
      refreshToken: refreshToken ?? prev.refreshToken,
      user,
      isHydrating: false,
      dbError: null,
    }));
  },
  clearSession: () => {
    if (typeof window !== 'undefined') {
      sessionStorage.removeItem(REFRESH_STORAGE_KEY);
    }
    set({ accessToken: null, refreshToken: null, user: null, isHydrating: false });
  },
  setHydrating: (val) => set({ isHydrating: val }),
  setDbError: (err) => set({ dbError: err }),
  can: (module, action) => {
    const u = get().user;
    if (!u) return false;
    if (u.roles.some((r) => r.code === 'SUPER_ADMIN')) return true;
    return u.permissions.includes(`${module}:${action}`) || u.permissions.includes(`${module}:Manage`);
  },
}));
