import React, { createContext, useCallback, useContext, useEffect, useState } from 'react';
import type { SessionInfoDTO } from '@srt/shared';
import { apiRequest, setCsrfToken } from '@/services/api';

interface AuthContextValue {
  authenticated: boolean;
  loading: boolean;
  expiresAt: string | null;
  login: (passphrase: string) => Promise<void>;
  logout: () => Promise<void>;
  refresh: () => Promise<void>;
}

const AuthContext = createContext<AuthContextValue | null>(null);

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const [authenticated, setAuthenticated] = useState(false);
  const [expiresAt, setExpiresAt] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);

  const refresh = useCallback(async () => {
    try {
      const info = await apiRequest<SessionInfoDTO>('/api/auth/session');
      setAuthenticated(info.authenticated);
      setExpiresAt(info.expiresAt);
      setCsrfToken(info.csrfToken);
    } catch {
      setAuthenticated(false);
      setExpiresAt(null);
      setCsrfToken(null);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void refresh();
  }, [refresh]);

  const login = useCallback(async (passphrase: string) => {
    const info = await apiRequest<SessionInfoDTO>('/api/auth/login', {
      method: 'POST',
      body: JSON.stringify({ passphrase })
    });
    setAuthenticated(info.authenticated);
    setExpiresAt(info.expiresAt);
    setCsrfToken(info.csrfToken);
  }, []);

  const logout = useCallback(async () => {
    await apiRequest('/api/auth/logout', { method: 'POST' });
    setAuthenticated(false);
    setExpiresAt(null);
    setCsrfToken(null);
  }, []);

  return (
    <AuthContext.Provider value={{ authenticated, loading, expiresAt, login, logout, refresh }}>
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth() {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('useAuth must be used inside AuthProvider');
  return ctx;
}
