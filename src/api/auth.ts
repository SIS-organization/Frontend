import { apiRequest } from "./client";

export type AuthRole = "student" | "professor" | "admin" | "guest";

export type AuthSession = {
  userId: string;
  name: string;
  role: AuthRole;
};

export type LoginResponse = {
  token: string;
  /** Token-ul de reînnoire a sesiunii (backend-ul real; mock-ul nu îl are). */
  refreshToken?: string;
  user: AuthSession;
};

// Rolurile din contract (Swagger: `Role`) și cele folosite de mock-ul local.
const ROLE_MAP: Record<string, AuthRole> = {
  student: "student",
  professor: "professor",
  administrator: "admin",
  admin: "admin",
  external: "guest",
  guest: "guest",
};

/**
 * Transformă răspunsul serverului într-o sesiune validă.
 *
 * Acceptă atât forma din contract (`User`: `id`, `name`, `role: "administrator"`),
 * cât și forma mock-ului (`userId`, `role: "admin"`). Orice rol necunoscut sau
 * răspuns incomplet este respins: în caz de dubiu, utilizatorul NU primește drepturi.
 */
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

function toLoginResponse(raw: LoginResponse): LoginResponse {
  if (!raw || typeof raw.token !== "string" || raw.token === "") {
    throw new Error("Răspuns invalid la autentificare.");
  }
  const refreshToken = typeof raw.refreshToken === "string" && raw.refreshToken !== "" ? raw.refreshToken : undefined;
  return { token: raw.token, refreshToken, user: toAuthSession(raw.user) };
}

export async function getCurrentUser(options: { signal?: AbortSignal } = {}): Promise<AuthSession> {
  return toAuthSession(await apiRequest<unknown>("/users/me", "GET", undefined, {}, options));
}

export type UsvCredentials = { email: string; password: string };
export type UsvRegistration = UsvCredentials & { firstName: string; lastName: string };

// Contul USV cu e-mail și parolă. Căile sunt provizorii: backend-ul are deocamdată doar SSO.
export async function loginWithUsv(credentials: UsvCredentials): Promise<LoginResponse> {
  return toLoginResponse(await apiRequest<LoginResponse>("/auth/login", "POST", credentials));
}

export async function registerWithUsv(registration: UsvRegistration): Promise<LoginResponse> {
  return toLoginResponse(await apiRequest<LoginResponse>("/auth/register", "POST", registration));
}

// „Continuă ca public extern”. Calea e provizorie până la contractul final cu backend-ul.
export async function loginAsGuest(): Promise<LoginResponse> {
  return toLoginResponse(await apiRequest<LoginResponse>("/auth/guest", "POST"));
}
