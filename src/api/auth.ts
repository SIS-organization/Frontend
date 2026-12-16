import { apiRequest } from "./client";

export type AuthRole = "student" | "professor" | "admin" | "guest";

export type AuthSession = {
  userId: string;
  name: string;
  role: AuthRole;
};

export type LoginResponse = {
  token: string;
  refreshToken?: string;
  user: AuthSession;
};

export type ExternalRegisterInput = {
  name: string;
  email: string;
  password: string;
  acceptTerms: true;
};

export type ExternalRegisterResponse = {
  userId: number | string;
  emailVerificationRequired: boolean;
  verificationToken?: string;
};

const ROLE_MAP: Record<string, AuthRole> = {
  student: "student",
  professor: "professor",
  administrator: "admin",
  admin: "admin",
  external: "guest",
  guest: "guest",
};

export function toAuthSession(raw: unknown): AuthSession {
  if (!raw || typeof raw !== "object") {
    throw new Error("Răspuns invalid pentru utilizatorul curent.");
  }
  const data = raw as Record<string, unknown>;
  const id = data.userId ?? data.id;
  const role = typeof data.role === "string" ? ROLE_MAP[data.role] : undefined;

  if ((typeof id !== "string" && typeof id !== "number") || String(id) === "") {
    throw new Error("Răspuns invalid: lipsește identificatorul utilizatorului.");
  }
  if (typeof data.name !== "string" || data.name.trim() === "") {
    throw new Error("Răspuns invalid: lipsește numele utilizatorului.");
  }
  if (!role) {
    throw new Error("Rol necunoscut.");
  }
  return { userId: String(id), name: data.name.trim(), role };
}

/** Pagina de pornire după autentificare: administratorul ajunge în zona lui. */
export function homePath(session: AuthSession): string {
  return session.role === "admin" ? "/admin" : "/";
}

function toLoginResponse(raw: unknown): LoginResponse {
  if (!raw || typeof raw !== "object") {
    throw new Error("Răspuns invalid la autentificare.");
  }
  const data = raw as Record<string, unknown>;
  const token = data.token ?? data.accessToken;
  if (typeof token !== "string" || token === "") {
    throw new Error("Răspuns invalid la autentificare.");
  }
  const refreshToken =
    typeof data.refreshToken === "string" && data.refreshToken !== "" ? data.refreshToken : undefined;
  return { token, refreshToken, user: toAuthSession(data.user) };
}

export async function getCurrentUser(options: { signal?: AbortSignal } = {}): Promise<AuthSession> {
  return toAuthSession(await apiRequest<unknown>("/users/me", "GET", undefined, {}, options));
}

export type UsvCredentials = { email: string; password: string };
export type UsvRegistration = UsvCredentials & { firstName: string; lastName: string };

export async function loginWithUsv(credentials: UsvCredentials): Promise<LoginResponse> {
  return toLoginResponse(await apiRequest<unknown>("/auth/login", "POST", credentials));
}

export async function registerWithUsv(registration: UsvRegistration): Promise<LoginResponse> {
  return toLoginResponse(await apiRequest<unknown>("/auth/register", "POST", registration));
}

export async function loginAsExternal(email: string, password: string): Promise<LoginResponse> {
  return toLoginResponse(
    await apiRequest<unknown>("/auth/external/login", "POST", { email, password }),
  );
}

export async function registerExternal(
  payload: ExternalRegisterInput,
): Promise<ExternalRegisterResponse> {
  return apiRequest<ExternalRegisterResponse>("/auth/external/register", "POST", payload);
}

export async function verifyExternalEmail(token: string): Promise<void> {
  return apiRequest<void>("/auth/external/verify-email", "POST", { token });
}
