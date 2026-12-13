import { digitsOnly } from "../utils/card";

// Procesatorul de plăți simulat, pereche cu `payment_processor.py` din backend.
//
// Cu un procesator real, SDK-ul lui (ex. Stripe Elements) primește datele cardului direct în
// browser și întoarce un token de unică folosință. Aplicația trimite serverului DOAR tokenul;
// numărul cardului, data expirării și CVC-ul nu ajung la backend.
//
// Aici, cardurile de test se transformă în tokenurile acceptate de backend. Orice alt card
// primește un token pe care backend-ul îl refuză („Metoda de plată nu este validă”).
const TEST_CARDS: Record<string, string> = {
  "4242424242424242": "tok_visa",
  "5555555555554444": "tok_mastercard",
  "4000000000000002": "tok_declined",
  "4000000000009995": "tok_insufficient_funds",
  "4000000000000069": "tok_expired_card",
};

export const TEST_CARD_NUMBER = "4242 4242 4242 4242";

export function tokenizeCard(number: string): string {
  return TEST_CARDS[digitsOnly(number)] ?? "tok_unknown_card";
}
