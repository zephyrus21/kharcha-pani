const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

// Action arguments are untrusted: anything that is not a UUID is treated as not found.
export function isUuid(id: unknown): id is string {
  return typeof id === "string" && UUID_RE.test(id);
}
