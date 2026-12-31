import { createHash, timingSafeEqual } from "node:crypto";

// Compares digests so both sides have equal length and the check does not stop at the first differing byte.
export function isCronRequest(header: string | null, secret: string | undefined): boolean {
  if (secret === undefined || secret.trim() === "") return false;
  const digest = (text: string) => createHash("sha256").update(text).digest();
  return timingSafeEqual(digest(header ?? ""), digest(`Bearer ${secret}`));
}
