import type {
  AuthSession,
  ExternalRegisterInput,
  UsvCredentials,
  UsvRegistration,
} from "../api/auth";
import { accountSession, loginAccount, registerAccount } from "./accountsMock";

const usvUser: AuthSession = { userId: "1", name: "Student USV", role: "student" };

const sessionsByToken: Record<string, AuthSession> = {
  "mock-token-usv": usvUser,
};

export const MOCK_ADMIN_TOKEN = "mock-token-admin";
const mockAdmin = {
  id: "4",
  name: "Administratorul Bazei Sportive",
  email: "admin@usv.ro",
  role: "administrator",
};

const renamed: Record<string, { firstName: string; lastName: string }> = {};
const externalEmailByToken: Record<string, string> = {};
const externalAccounts = new Map<
  string,
  { password: string; user: AuthSession; verified: boolean; token: string }
>();

const sessionFor = (token: string): AuthSession | undefined => {
  const session = sessionsByToken[token] ?? accountSession(token);
  const names = renamed[token];
  return session && names ? { ...session, name: `${names.firstName} ${names.lastName}` } : session;
};

function profileOf(token: string, session: AuthSession) {
  const [first = "", ...rest] = session.name.split(/\s+/);
  const names = renamed[token] ?? { firstName: first, lastName: rest.join(" ") };
  const email =
    externalEmailByToken[token] ??
    (session.userId.includes("@")
      ? session.userId
      : session.role === "guest"
        ? "vizitator@exemplu.ro"
        : "student.usv@student.usv.ro");
  return { ...session, id: session.userId, email, ...names, createdAt: "2026-10-01T09:00:00+03:00" };
}

export function mockRoleForToken(token: string | null | undefined): string | null {
  if (!token) return null;
  if (token === MOCK_ADMIN_TOKEN) return mockAdmin.role;
  return sessionFor(token)?.role ?? null;
}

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

  if (path === "/auth/external/register" && method === "POST") {
    if (
      !body ||
      typeof body !== "object" ||
      !("name" in body) ||
      !("email" in body) ||
      !("password" in body) ||
      !("acceptTerms" in body) ||
      body.acceptTerms !== true ||
      typeof body.name !== "string" ||
      typeof body.email !== "string" ||
      typeof body.password !== "string"
    ) {
      throw new Error("Date de înregistrare invalide.");
    }

    const registration = body as ExternalRegisterInput;
    const email = registration.email.trim().toLowerCase();
    if (externalAccounts.has(email)) throw new Error("Există deja un cont cu acest e-mail.");
    const userId = `external-${externalAccounts.size + 1}`;
    const verificationToken = `mock-verification-${externalAccounts.size + 1}`;
    externalAccounts.set(email, {
      password: registration.password,
      verified: false,
      token: verificationToken,
      user: { userId, name: registration.name.trim(), role: "guest" },
    });
    return {
      success: true,
      data: {
        userId,
        emailVerificationRequired: true,
        verificationToken,
      },
    };
  }

  if (path === "/auth/external/verify-email" && method === "POST") {
    const verificationToken =
      body && typeof body === "object" && "token" in body ? String(body.token) : "";
    const account = Array.from(externalAccounts.values()).find(
      (candidate) => candidate.token === verificationToken,
    );
    if (!account) throw new Error("Linkul de verificare nu este valid.");
    account.verified = true;
    return { success: true, data: undefined };
  }

  if (path === "/auth/external/login" && method === "POST") {
    if (
      !body ||
      typeof body !== "object" ||
      !("email" in body) ||
      !("password" in body)
    ) {
      throw new Error("E-mailul sau parola nu sunt corecte.");
    }
    const email = String(body.email).trim().toLowerCase();
    const account = externalAccounts.get(email);
    if (!account || account.password !== String(body.password)) {
      throw new Error("E-mailul sau parola nu sunt corecte.");
    }
    if (!account.verified) throw new Error("Verifică adresa de e-mail înainte de autentificare.");
    const accessToken = `mock-token-${account.user.userId}`;
    sessionsByToken[accessToken] = account.user;
    externalEmailByToken[accessToken] = email;
    return {
      success: true,
      data: {
        accessToken,
        refreshToken: `mock-refresh-${account.user.userId}`,
        expiresIn: 3600,
        user: {
          id: account.user.userId,
          name: account.user.name,
          role: "external",
        },
      },
    };
  }

  if (path === "/users/me" && method === "GET") {
    if (token === MOCK_ADMIN_TOKEN) {
      return { success: true, data: mockAdmin };
    }
    const user = token ? sessionFor(token) : undefined;
    if (!user || !token) throw new Error("Neautentificat");
    return { success: true, data: profileOf(token, user) };
  }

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
