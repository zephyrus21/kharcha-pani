import { sql } from "drizzle-orm";
import { db } from "../db/index.ts";
import { voiceUse } from "../db/schema.ts";
import { findCategory, sameName, type Category } from "./categories.ts";
import { dayLabel, daysBefore, isDate, todayIST } from "./dates.ts";
import { parseExpenseInput, parseGroupExpenseInput } from "./expense-input.ts";
import { createGroupExpense, createPersonalExpense } from "./expenses.ts";
import { listGroupOptions } from "./groups.ts";
import { formatPaise, parseRupees } from "./money.ts";
import { getCategories } from "./user-categories.ts";

const DAILY_CLIPS = 50;
export const MAX_DRAFTS = 10;
export const ME = "me";

// One expense as the AI heard it. It may be wrong, and it also comes back from the phone with an answer filled in,
// so nothing in it is trusted: placeDraft checks all of it.
export type Draft = {
  amount: string;
  note: string;
  category: string;
  date: string;
  group: string;
  // Filled in only when the person picks a group.
  groupId: string;
  paidBy: string;
  split: string;
  // Empty means everyone in the group.
  shares: { person: string; value: string }[];
};

type Shown = { emoji: string; note: string; paise: number | null; detail: string };
export type Outcome =
  | ({ kind: "saved"; id: string } & Shown)
  // Without choices, the amount is missing.
  | ({ kind: "ask"; draft: Draft; question: string; choices: { id: string; name: string }[] } & Shown)
  | { kind: "failed"; note: string; message: string };

export type VoiceContext = {
  today: string;
  categories: Category[];
  groups: { id: string; name: string; members: { id: string; label: string }[] }[];
};

export async function voiceContext(userId: string): Promise<VoiceContext> {
  const [categories, groups] = await Promise.all([getCategories(userId), listGroupOptions(userId)]);
  return {
    today: todayIST(),
    categories: categories.filter((c) => c.state === "active"),
    groups: groups.filter((g) => !g.hidden),
  };
}

export function readDraft(value: unknown): Draft {
  const from = (typeof value === "object" && value !== null ? value : {}) as Record<string, unknown>;
  const text = (v: unknown) => (typeof v === "string" ? v.trim().slice(0, 200) : "");
  const shares = Array.isArray(from.shares) ? from.shares.slice(0, 100) : [];
  return {
    amount: text(from.amount),
    note: text(from.note),
    category: text(from.category),
    date: text(from.date),
    group: text(from.group),
    groupId: text(from.groupId),
    paidBy: text(from.paidBy) || ME,
    split: text(from.split) || "equal",
    shares: shares.map((s) => ({ person: text(s?.person), value: text(s?.value) })).filter((s) => s.person !== ""),
  };
}

// Saves the expense, or says what is missing. It goes through the same checks as the add form.
export async function placeDraft(userId: string, draft: Draft, { today, categories, groups }: VoiceContext): Promise<Outcome> {
  const category = findCategory(categories, draft.category);
  const note = draft.note || category.label;
  // A missing or future date is today.
  const date = isDate(draft.date) && draft.date <= today ? draft.date : today;
  const day = date === today ? "today" : date === daysBefore(today, 1) ? "yesterday" : dayLabel(date);
  const paise = parseRupees(draft.amount);
  const failed = (message: string): Outcome => ({ kind: "failed", note, message });
  const ask = (question: string, choices: { id: string; name: string }[] = []): Outcome => ({
    kind: "ask",
    draft: { ...draft, date },
    question,
    choices,
    emoji: category.emoji,
    note,
    paise,
    detail: `${category.label}, ${day}`,
  });

  const people = [draft.paidBy, ...draft.shares.map((s) => s.person)].filter((name) => name !== ME);
  const named = (group: VoiceContext["groups"][number], name: string) =>
    name === ME ? [userId] : group.members.filter((m) => m.id !== userId && sameName(m.label.trim(), name)).map((m) => m.id);

  let group: VoiceContext["groups"][number] | undefined;
  if (draft.groupId || draft.group || people.length > 0) {
    const found = draft.groupId
      ? groups.filter((g) => g.id === draft.groupId)
      : draft.group
        ? groups.filter((g) => sameName(g.name.trim(), draft.group))
        : groups.filter((g) => people.every((name) => named(g, name).length > 0));
    if (found.length === 0)
      return failed(
        draft.groupId
          ? "That group isn't in your list any more."
          : draft.group
            ? `You have no group called ${draft.group}.`
            : `You have no group with ${[...new Set(people)].join(" and ")}.`,
      );
    if (found.length > 1) return ask("Which group is it for?", found.map(({ id, name }) => ({ id, name })));
    group = found[0];
  }
  if (paise === null) return ask("How much was it?");

  const form = new FormData();
  form.set("amount", draft.amount);
  form.set("description", note);
  form.set("category", category.id);
  form.set("spentOn", date);
  const allowed = categories.map((c) => c.id);

  if (!group) {
    const input = parseExpenseInput(form, allowed);
    if (!input.ok) return failed(input.error);
    const id = await createPersonalExpense(userId, input.value);
    return { kind: "saved", id, emoji: category.emoji, note, paise, detail: `${category.label}, ${day}` };
  }

  for (const name of people) {
    const count = named(group, name).length;
    if (count === 0) return failed(`${name} isn't in ${group.name}.`);
    if (count > 1) return failed(`More than one person in ${group.name} is called ${name}. Add this one with +.`);
  }
  const [paidBy] = named(group, draft.paidBy);
  form.set("paidBy", paidBy);
  // With nobody named there is nothing to weigh, so it is shared equally.
  form.set("splitType", draft.shares.length === 0 ? "equal" : draft.split);
  const sharing = draft.shares.length === 0 ? group.members.map((m) => ({ id: m.id, value: "" })) : draft.shares.map((s) => ({ id: named(group, s.person)[0], value: s.value }));
  for (const { id, value } of sharing) {
    form.append("member", id);
    form.set(`value:${id}`, value);
  }
  const input = parseGroupExpenseInput(form, allowed);
  if (!input.ok) return failed(input.error);
  const id = await createGroupExpense(userId, group.id, input.value);
  if (id === null) return failed(`Couldn't add it to ${group.name}.`);
  const mine = input.value.splits.find((s) => s.userId === userId)?.sharePaise ?? 0;
  const payer = paidBy === userId ? "you" : draft.paidBy;
  return { kind: "saved", id, emoji: category.emoji, note, paise, detail: `${group.name}, ${payer} paid, your share ${formatPaise(mine)}, ${day}` };
}

// Counts one clip. False when today's are used up.
export async function takeClip(userId: string, today: string): Promise<boolean> {
  const rows = await db
    .insert(voiceUse)
    .values({ userId, day: today, clips: 1 })
    .onConflictDoUpdate({
      target: voiceUse.userId,
      set: { day: today, clips: sql`case when ${voiceUse.day} = ${today} then ${voiceUse.clips} + 1 else 1 end` },
      setWhere: sql`${voiceUse.day} <> ${today} or ${voiceUse.clips} < ${DAILY_CLIPS}`,
    })
    .returning({ clips: voiceUse.clips });
  return rows.length > 0;
}
