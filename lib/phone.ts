// Indian mobiles only: 10 digits starting 6 to 9, optionally prefixed by +91, 91 or 0.
export function parsePhone(value: unknown): string | null {
  if (typeof value !== "string") return null;
  const s = value.replace(/[\s\-()[\]]/g, "");
  let digits = s;
  if (s.startsWith("+91")) digits = s.slice(3);
  else if (s.length === 12 && s.startsWith("91")) digits = s.slice(2);
  else if (s.length === 11 && s.startsWith("0")) digits = s.slice(1);
  return /^[6-9]\d{9}$/.test(digits) ? `+91${digits}` : null;
}
