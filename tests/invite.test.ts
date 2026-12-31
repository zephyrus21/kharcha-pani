import { test } from "node:test";
import assert from "node:assert/strict";
import {
  inviteMessage,
  newInviteToken,
  parseGroupName,
  reminderMessage,
  safeNext,
  whatsappUrl,
} from "../lib/invite.ts";

const TOKEN = "a".repeat(43);

test("newInviteToken is 43 base64url characters and differs between calls", () => {
  const a = newInviteToken();
  const b = newInviteToken();
  assert.match(a, /^[A-Za-z0-9_-]{43}$/);
  assert.match(b, /^[A-Za-z0-9_-]{43}$/);
  assert.notEqual(a, b);
});

test("safeNext accepts a join path and falls back to / for anything else", () => {
  assert.equal(safeNext(`/join/${TOKEN}`), `/join/${TOKEN}`);
  assert.equal(safeNext("https://evil.com"), "/");
  assert.equal(safeNext("//evil.com"), "/");
  assert.equal(safeNext("/join/short"), "/");
  assert.equal(safeNext(`/join/${TOKEN}/../x`), "/");
  assert.equal(safeNext([`/join/${TOKEN}`]), "/");
  assert.equal(safeNext(undefined), "/");
});

test("whatsappUrl carries the exact invite message", () => {
  const url = "https://example.com/join/" + TOKEN;
  const message = inviteMessage('Goa & "Trip" #1', url);
  assert.equal(message, `Join "Goa & \"Trip\" #1" on Kharcha Pani to split our expenses: ${url}`);
  const link = new URL(whatsappUrl(message));
  assert.equal(link.origin + link.pathname, "https://wa.me/");
  assert.equal(link.searchParams.get("text"), message);
});

test("parseGroupName trims and enforces 1 to 60 characters", () => {
  assert.deepEqual(parseGroupName("  Goa  "), { ok: true, value: "Goa" });
  assert.deepEqual(parseGroupName("x".repeat(60)), { ok: true, value: "x".repeat(60) });
  assert.equal(parseGroupName("   ").ok, false);
  assert.equal(parseGroupName("").ok, false);
  assert.equal(parseGroupName("x".repeat(61)).ok, false);
  assert.equal(parseGroupName(undefined).ok, false);
});

const GROUP_ID = "0f8fad5b-d9cb-469f-a165-8c45e4a8b1d2";

test("safeNext accepts exactly /groups/<uuid> and falls back to / for anything else", () => {
  assert.equal(safeNext(`/groups/${GROUP_ID}`), `/groups/${GROUP_ID}`);
  assert.equal(safeNext(`/groups/${GROUP_ID}/settings`), "/");
  assert.equal(safeNext("/groups/x"), "/");
  assert.equal(safeNext(`//groups/${GROUP_ID}`), "/");
  assert.equal(safeNext(`/groups/${GROUP_ID}?x=1`), "/");
});

test("reminderMessage has the exact text and survives whatsappUrl encoding", () => {
  const url = `https://example.com/groups/${GROUP_ID}/settle`;
  const message = reminderMessage({ name: "Ravi", paise: 125050, groupName: 'Goa & "Trip" #1', url });
  assert.equal(
    message,
    `Hi Ravi, a reminder that you owe me ₹1,250.50 in "Goa & "Trip" #1" on Kharcha Pani. See the details or settle up here: ${url}`,
  );
  const link = new URL(whatsappUrl(message));
  assert.equal(link.origin + link.pathname, "https://wa.me/");
  assert.equal(link.searchParams.get("text"), message);
});
