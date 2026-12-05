import { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import { api, setAuthHandlers } from './api.js';

const AuthContext = createContext(null);

export function AuthProvider({ children }) {
  const [state, setState] = useState({ loading: true, user: null, settings: null, today: null, needsSetup: false });

  const refresh = useCallback(async () => {
    try {
      const me = await api.get('/auth/me', { silent401: true });
      setState({ loading: false, user: me.user, settings: me.settings, today: me.today, needsSetup: false });
      return me;
    } catch (e) {
      if (e.status === 401) {
        let needsSetup = false;
        try {
          needsSetup = (await api.get('/setup/status')).needs_setup;
        } catch {
          /* ignore */
        }
        setState({ loading: false, user: null, settings: null, today: null, needsSetup });
        return null;
      }
      setState((s) => ({ ...s, loading: false, error: e }));
      return null;
    }
  }, []);

  useEffect(() => {
    setAuthHandlers({
      onUnauthorized: () => setState((s) => (s.user ? { ...s, user: null } : s)),
      onMustChangePassword: () => setState((s) => (s.user ? { ...s, user: { ...s.user, must_change_password: 1 } } : s)),
    });
    refresh();
  }, [refresh]);

  const logout = useCallback(async () => {
    try {
      await api.post('/auth/logout');
    } finally {
      setState((s) => ({ ...s, user: null }));
    }
  }, []);

  const value = useMemo(() => ({
    ...state,
    isAdmin: state.user?.role === 'admin',
    isManager: !!state.user?.is_manager,
    refresh,
    logout,
    setSettings: (settings) => setState((s) => ({ ...s, settings: { ...s.settings, ...settings } })),
  }), [state, refresh, logout]);

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export const useAuth = () => useContext(AuthContext);
