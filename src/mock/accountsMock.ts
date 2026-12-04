import type { AuthSession, LoginResponse, UsvCredentials, UsvRegistration } from "../api/auth";
import { ApiError } from "../api/client";

// Conturi USV cu e-mail și parolă, doar pentru modul mock. Conturile create se țin în
// localStorage ca să meargă și după reîncărcare; parola nu se salvează, ci doar hash-ul ei.

type Account = { email: string; name: string; role: "student" | "professor"; salt: string; hash: string };

const STORAGE_KEY = "mockAccounts";
const TOKEN_PREFIX = "mock-token-account:";

// Cont gata făcut pentru teste locale.
const DEMO = { email: "andrei.munteanu@student.usv.ro", password: "demo1234", name: "Andrei Munteanu" };

const normalize = (email: string) => email.trim().toLowerCase();

function readAccounts(): Account[] {
  try {
    const stored: unknown = JSON.parse(localStorage.getItem(STORAGE_KEY) ?? "[]");
    return Array.isArray(stored) ? stored : [];
  } catch {
    return [];
  }
}

async function hashPassword(password: string, salt: string): Promise<string> {
  const encoder = new TextEncoder();
  const key = await crypto.subtle.importKey("raw", encoder.encode(password), "PBKDF2", false, ["deriveBits"]);
  const bits = await crypto.subtle.deriveBits(
    { name: "PBKDF2", hash: "SHA-256", salt: encoder.encode(salt), iterations: 200_000 },
    key,
    256,
  );
  return Array.from(new Uint8Array(bits), (byte) => byte.toString(16).padStart(2, "0")).join("");
}

/** Sesiunea contului căruia îi aparține token-ul, dacă există. */
export function accountSession(token: string): AuthSession | undefined {
  if (!token.startsWith(TOKEN_PREFIX)) return undefined;
  const email = token.slice(TOKEN_PREFIX.length);
  if (email === DEMO.email) return { userId: email, name: DEMO.name, role: "student" };
  const account = readAccounts().find((item) => item.email === email);
  return account && { userId: email, name: account.name, role: account.role };
}

function sessionResponse(email: string): LoginResponse {
  const token = TOKEN_PREFIX + email;
  const user = accountSession(token);
  if (!user) throw new ApiError("Contul nu a putut fi salvat în acest browser.", 400, "ACCOUNT_NOT_SAVED");
  return { token, user };
}

export async function loginAccount(credentials: UsvCredentials): Promise<LoginResponse> {
  const email = normalize(credentials.email);
  const account = readAccounts().find((item) => item.email === email);
  const valid =
    email === DEMO.email
      ? credentials.password === DEMO.password
      : account !== undefined && (await hashPassword(credentials.password, account.salt)) === account.hash;
  if (!valid) throw new ApiError("E-mailul sau parola nu este corectă.", 401, "INVALID_CREDENTIALS");
  return sessionResponse(email);
}

export async function registerAccount(registration: UsvRegistration): Promise<LoginResponse> {
  const email = normalize(registration.email);
  const accounts = readAccounts();
  if (email === DEMO.email || accounts.some((item) => item.email === email)) {
    throw new ApiError("Există deja un cont cu acest e-mail. Intră în cont.", 409, "EMAIL_ALREADY_USED");
  }
  const salt = crypto.randomUUID();
  const account: Account = {
    email,
    name: `${registration.firstName.trim()} ${registration.lastName.trim()}`,
    // @student.usv.ro → student, @usm.ro → cadru didactic.
    role: email.endsWith("@student.usv.ro") ? "student" : "professor",
    salt,
    hash: await hashPassword(registration.password, salt),
  };
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify([...accounts, account]));
  } catch {
    // localStorage indisponibil: sessionResponse întoarce eroarea.
  }
  return sessionResponse(email);
}
