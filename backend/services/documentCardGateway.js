import crypto from "node:crypto";

/*
| The card gateway for document fees (feature 4, step 3).
|
| This is a SANDBOX gateway: it checks the card the way a real one does at the door (number, expiry, security
| code) and answers approved or declined, so the whole payment flow can be built and shown without taking real
| money. It never stores or returns the card: the caller keeps only the last four digits, the brand and the
| payment reference. To use a real provider, replace chargeCard() with a call to it; nothing else has to change.
|
| Test cards:  4242 4242 4242 4242 approved  |  4000 0000 0000 0002 declined  |  4000 0000 0000 9995 no funds
*/

const DECLINES = {
  "4000000000000002": "The card was declined by the bank.",
  "4000000000009995": "The card has insufficient funds.",
};

const brandOf = (n) => (/^4/.test(n) ? "Visa" : /^(5[1-5]|2[2-7])/.test(n) ? "Mastercard" : /^3[47]/.test(n) ? "Amex" : "Card");

function luhn(number) {
  let sum = 0;
  let double = false;
  for (let i = number.length - 1; i >= 0; i--) {
    let digit = Number(number[i]);
    if (double) {
      digit *= 2;
      if (digit > 9) digit -= 9;
    }
    sum += digit;
    double = !double;
  }
  return sum % 10 === 0;
}

// What is wrong with the card details, or null. The messages are safe to show: they never repeat the number.
export function cardProblem(card = {}, now = new Date()) {
  const number = String(card.number ?? "").replace(/[\s-]/g, "");
  if (!/^\d{13,19}$/.test(number) || !luhn(number)) return "The card number is not valid.";
  const month = Number(card.expMonth);
  const year = Number(card.expYear) < 100 ? 2000 + Number(card.expYear) : Number(card.expYear);
  if (!Number.isInteger(month) || month < 1 || month > 12 || !Number.isInteger(year)) return "The expiry date is not valid.";
  if (year < now.getFullYear() || (year === now.getFullYear() && month < now.getMonth() + 1)) return "The card has expired.";
  if (!/^\d{3,4}$/.test(String(card.cvc ?? ""))) return "The security code is not valid.";
  if (String(card.holder ?? "").trim().length < 2) return "Enter the name on the card.";
  return null;
}

export async function chargeCard({ card, amount }) {
  const number = String(card.number).replace(/[\s-]/g, "");
  const brand = brandOf(number);
  const last4 = number.slice(-4);
  if (DECLINES[number]) return { approved: false, reason: DECLINES[number], brand, last4 };
  return { approved: true, brand, last4, reference: `CARD-${crypto.randomBytes(5).toString("hex").toUpperCase()}`, amount };
}

// Gives a charge back (used when a request could not be created after the card was charged)
export async function voidCharge() {
  return { voided: true };
}
