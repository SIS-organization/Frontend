// Identificator aleator în formatul UUID v4.
//
// `crypto.randomUUID()` există doar în „contexte sigure” (HTTPS sau localhost). Pe o adresă
// din rețea fără HTTPS (ex. http://192.168.1.10:5173 deschis de pe telefon, sau aplicația
// servită prin Docker pe http) lipsește, iar apelul ar arunca o eroare. `getRandomValues`
// există peste tot, așa că îl folosim când `randomUUID` lipsește.
export function randomId(): string {
  if (typeof crypto.randomUUID === "function") return crypto.randomUUID();

  const bytes = crypto.getRandomValues(new Uint8Array(16));
  bytes[6] = (bytes[6] & 0x0f) | 0x40; // versiunea 4
  bytes[8] = (bytes[8] & 0x3f) | 0x80; // varianta RFC 4122
  const hex = Array.from(bytes, (byte) => byte.toString(16).padStart(2, "0")).join("");
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
}
