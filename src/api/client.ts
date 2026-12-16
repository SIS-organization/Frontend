export type ApiResult<T> = {
  success: boolean;
  data: T;
  message?: string;
};

export class ApiError extends Error {
  readonly status: number;
  readonly code?: string;

  constructor(
    message: string,
    status: number,
    code?: string,
  ) {
    super(message);
    this.name = "ApiError";
    this.status = status;
    this.code = code;
  }
}

export const API_BASE_URL = import.meta.env.VITE_API_BASE_URL ?? "http://localhost:8000";

export const AUTH_TOKEN_KEY = "authToken";

function apiUrl(path: string): string {
  const baseUrl = API_BASE_URL.replace(/\/+$/, "");
  const unversionedPath = path.startsWith("/v1/") ? path.slice(3) : path;
  const versionedPath = baseUrl.endsWith("/v1") ? unversionedPath : `/v1${unversionedPath}`;
  return `${baseUrl}${versionedPath}`;
}

/**
 * Ora ultimei activități în zona de administrare (milisecunde, doar un număr).
 * Cu ea, deconectarea după inactivitate funcționează și dacă browserul a fost închis.
 */
export const ADMIN_ACTIVITY_KEY = "adminLastActivity";

/** Token-ul de reînnoire (backend: `refreshToken`), folosit de `POST /auth/refresh`. */
export const REFRESH_TOKEN_KEY = "refreshToken";

/**
 * Evenimentul trimis când sesiunea a expirat definitiv (reînnoirea nu a reușit).
 * `AuthProvider` îl ascultă și trimite utilizatorul la autentificare.
 */
export const AUTH_EXPIRED_EVENT = "auth:expired";

export function getAuthToken(): string | null {
  try {
    return localStorage.getItem(AUTH_TOKEN_KEY);
  } catch {
    return null;
  }
}

function getRefreshToken(): string | null {
  try {
    return localStorage.getItem(REFRESH_TOKEN_KEY);
  } catch {
    return null;
  }
}

/**
 * Salvează token-urile sesiunii (sau le șterge, cu `null`). Fără `refreshToken`
 * (ex. modul mock), cel vechi se șterge, ca să nu rămână al altei sesiuni.
 */
export function saveAuthTokens(accessToken: string | null, refreshToken: string | null = null) {
  try {
    if (accessToken) localStorage.setItem(AUTH_TOKEN_KEY, accessToken);
    else localStorage.removeItem(AUTH_TOKEN_KEY);
    if (accessToken && refreshToken) localStorage.setItem(REFRESH_TOKEN_KEY, refreshToken);
    else localStorage.removeItem(REFRESH_TOKEN_KEY);
  } catch {
    // localStorage indisponibil (ex. mod privat): sesiunea rămâne doar în memorie.
  }
}

/** Modul mock: fără `VITE_API_BASE_URL` sau cu `VITE_USE_MOCK_API=true`. */
export function isMockApi(): boolean {
  return !import.meta.env.VITE_API_BASE_URL || import.meta.env.VITE_USE_MOCK_API === "true";
}

const delay = (ms = 250) => new Promise((resolve) => setTimeout(resolve, ms));

// Acceptă atât răspunsuri învelite în { success, data }, cât și răspunsuri simple.
function unwrap<T>(payload: unknown): T {
  if (payload && typeof payload === "object" && "success" in payload && "data" in payload) {
    const result = payload as ApiResult<T>;
    if (!result.success) throw new Error(result.message ?? "Cererea a eșuat");
    return result.data;
  }
  return payload as T;
}

export type RequestOptions = {
  /** Anulează cererea (de ex. când utilizatorul schimbă ziua înainte de răspuns). */
  signal?: AbortSignal;
};

/**
 * Backend-ul trimite id-urile ca numere (`"id": 3`), iar paginile utilizatorului le
 * compară cu id-ul din adresă, care este text (`/facilitati/3`). Aici toate câmpurile
 * `id` și `…Id` cu valoare numerică devin text, la orice nivel al răspunsului.
 * Zona de administrare își face singură conversia (`admin/api.ts`), deci rămâne
 * neatinsă.
 */
