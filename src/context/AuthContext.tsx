import { useCallback, useEffect, useMemo, useState, type ReactNode } from "react";
import * as authApi from "../api/auth";
import type {
  AuthSession,
  ExternalRegisterInput,
  LoginResponse,
  UsvCredentials,
  UsvRegistration,
} from "../api/auth";
import {
  ADMIN_ACTIVITY_KEY,
  AUTH_EXPIRED_EVENT,
  endServerSession,
  getAuthToken,
  saveAuthTokens,
} from "../api/client";
import { AuthContext, type AuthContextValue } from "./useAuth";

/** Salvează (sau șterge, cu `null`) token-urile sesiunii. */
function saveTokens(token: string | null, refreshToken?: string) {
  try {
    // La orice login sau logout, ora ultimei activități din admin pornește de la zero,
    // ca o oră veche (din sesiunea anterioară) să nu delogheze o sesiune nouă.
    localStorage.removeItem(ADMIN_ACTIVITY_KEY);
  } catch {
    // localStorage indisponibil (ex. mod privat).
  }
  saveAuthTokens(token, refreshToken ?? null);
}

export function AuthProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<AuthSession | null>(null);
  const [loading, setLoading] = useState(() => getAuthToken() !== null);

  // La pornire, dacă există un token salvat, restaurăm sesiunea.
  useEffect(() => {
    if (!getAuthToken()) {
      return;
    }
    // Un token de acces expirat se reînnoiește automat (api/client.ts); abia dacă nici
    // asta nu merge, sesiunea se închide.
    authApi
      .getCurrentUser()
      .then(setUser)
      .catch(() => saveTokens(null))
      .finally(() => setLoading(false));
  }, []);

  // Sesiunea a expirat definitiv (reînnoirea nu a reușit): utilizatorul ajunge la
  // autentificare (RequireAuth), indiferent pe ce pagină era.
  useEffect(() => {
    const expired = () => setUser(null);
    window.addEventListener(AUTH_EXPIRED_EVENT, expired);
    return () => window.removeEventListener(AUTH_EXPIRED_EVENT, expired);
  }, []);

  const startSession = useCallback(({ token, refreshToken, user: sessionUser }: LoginResponse) => {
    saveTokens(token, refreshToken);
    setUser(sessionUser);
  }, []);

  const loginWithUsv = useCallback(
    async (credentials: UsvCredentials) => startSession(await authApi.loginWithUsv(credentials)),
    [startSession],
  );
  const registerWithUsv = useCallback(
    async (registration: UsvRegistration) => startSession(await authApi.registerWithUsv(registration)),
    [startSession],
  );
  const loginAsExternal = useCallback(
    async (email: string, password: string) =>
      startSession(await authApi.loginAsExternal(email, password)),
    [startSession],
  );
  const registerExternal = useCallback(
    (payload: ExternalRegisterInput) => authApi.registerExternal(payload),
    [],
  );

  // Deconectarea: sesiunea se încheie și în backend (token-urile copiate nu mai
  // funcționează), apoi token-urile se șterg din browser. Cererea către server nu
  // întârzie deconectarea: pleacă cu token-ul curent, înainte de ștergere.
  const logout = useCallback(() => {
    void endServerSession();
    saveTokens(null);
    setUser(null);
  }, []);

  // Profilul salvat: meniul și bara de sus arată imediat noul nume.
  const updateUserName = useCallback((name: string) => {
    const trimmed = name.trim();
    if (trimmed) setUser((current) => (current ? { ...current, name: trimmed } : current));
  }, []);

  const value = useMemo<AuthContextValue>(
    () => ({
      user,
      loading,
      loginWithUsv,
      registerWithUsv,
      loginAsExternal,
      registerExternal,
      logout,
      updateUserName,
    }),
    [user, loading, loginWithUsv, registerWithUsv, loginAsExternal, registerExternal, logout, updateUserName],
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}
