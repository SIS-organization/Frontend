// Validarea și formatarea datelor de card din fereastra de plată. Totul rulează în browser:
// datele cardului nu se trimit niciodată la serverul aplicației.

export type CardInput = { number: string; expiry: string; cvc: string };
export type CardField = keyof CardInput;
export type CardErrors = Partial<Record<CardField, string>>;

export const digitsOnly = (value: string) => value.replace(/\D/g, "");

/** „4242424242424242” → „4242 4242 4242 4242” (maximum 19 cifre). */
export const formatCardNumber = (value: string) =>
  digitsOnly(value)
    .slice(0, 19)
    .replace(/(\d{4})(?=\d)/g, "$1 ");

/** „1228” → „12/28”. */
export function formatExpiry(value: string): string {
  const digits = digitsOnly(value).slice(0, 4);
  return digits.length > 2 ? `${digits.slice(0, 2)}/${digits.slice(2)}` : digits;
}

export function cardBrand(number: string): "Visa" | "Mastercard" | null {
  const digits = digitsOnly(number);
  if (/^4/.test(digits)) return "Visa";
  if (/^(5[1-5]|2[2-7])/.test(digits)) return "Mastercard";
  return null;
}

// Algoritmul Luhn: prinde majoritatea greșelilor de tastare din numărul cardului.
function passesLuhn(digits: string): boolean {
  let sum = 0;
  for (let i = 0; i < digits.length; i += 1) {
    let digit = Number(digits[digits.length - 1 - i]);
    if (i % 2 === 1) {
      digit *= 2;
      if (digit > 9) digit -= 9;
    }
    sum += digit;
  }
  return sum % 10 === 0;
}

export function validateCard(card: CardInput, now: Date): CardErrors {
  const errors: CardErrors = {};
  const number = digitsOnly(card.number);
  if (number.length < 13 || !passesLuhn(number)) {
    errors.number = "Numărul cardului nu este valid.";
  } else if (!cardBrand(number)) {
    errors.number = "Acceptăm doar carduri Visa și Mastercard.";
  }

  const match = /^(\d{2})\/(\d{2})$/.exec(card.expiry);
  const month = match ? Number(match[1]) : 0;
  if (!match || month < 1 || month > 12) {
    errors.expiry = "Scrie data expirării ca LL/AA.";
  } else {
    // Cardul e valabil până la sfârșitul lunii de pe card.
    const validUntil = new Date(2000 + Number(match[2]), month, 1);
    if (validUntil <= now) errors.expiry = "Cardul a expirat.";
  }

  if (!/^\d{3,4}$/.test(card.cvc)) errors.cvc = "CVC-ul are 3 sau 4 cifre.";
  return errors;
}