export function stringifyIds<T>(value: T): T {
  if (Array.isArray(value)) return value.map(stringifyIds) as T;
  if (value && typeof value === "object") {
    const result: Record<string, unknown> = {};
    for (const [key, item] of Object.entries(value)) {
      result[key] =
        typeof item === "number" && (key === "id" || key.endsWith("Id")) ? String(item) : stringifyIds(item);
    }
    return result as T;
  }
  return value;
}

/** Zona de administrare (și clopoțelul ei) își citește singură răspunsurile. */
const parsedByAdmin = (path: string) => path.startsWith("/admin") || path.startsWith("/notifications");

/** Căile de autentificare nu încearcă reînnoirea (ar intra în buclă sau nu au sens). */
const isAuthPath = (path: string) => path.startsWith("/auth/");

// Reînnoirea în curs, comună tuturor cererilor din pagină: zece cereri care primesc
// 401 în același timp declanșează o singură reînnoire.
let refreshInFlight: Promise<boolean> | null = null;

/**
 * Cere token-uri noi cu `refreshToken` (`POST /auth/refresh`). Întoarce `true` dacă
 * sesiunea continuă. Altfel șterge token-urile și anunță `AUTH_EXPIRED_EVENT`.
 *
 * Backend-ul încheie sesiunea dacă același token de reînnoire este folosit de două
 * ori, deci reînnoirea trebuie să fie una singură și între filele deschise: o facem
 * sub un lacăt comun al browserului (Web Locks), iar după ce îl primim verificăm
 * dacă altă filă nu a reînnoit deja sesiunea între timp.
 */
async function refreshSession(usedToken: string | null): Promise<boolean> {
  refreshInFlight ??= (async () => {
    const run = async () => {
      // Altă filă a reînnoit deja: token-ul de acces salvat s-a schimbat.
      const current = getAuthToken();
      if (current && current !== usedToken) return true;
      const refreshToken = getRefreshToken();
      if (!refreshToken) return false;
      try {
        const response = await fetch(apiUrl("/auth/refresh"), {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ refreshToken }),
        });
        if (!response.ok) return false;
        const tokens = (await response.json()) as { accessToken?: unknown; refreshToken?: unknown };
        if (typeof tokens.accessToken !== "string" || typeof tokens.refreshToken !== "string") return false;
        saveAuthTokens(tokens.accessToken, tokens.refreshToken);
        return true;
      } catch {
        return false;
      }
    };
    const ok = navigator.locks ? await navigator.locks.request("usv-sport-refresh", run) : await run();
    if (!ok) {
      saveAuthTokens(null);
      window.dispatchEvent(new Event(AUTH_EXPIRED_EVENT));
    }
    return ok;
  })().finally(() => {
    refreshInFlight = null;
  });
  return refreshInFlight;
}

/**
 * `fetch` către backend cu token-ul curent. La 401 reînnoiește sesiunea o singură
 * dată și repetă cererea cu token-ul nou; dacă nu se poate, întoarce tot răspunsul
 * 401 (iar `AUTH_EXPIRED_EVENT` trimite utilizatorul la autentificare).
 */
async function authorizedFetch(path: string, init: RequestInit, headers: Record<string, string>): Promise<Response> {
  const send = (token: string | null) =>
    fetch(apiUrl(path), {
      ...init,
      headers: { ...(token ? { Authorization: `Bearer ${token}` } : {}), ...headers },
    });
  const token = getAuthToken();
  const response = await send(token);
  if (response.status !== 401 || !token || isAuthPath(path)) return response;
  if (!(await refreshSession(token))) return response;
  return send(getAuthToken());
}

/**
 * Încheie sesiunea în backend (`POST /auth/logout`), ca token-urile să nu mai poată
 * fi folosite nici dacă au fost copiate. Nu reînnoiește sesiunea și ignoră erorile:
 * deconectarea locală are loc oricum.
 */
