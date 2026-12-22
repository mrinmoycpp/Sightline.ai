import React, { createContext, useCallback, useContext, useEffect, useState } from 'react';
import { get, post } from '../lib/api';

export interface Membership {
  id: string;
  name: string;
  slug: string;
  role: 'owner' | 'admin' | 'editor' | 'viewer';
  brandName?: string | null;
  brandColor?: string | null;
}
export interface User {
  id: string;
  email: string;
  name: string;
  emailVerifiedAt?: string | null;
}

interface AuthState {
  user: User | null;
  memberships: Membership[];
  orgId: string | null;
  loading: boolean;
  refresh: () => Promise<void>;
  login: (email: string, password: string) => Promise<void>;
  signup: (body: Record<string, unknown>) => Promise<any>;
  logout: () => Promise<void>;
  setOrgId: (id: string) => void;
}

const AuthContext = createContext<AuthState | null>(null);
const ORG_KEY = 'sightline_org_id';

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const [user, setUser] = useState<User | null>(null);
  const [memberships, setMemberships] = useState<Membership[]>([]);
  const [orgId, setOrgIdState] = useState<string | null>(() => localStorage.getItem(ORG_KEY));
  const [loading, setLoading] = useState(true);

  const refresh = useCallback(async () => {
    try {
      const data = await get<{ user: User; memberships: Membership[] }>('/auth/me');
      setUser(data.user);
      setMemberships(data.memberships);
      setOrgIdState((prev) => {
        const valid = data.memberships.find((m) => m.id === prev);
        const next = valid?.id || data.memberships[0]?.id || null;
        if (next) localStorage.setItem(ORG_KEY, next);
        else localStorage.removeItem(ORG_KEY);
        return next;
      });
    } catch {
      setUser(null);
      setMemberships([]);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => { void refresh(); }, [refresh]);

  const setOrgId = (id: string) => {
    localStorage.setItem(ORG_KEY, id);
    setOrgIdState(id);
  };

  const login = async (email: string, password: string) => {
    const data = await post('/auth/login', { email, password });
    if (data.organizationId) setOrgId(data.organizationId);
    await refresh();
  };

  const signup = async (body: Record<string, unknown>) => {
    const data = await post('/auth/signup', body);
    if (data.organizationId) setOrgId(data.organizationId);
    await refresh();
    return data;
  };

  const logout = async () => {
    await post('/auth/logout').catch(() => undefined);
    setUser(null);
    setMemberships([]);
    setOrgIdState(null);
    localStorage.removeItem(ORG_KEY);
  };

  return (
    <AuthContext.Provider value={{ user, memberships, orgId, loading, refresh, login, signup, logout, setOrgId }}>
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth() {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('useAuth must be used inside AuthProvider');
  return ctx;
}

export function orgHeaders(orgId: string | null): Record<string, string> {
  return orgId ? { 'X-Organization-Id': orgId } : {};
}
