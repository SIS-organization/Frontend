import { createContext, useContext } from "react";
import type { AuthSession, UsvCredentials, UsvRegistration } from "../api/auth";

export type AuthContextValue = {
  user: AuthSession | null;
  loading: boolean;
  loginWithUsv: (credentials: UsvCredentials) => Promise<void>;
  registerWithUsv: (registration: UsvRegistration) => Promise<void>;
  loginAsGuest: () => Promise<void>;
  logout: () => void;
  /** Numele afișat se schimbă după salvarea profilului (fără o nouă autentificare). */
  updateUserName: (name: string) => void;
};

export const AuthContext = createContext<AuthContextValue | null>(null);

export function useAuth(): AuthContextValue {
  const context = useContext(AuthContext);
  if (!context) {
    throw new Error("useAuth trebuie folosit în interiorul AuthProvider");
  }
  return context;
}
