import type { AuthSession, LoginResponse, UsvCredentials, UsvRegistration } from "../api/auth";
import { ApiError } from "../api/client";
import { randomId } from "../utils/randomId";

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

// Fără HTTPS (ex. de pe telefon, pe adresa din rețea) browserul nu oferă `crypto.subtle`.
// Atunci folosim un hash simplu, doar ca să nu ținem parola în clar în conturile de test.
// Contează doar pentru modul mock: cu backend-ul real, parola o verifică serverul.
function simpleHash(text: string): string {
  let h1 = 0xdeadbeef;
  let h2 = 0x41c6ce57;
  for (let round = 0; round < 1000; round += 1) {
    for (let i = 0; i < text.length; i += 1) {
      const code = text.charCodeAt(i);
      h1 = Math.imul(h1 ^ code, 2654435761);
      h2 = Math.imul(h2 ^ code, 1597334677);
    }
    h1 = Math.imul(h1 ^ (h1 >>> 16), 2246822507) ^ Math.imul(h2 ^ (h2 >>> 13), 3266489909);
    h2 = Math.imul(h2 ^ (h2 >>> 16), 2246822507) ^ Math.imul(h1 ^ (h1 >>> 13), 3266489909);
  }
  return `simple:${(h2 >>> 0).toString(16).padStart(8, "0")}${(h1 >>> 0).toString(16).padStart(8, "0")}`;
}

async function hashPassword(password: string, salt: string): Promise<string> {
  if (!crypto.subtle) return simpleHash(`${salt}:${password}`);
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
  const salt = randomId();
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
