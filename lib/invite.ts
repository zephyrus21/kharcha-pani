import { randomBytes } from "node:crypto";
import { formatPaise } from "./money.ts";
import { isUuid } from "./uuid.ts";

const TOKEN_RE = /^[A-Za-z0-9_-]{43}$/;
const JOIN_PATH_RE = /^\/join\/[A-Za-z0-9_-]{43}$/;
const GROUP_PATH_PREFIX = "/groups/";
const MAX_GROUP_NAME = 60;

export function newInviteToken(): string {
  return randomBytes(32).toString("base64url");
}

export function isInviteToken(value: unknown): value is string {
  return typeof value === "string" && TOKEN_RE.test(value);
}

// Only a join path with a well-formed token, or exactly /groups/<uuid>, may be used as a post-login redirect.
export function safeNext(value: unknown): string {
  if (typeof value !== "string") return "/";
  if (JOIN_PATH_RE.test(value)) return value;
  if (value.startsWith(GROUP_PATH_PREFIX) && isUuid(value.slice(GROUP_PATH_PREFIX.length))) return value;
  return "/";
}

export function inviteMessage(groupName: string, url: string): string {
  return `Join "${groupName}" on Kharcha Pani to split our expenses: ${url}`;
}

export function reminderMessage(input: {
  name: string;
  paise: number;
  groupName: string;
  url: string | null;
}): string {
  const text = `Hi ${input.name}, a reminder that you owe me ${formatPaise(input.paise)} in "${input.groupName}" on Kharcha Pani.`;
  return input.url ? `${text} See the details or settle up here: ${input.url}` : text;
}

// A guest can't open the group, so they get the invite link, or nothing while it is off.
export function reminderUrl(origin: string, groupId: string, guest: boolean, inviteToken: string | null): string | null {
  if (!guest) return `${origin}/groups/${groupId}`;
  return inviteToken && `${origin}/join/${inviteToken}`;
}

export function whatsappUrl(text: string): string {
  return `https://wa.me/?text=${encodeURIComponent(text)}`;
}

// Also for a guest's name, which has the same limit.
export function parseGroupName(
  value: unknown,
  what = "Group name",
): { ok: true; value: string } | { ok: false; error: string } {
  const name = typeof value === "string" ? value.trim() : "";
  if (name.length === 0 || [...name].length > MAX_GROUP_NAME)
    return { ok: false, error: `${what} must be 1 to ${MAX_GROUP_NAME} characters.` };
  return { ok: true, value: name };
}
