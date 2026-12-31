// "name@bank". The part after @ has no dot, which is how an email address is told apart.
const UPI_ID = /^[a-z0-9][a-z0-9._-]{1,99}@[a-z][a-z0-9]{1,63}$/;

export function parseUpiId(value: unknown): string | null {
  if (typeof value !== "string") return null;
  const id = value.trim().toLowerCase();
  return UPI_ID.test(id) ? id : null;
}

// What a UPI QR code holds: a upi://pay link, or now and then just the ID.
export function upiIdFromQr(text: string): string | null {
  const plain = parseUpiId(text);
  if (plain) return plain;
  if (!URL.canParse(text)) return null;
  const url = new URL(text);
  return url.protocol === "upi:" && url.host.toLowerCase() === "pay" ? parseUpiId(url.searchParams.get("pa")) : null;
}

// The link UPI apps open and scan. upiId must come from parseUpiId, so it needs no escaping.
export function upiLink({ upiId, name, paise, note }: { upiId: string; name: string; paise: number | null; note: string }): string {
  const amount = paise === null ? "" : `&am=${Math.trunc(paise / 100)}.${String(paise % 100).padStart(2, "0")}`;
  return `upi://pay?pa=${upiId}&pn=${encodeURIComponent(name)}&cu=INR&tn=${encodeURIComponent(note)}${amount}`;
}