export async function endServerSession(): Promise<void> {
  const token = getAuthToken();
  if (isMockApi() || !token) return;
  try {
    await fetch(apiUrl("/auth/logout"), { method: "POST", headers: { Authorization: `Bearer ${token}` } });
  } catch {
    // Rețea indisponibilă: token-urile se șterg oricum din browser.
  }
}

/** Metodele HTTP folosite de aplicație (PUT în administrare și la preferințele de notificare). */
export type HttpMethod = "GET" | "POST" | "PATCH" | "PUT" | "DELETE";

export async function apiRequest<T>(
  path: string,
  method: HttpMethod = "GET",
  body?: unknown,
  headers: Record<string, string> = {},
  options: RequestOptions = {},
): Promise<T> {
  const useMock = isMockApi();
  const token = getAuthToken();

  if (useMock) {
    await delay();
    const authMock = await import("../mock/authMock");
    // Mock-ul utilizatorilor folosește PUT doar la preferințele de notificare.
    const legacyMethod = method as Exclude<HttpMethod, "PUT">;
    const authResult = await authMock.authMockHandler(path, legacyMethod, token, body);
    if (authResult !== undefined) {
      return unwrap<T>(authResult);
    }
    // Notificările administratorului (clopoțelul) folosesc rutele comune /notifications;
    // în mock le servește tot mock-ul de administrare.
    const adminNotifications = path.startsWith("/notifications") && authMock.mockRoleForToken(token) === "administrator";
    if (path.startsWith("/admin") || adminNotifications) {
      // Mock-ul de administrare verifică și el rolul (401 / 403), ca backend-ul real.
      const adminMock = await import("../mock/adminMock");
      return unwrap<T>(adminMock.adminMockHandler(path, method, token, body));
    }
    const mockModule = await import("../mock/apiMock");
    return stringifyIds(unwrap<T>(mockModule.mockApiHandler(path, legacyMethod, body)));
  }

  const response = await authorizedFetch(
    path,
    { method, ...(body ? { body: JSON.stringify(body) } : {}), signal: options.signal },
    { "Content-Type": "application/json", ...headers },
  );

  if (!response.ok) throw await errorFromResponse(response);

  // 204 No Content (ex. DELETE): nu există corp de citit.
  if (response.status === 204) return undefined as T;

  const data = unwrap<T>(await response.json());
  return parsedByAdmin(path) ? data : stringifyIds(data);
}

/** Transformă un răspuns de eroare (RFC 7807 sau text) într-un ApiError cu mesaj clar. */
async function errorFromResponse(response: Response): Promise<ApiError> {
  const responseBody = await response.text();
  let problem: unknown;
  if (responseBody) {
    try {
      problem = JSON.parse(responseBody);
    } catch {
      problem = responseBody;
    }
  }

  if (typeof problem === "string" && problem.trim()) {
    return new ApiError(problem, response.status);
  }

  if (problem && typeof problem === "object") {
    const details = problem as { detail?: unknown; title?: unknown; code?: unknown };
    const message =
      (typeof details.detail === "string" && details.detail) ||
      (typeof details.title === "string" && details.title) ||
      `Cererea a eșuat (${response.status}).`;
    return new ApiError(message, response.status, typeof details.code === "string" ? details.code : undefined);
  }

  return new ApiError(`Cererea a eșuat (${response.status}).`, response.status);
}

/** Un fișier descărcat de la server (ex. exportul CSV al rezervărilor). */
export type DownloadedFile = {
  blob: Blob;
  /** Numele propus de server (Content-Disposition), dacă există. */
  filename: string | null;
};

/**
 * GET pentru un fișier (export). Folosește aceeași autentificare și aceleași mesaje
 * de eroare ca `apiRequest`, dar întoarce conținutul ca Blob, nu ca JSON.
 * În modul mock, fișierul e generat de mock-ul de administrare.
 */
