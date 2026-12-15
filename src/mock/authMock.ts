import type { AuthSession, LoginResponse, UsvCredentials, UsvRegistration } from "../api/auth";
import { accountSession, loginAccount, registerAccount } from "./accountsMock";

// Mock pentru autentificare, separat de apiMock.ts.
// Întoarce undefined pentru cererile care nu țin de autentificare.

const usvUser: AuthSession = { userId: "1", name: "Student USV", role: "student" };
const guestUser: AuthSession = { userId: "guest", name: "Vizitator", role: "guest" };

const sessionsByToken: Record<string, AuthSession> = {
  "mock-token-usv": usvUser,
  "mock-token-guest": guestUser,
};

// Administratorul există doar în mock și NU are buton de login: rolul de
// administrator nu se alege din interfață. Pentru teste locale, în consola
// browserului: localStorage.setItem("authToken", "mock-token-admin") și reîncarcă.
// /users/me răspunde în forma din contract (`User`), ca backend-ul real.
export const MOCK_ADMIN_TOKEN = "mock-token-admin";
const mockAdmin = { id: "4", name: "Administratorul Bazei Sportive", email: "admin@usv.ro", role: "administrator" };

// Numele schimbate din „Profilul meu” (PATCH /users/me), pe token, cât timp e deschisă pagina.
const renamed: Record<string, { firstName: string; lastName: string }> = {};

const sessionFor = (token: string): AuthSession | undefined => {
  const session = sessionsByToken[token] ?? accountSession(token);
  const names = renamed[token];
  return session && names ? { ...session, name: `${names.firstName} ${names.lastName}` } : session;
};

/** Profilul în forma din contract (`User`): numele, e-mailul și rolul. */
function profileOf(token: string, session: AuthSession) {
  const [first = "", ...rest] = session.name.split(/\s+/);
  const names = renamed[token] ?? { firstName: first, lastName: rest.join(" ") };
  const email = session.userId.includes("@") ? session.userId : session.role === "guest" ? "vizitator@exemplu.ro" : "student.usv@student.usv.ro";
  return { ...session, id: session.userId, email, ...names, createdAt: "2026-10-01T09:00:00+03:00" };
}

/** Rolul din contract pentru un token mock (folosit de mock-ul de administrare). */
export function mockRoleForToken(token: string | null | undefined): string | null {
  if (!token) return null;
  if (token === MOCK_ADMIN_TOKEN) return mockAdmin.role;
  return sessionFor(token)?.role ?? null;
}

const login = (token: string): { success: true; data: LoginResponse } => ({
  success: true,
  data: { token, user: sessionsByToken[token] },
});

export async function authMockHandler(
  path: string,
  method: "GET" | "POST" | "PATCH" | "DELETE",
  token?: string | null,
  body?: unknown,
) {
  if (path === "/auth/login" && method === "POST") {
    return { success: true, data: await loginAccount(body as UsvCredentials) };
  }

  if (path === "/auth/register" && method === "POST") {
    return { success: true, data: await registerAccount(body as UsvRegistration) };
  }

  if (path === "/auth/guest" && method === "POST") {
    return login("mock-token-guest");
  }

  if (path === "/users/me" && method === "GET") {
    if (token === MOCK_ADMIN_TOKEN) {
      return { success: true, data: mockAdmin };
    }
    const user = token ? sessionFor(token) : undefined;
    if (!user || !token) {
      throw new Error("Neautentificat");
    }
    return { success: true, data: profileOf(token, user) };
  }

  // „Profilul meu”: prenumele și numele (1–50 de caractere), ca PATCH /users/me din backend.
  if (path === "/users/me" && method === "PATCH") {
    const user = token ? sessionFor(token) : undefined;
    if (!user || !token) throw new Error("Neautentificat");
    const payload = (body ?? {}) as { firstName?: unknown; lastName?: unknown };
    const clean = (value: unknown) => (typeof value === "string" ? value.trim() : "");
    const current = profileOf(token, user);
    const firstName = clean(payload.firstName) || current.firstName;
    const lastName = clean(payload.lastName) || current.lastName;
    if (firstName.length > 50 || lastName.length > 50) throw new Error("Numele are cel mult 50 de caractere.");
    renamed[token] = { firstName, lastName };
    return { success: true, data: profileOf(token, sessionFor(token) ?? user) };
  }

  return undefined;
}
