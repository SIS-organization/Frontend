import { apiRequest } from "./client";

// Profilul utilizatorului curent: GET /users/me și PATCH /users/me (prenume, nume).
// E-mailul și rolul nu se pot schimba de aici. Numele are 1–50 de caractere.

export const NAME_MAX = 50;

export type Profile = {
  name: string;
  firstName: string;
  lastName: string;
  email: string | null;
  role: string;
  createdAt: string | null;
};

const isObject = (value: unknown): value is Record<string, unknown> => typeof value === "object" && value !== null;
const text = (value: unknown, max = 200) => (typeof value === "string" ? value.trim().slice(0, max) : "");

/** Răspunsul serverului, cu prenumele / numele deduse din `name` dacă lipsesc. */
function parseProfile(raw: unknown): Profile {
  const data = isObject(raw) ? raw : {};
  const name = text(data.name);
  const [first = "", ...rest] = name.split(/\s+/);
  return {
    name,
    firstName: text(data.firstName, NAME_MAX) || first,
    lastName: text(data.lastName, NAME_MAX) || rest.join(" "),
    email: text(data.email, 320) || null,
    role: text(data.role, 30),
    createdAt: typeof data.createdAt === "string" && !Number.isNaN(Date.parse(data.createdAt)) ? data.createdAt : null,
  };
}

export async function getProfile(signal?: AbortSignal): Promise<Profile> {
  return parseProfile(await apiRequest<unknown>("/users/me", "GET", undefined, {}, { signal }));
}

/** Salvează prenumele și numele (curățate de spații la capete). */
export async function updateProfile(firstName: string, lastName: string): Promise<Profile> {
  return parseProfile(
    await apiRequest<unknown>("/users/me", "PATCH", { firstName: firstName.trim(), lastName: lastName.trim() }),
  );
}