export async function apiDownload(path: string, options: RequestOptions = {}): Promise<DownloadedFile> {
  const useMock = isMockApi();
  const token = getAuthToken();

  if (useMock) {
    await delay();
    // Chitanța și fotografia sesizării unui utilizator vin din mock-ul utilizatorilor;
    // restul fișierelor (și fotografiile văzute de administrator), din administrare.
    const authMock = await import("../mock/authMock");
    const userFile =
      path.startsWith("/payments/") ||
      (path.startsWith("/facility-reports/") && authMock.mockRoleForToken(token) !== "administrator");
    const file: unknown = userFile
      ? (await import("../mock/apiMock")).mockApiHandler(path, "GET")
      : (await import("../mock/adminMock")).adminMockHandler(path, "GET", token, undefined);
    // Conținutul e text (exporturile CSV) sau octeți (ex. fotografia unei sesizări).
    if (
      !file ||
      typeof file !== "object" ||
      !("content" in file) ||
      (typeof file.content !== "string" && !(file.content instanceof Uint8Array))
    ) {
      throw new ApiError("Răspuns invalid pentru export.", 500);
    }
    const typed = file as { content: string | Uint8Array<ArrayBuffer>; filename?: string; type?: string };
    return { blob: new Blob([typed.content], { type: typed.type ?? "text/csv" }), filename: typed.filename ?? null };
  }

  const response = await authorizedFetch(path, { method: "GET", signal: options.signal }, {});
  if (!response.ok) throw await errorFromResponse(response);

  // Content-Disposition: attachment; filename="rezervari.csv"
  const disposition = response.headers.get("Content-Disposition") ?? "";
  const match = /filename\*?=(?:UTF-8'')?"?([^";]+)"?/i.exec(disposition);
  return { blob: await response.blob(), filename: match ? decodeURIComponent(match[1]) : null };
}


/**
 * Trimite un fișier ca atare în corpul cererii (ex. orarul CSV, `Content-Type: text/csv`)
 * și întoarce răspunsul JSON. Fișierul nu e transformat: serverul îl decodează singur
 * (UTF-8 sau Windows-1250, ca exportul din Excel).
 * În modul mock, conținutul ajunge la mock-ul de administrare ca text (decodat la fel).
 */
export async function apiUpload<T>(
  path: string,
  file: Blob,
  contentType: string,
  options: RequestOptions = {},
): Promise<T> {
  const useMock = isMockApi();
  const token = getAuthToken();

  if (useMock) {
    await delay();
    const bytes = new Uint8Array(await file.arrayBuffer());
    let content: string;
    try {
      content = new TextDecoder("utf-8", { fatal: true }).decode(bytes);
    } catch {
      content = new TextDecoder("windows-1250").decode(bytes);
    }
    const adminMock = await import("../mock/adminMock");
    return unwrap<T>(adminMock.adminMockHandler(path, "POST", token, content));
  }

  const response = await authorizedFetch(
    path,
    { method: "POST", body: file, signal: options.signal },
    { "Content-Type": contentType },
  );
  if (!response.ok) throw await errorFromResponse(response);
  return unwrap<T>(await response.json());
}

/**
 * Trimite un fișier binar ca atare (ex. fotografia unei sesizări, `PUT` cu `Content-Type:
 * image/jpeg`) și întoarce răspunsul JSON. În modul mock, mock-ul utilizatorilor primește
 * octeții și tipul fișierului.
 */
export async function apiPutFile<T>(path: string, file: Blob, contentType: string, options: RequestOptions = {}): Promise<T> {
  if (isMockApi()) {
    await delay();
    const bytes = new Uint8Array(await file.arrayBuffer());
    const mockModule = await import("../mock/apiMock");
    return stringifyIds(unwrap<T>(mockModule.mockApiHandler(path, "PUT", { bytes, contentType })));
  }
  const response = await authorizedFetch(
    path,
    { method: "PUT", body: file, signal: options.signal },
    { "Content-Type": contentType },
  );
  if (!response.ok) throw await errorFromResponse(response);
  return stringifyIds(unwrap<T>(await response.json()));
}
