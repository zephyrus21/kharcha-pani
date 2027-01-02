import { sql } from "drizzle-orm";
import { db } from "../db/index.ts";
import { voiceUse } from "../db/schema.ts";
import { findCategory, sameName, type Category } from "./categories.ts";
import { dayLabel, daysBefore, isDate, todayIST } from "./dates.ts";
import { parseExpenseInput, parseGroupExpenseInput, type ExpenseInput } from "./expense-input.ts";
import {
  createGroupExpense,
  createPersonalExpense,
  deleteGroupExpense,
  deletePersonalExpense,
  getGroupExpense,
  getPersonalExpense,
  updateGroupExpense,
  updatePersonalExpense,
} from "./expenses.ts";
import { listGroupOptions } from "./groups.ts";
import { getMyDebts } from "./home.ts";
import { searchSpending } from "./insights.ts";
import { formatPaise, paiseToRupeeString, parseRupees } from "./money.ts";
import { parseSettlementInput } from "./settlement-input.ts";
import { createSettlement, deleteSettlement } from "./settlements.ts";
import { computeSplits, type SplitType } from "./split.ts";
import { getCategories } from "./user-categories.ts";
import { answerDebts, answerSpending } from "./voice-answers.ts";

const DAILY_CLIPS = 50;
export const MAX_DRAFTS = 10;
export const ME = "me";
const MAX_CHOICES = 4;

// One thing the person said, as the AI understood it. It may be wrong, and it also comes back from the phone with an
// answer filled in, so nothing in it is trusted: everything is checked below before it is used.
export type ExpenseDraft = {
  kind: "expense";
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
export type PaymentDraft = { kind: "payment"; from: string; to: string; amount: string; date: string; group: string; groupId: string };
export type ChangeDraft = {
  kind: "change";
  // Which one: words from its note, its day and its group, or its ID once the person picked it.
  words: string;
  day: string;
  group: string;
  id: string;
  // What it should become. Empty stays as it is.
  amount: string;
  note: string;
  category: string;
  date: string;
};
export type SpendingQuestion = { kind: "spending"; from: string; to: string; category: string; group: string; words: string };
export type DebtQuestion = { kind: "debts"; person: string; group: string };
export type Draft = ExpenseDraft | PaymentDraft | ChangeDraft | SpendingQuestion | DebtQuestion;

export type Undo = { kind: "expense" | "payment"; id: string } | { kind: "change"; id: string; before: ExpenseInput };

type Shown = { emoji: string; note: string; paise: number | null; detail: string };
export type Outcome =
  | ({ kind: "saved"; what: "expense" | "payment" | "change"; href: string; undo: Undo } & Shown)
  // Without choices, the amount is missing.
  | ({ kind: "ask"; draft: Draft; question: string; choices: { label: string; draft: Draft }[] } & Shown)
  | { kind: "answer"; title: string; lines: string[]; href: string | null }
  | { kind: "failed"; note: string; message: string };

type Group = { id: string; name: string; closed: boolean; members: { id: string; label: string }[] };
export type VoiceContext = {
  today: string;
  // The ones that can be chosen, and all of them including removed ones and friends' ones.
  categories: Category[];
  allCategories: Category[];
  groups: Group[];
};

export async function voiceContext(userId: string): Promise<VoiceContext> {
  const [categories, groups] = await Promise.all([getCategories(userId), listGroupOptions(userId)]);
  return {
    today: todayIST(),
    categories: categories.filter((c) => c.state === "active"),
    allCategories: categories,
    groups: groups.filter((g) => !g.hidden),
  };
}

export function readDraft(value: unknown): Draft {
  const from = (typeof value === "object" && value !== null ? value : {}) as Record<string, unknown>;
  const clean = (v: unknown) => (typeof v === "string" ? v.trim().slice(0, 200) : "");
  const text = (name: string) => clean(from[name]);
  switch (from.kind) {
    case "payment":
      return { kind: "payment", from: text("from"), to: text("to"), amount: text("amount"), date: text("date"), group: text("group"), groupId: text("groupId") };
    case "change":
      return {
        kind: "change",
        words: text("words"),
        day: text("day"),
        group: text("group"),
        id: text("id"),
        amount: text("amount"),
        note: text("note"),
        category: text("category"),
        date: text("date"),
      };
    case "spending":
      return { kind: "spending", from: text("from"), to: text("to"), category: text("category"), group: text("group"), words: text("words") };
    case "debts":
      return { kind: "debts", person: text("person"), group: text("group") };
  }
  const shares = Array.isArray(from.shares) ? from.shares.slice(0, 100) : [];
  return {
    kind: "expense",
    amount: text("amount"),
    note: text("note"),
    category: text("category"),
    date: text("date"),
    group: text("group"),
    groupId: text("groupId"),
    paidBy: text("paidBy") || ME,
    split: text("split") || "equal",
    shares: shares.map((s) => ({ person: clean(s?.person), value: clean(s?.value) })).filter((s) => s.person !== ""),
  };
}

// Does what was asked, or says what is missing. Saving goes through the same checks as the forms.
export async function placeDraft(userId: string, draft: Draft, context: VoiceContext): Promise<Outcome> {
  switch (draft.kind) {
    case "expense":
      return placeExpense(userId, draft, context);
    case "payment":
      return placePayment(userId, draft, context);
    case "change":
      return placeChange(userId, draft, context);
    case "spending":
      return answerSpending(userId, draft, context);
    case "debts":
      return answerDebts(userId, draft, context);
  }
}

export function dayName(date: string, today: string): string {
  return date === today ? "today" : date === daysBefore(today, 1) ? "yesterday" : dayLabel(date);
}

// A missing or future date is today.
const pastDate = (date: string, today: string) => (isDate(date) && date <= today ? date : today);

const named = (group: Group, userId: string, name: string) =>
  name === ME ? [userId] : group.members.filter((m) => m.id !== userId && sameName(m.label.trim(), name)).map((m) => m.id);

// The groups that were meant: the picked one, the named one, or those with all these people.
function findGroups(userId: string, { groupId, group }: { groupId: string; group: string }, people: string[], groups: Group[]) {
  const found = groupId
    ? groups.filter((g) => g.id === groupId)
    : group
      ? groups.filter((g) => sameName(g.name.trim(), group))
      : groups.filter((g) => people.every((name) => named(g, userId, name).length > 0));
  const missing = groupId
    ? "That group isn't in your list any more."
    : group
      ? `You have no group called ${group}.`
      : `You have no group with ${[...new Set(people)].join(" and ")}.`;
  return { found, missing };
}

// Why these people can't be used in this group, or null when each name fits exactly one member.
function namesProblem(group: Group, userId: string, people: string[]): string | null {
  for (const name of people) {
    const count = named(group, userId, name).length;
    if (count === 0) return `${name} isn't in ${group.name}.`;
    if (count > 1) return `More than one person in ${group.name} is called ${name}. Add this one by hand.`;
  }
  return null;
}

const pickGroup = (draft: ExpenseDraft | PaymentDraft, groups: Group[]) =>
  groups.map((g) => ({ label: g.name, draft: { ...draft, groupId: g.id } }));

async function placeExpense(userId: string, draft: ExpenseDraft, { today, categories, groups }: VoiceContext): Promise<Outcome> {
  const category = findCategory(categories, draft.category);
  const note = draft.note || category.label;
  const date = pastDate(draft.date, today);
  const day = dayName(date, today);
  const paise = parseRupees(draft.amount);
  const shown = { emoji: category.emoji, note, paise };
  const failed = (message: string): Outcome => ({ kind: "failed", note, message });
  // The day is settled now, so an answer given after midnight doesn't move it.
  const asked = { ...draft, date };
  const ask = (question: string, choices: { label: string; draft: Draft }[] = []): Outcome => ({
    kind: "ask",
    draft: asked,
    question,
    choices,
    ...shown,
    detail: `${category.label}, ${day}`,
  });

  const people = [draft.paidBy, ...draft.shares.map((s) => s.person)].filter((name) => name !== ME);
  let group: Group | undefined;
  if (draft.groupId || draft.group || people.length > 0) {
    const { found, missing } = findGroups(userId, draft, people, groups);
    if (found.length === 0) return failed(missing);
    const open = found.filter((g) => !g.closed);
    if (open.length === 0) return failed(`${found[0].name} is closed, so nothing can be added to it.`);
    if (open.length > 1) return ask("Which group is it for?", pickGroup(asked, open));
    group = open[0];
  }
  if (paise === null) return ask("How much was it?");

  const form = new FormData();
  form.set("amount", draft.amount);
  form.set("description", note);
  form.set("category", category.id);
  form.set("spentOn", date);
  const allowed = categories.map((c) => c.id);
  const saved = (id: string, detail: string): Outcome => ({
    kind: "saved",
    what: "expense",
    href: `/expenses/${id}`,
    undo: { kind: "expense", id },
    ...shown,
    detail,
  });

  if (!group) {
    const input = parseExpenseInput(form, allowed);
    if (!input.ok) return failed(input.error);
    return saved(await createPersonalExpense(userId, input.value), `${category.label}, ${day}`);
  }

  const problem = namesProblem(group, userId, people);
  if (problem) return failed(problem);
  const idOf = (name: string) => named(group, userId, name)[0];
  const paidBy = idOf(draft.paidBy);
  form.set("paidBy", paidBy);
  // With nobody named there is nothing to weigh, so it is shared equally.
  form.set("splitType", draft.shares.length === 0 ? "equal" : draft.split);
  const sharing =
    draft.shares.length === 0
      ? group.members.map((m) => ({ id: m.id, value: "" }))
      : draft.shares.map((s) => ({ id: idOf(s.person), value: s.value }));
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
  return saved(id, `${group.name}, ${payer} paid, your share ${formatPaise(mine)}, ${day}`);
}

async function placePayment(userId: string, draft: PaymentDraft, { today, groups }: VoiceContext): Promise<Outcome> {
  const who = (name: string, me: string) => (name === ME ? me : name);
  const note = `${who(draft.from, "You")} paid ${who(draft.to, "you")}`;
  const failed = (message: string): Outcome => ({ kind: "failed", note, message });
  if (draft.from === "" || draft.to === "") return { kind: "failed", note: "Payment", message: "Say who paid and who got the money." };

  const date = pastDate(draft.date, today);
  const paise = parseRupees(draft.amount);
  const asked = { ...draft, date };
  const shown = { emoji: "🤝", note, paise };
  const ask = (question: string, choices: { label: string; draft: Draft }[] = []): Outcome => ({
    kind: "ask",
    draft: asked,
    question,
    choices,
    ...shown,
    detail: `Payment, ${dayName(date, today)}`,
  });

  const people = [draft.from, draft.to].filter((name) => name !== ME);
  const { found, missing } = findGroups(userId, draft, people, groups);
  if (found.length === 0) return failed(missing);
  let meant = found;
  if (found.length > 1 && people.length === 1) {
    // We share several groups, so it is for the ones where this money is owed.
    const debts = (await getMyDebts(userId)).filter((d) => d.iOwe === (draft.from === ME));
    const owing = found.filter((g) => debts.some((d) => d.groupId === g.id && named(g, userId, people[0]).includes(d.iOwe ? d.to : d.from)));
    if (owing.length > 0) meant = owing;
  }
  if (meant.length > 1) return ask("Which group is it for?", pickGroup(asked, meant));
  const [group] = meant;
  const problem = namesProblem(group, userId, people);
  if (problem) return failed(problem);
  if (paise === null) return ask("How much was it?");

  const form = new FormData();
  form.set("from", named(group, userId, draft.from)[0]);
  form.set("to", named(group, userId, draft.to)[0]);
  form.set("amount", draft.amount);
  form.set("settledOn", date);
  const input = parseSettlementInput(form);
  if (!input.ok) return failed(input.error);
  const id = await createSettlement(userId, group.id, input.value);
  if (id === null) return failed(`Couldn't add it to ${group.name}.`);
  return {
    kind: "saved",
    what: "payment",
    href: `/groups/${group.id}`,
    undo: { kind: "payment", id },
    ...shown,
    detail: `${group.name}, ${dayName(date, today)}`,
  };
}

async function placeChange(userId: string, draft: ChangeDraft, { today, categories, allCategories }: VoiceContext): Promise<Outcome> {
  const day = isDate(draft.day) ? draft.day : "";
  const wanted = [draft.words && `“${draft.words}”`, draft.group && `in ${draft.group}`, day && `from ${dayName(day, today)}`].filter(Boolean).join(" ");
  const failed = (message: string, note = "Change an expense"): Outcome => ({ kind: "failed", note, message });
  if (!draft.amount && !draft.note && !draft.category && !draft.date) return failed("Say what it should be, like “change yesterday's chai to 300”.");

  let id = draft.id;
  if (id === "") {
    if (wanted === "") return failed("Say which one, like “change yesterday's chai to 300”.");
    const rows = (await searchSpending(userId, `${draft.words} ${draft.group}`, allCategories, day)).filter(
      (r) => r.canOpen && (draft.group === "" || sameName(r.groupName ?? "", draft.group)),
    );
    if (rows.length === 0) return failed(`I couldn't find an expense ${wanted}.`);
    if (rows.length > 1) {
      return {
        kind: "ask",
        draft,
        question: rows.length > MAX_CHOICES ? "Which one? These are the latest." : "Which one?",
        choices: rows.slice(0, MAX_CHOICES).map((r) => ({
          label: `${r.description || findCategory(allCategories, r.category).label}, ${r.groupName ?? formatPaise(r.sharePaise)}, ${dayName(r.spentOn, today)}`,
          draft: { ...draft, id: r.id },
        })),
        emoji: "✏️",
        note: "Change an expense",
        paise: parseRupees(draft.amount),
        detail: wanted,
      };
    }
    id = rows[0].id;
  }

  const stored = (await getPersonalExpense(userId, id)) ?? (await getGroupExpense(userId, id));
  if (!stored) return failed("That expense isn't there any more.");
  const before: ExpenseInput = { amountPaise: stored.amountPaise, category: stored.category, description: stored.description, spentOn: stored.spentOn };
  const old = findCategory(allCategories, before.category);

  const form = new FormData();
  form.set("amount", draft.amount || paiseToRupeeString(before.amountPaise));
  form.set("description", draft.note || before.description || old.label);
  form.set("category", categories.some((c) => c.id === draft.category) ? draft.category : before.category);
  form.set("spentOn", isDate(draft.date) && draft.date <= today ? draft.date : before.spentOn);
  const input = parseExpenseInput(form, [...categories.map((c) => c.id), before.category]);
  const note = before.description || old.label;
  if (!input.ok) return failed(input.error, note);
  const after = input.value;
  const was = [
    after.amountPaise !== before.amountPaise && formatPaise(before.amountPaise),
    after.description !== before.description && note,
    after.category !== before.category && old.label,
    after.spentOn !== before.spentOn && dayName(before.spentOn, today),
  ].filter(Boolean);
  if (was.length === 0) return failed("It already says that, so nothing changed.", note);
  const problem = await applyChange(userId, id, after);
  if (problem) return failed(problem, note);
  const category = findCategory(allCategories, after.category);
  return {
    kind: "saved",
    what: "change",
    href: `/expenses/${id}`,
    undo: { kind: "change", id, before },
    emoji: category.emoji,
    note: after.description,
    paise: after.amountPaise,
    detail: `${category.label}, ${dayName(after.spentOn, today)}. Was ${was.join(", ")}`,
  };
}

// Returns what stopped it, or null. A new amount in a group is shared the way the old one was.
async function applyChange(userId: string, id: string, after: ExpenseInput): Promise<string | null> {
  if (await updatePersonalExpense(userId, id, after)) return null;
  const stored = await getGroupExpense(userId, id);
  if (!stored) return "That expense isn't there any more.";
  const splitType = stored.splitType as SplitType;
  let splits = stored.splits;
  if (after.amountPaise !== stored.amountPaise) {
    if (splitType === "exact") return "It is split by exact amounts, so change the amount by opening it.";
    const shared = computeSplits(splitType, after.amountPaise, splits.map((s) => ({ userId: s.userId, value: s.percentBp ?? 0 })));
    if (!shared.ok) return shared.error;
    splits = shared.splits;
  }
  const done = await updateGroupExpense(userId, id, { ...after, paidBy: stored.paidBy, splitType, splits });
  return done ? null : "Its group is closed, or someone in it was removed from the group, so it can't be changed.";
}

// `undo` comes back from the phone. Each step checks that this person may do it.
export async function undoOne(userId: string, undo: Undo): Promise<void> {
  const id = String(undo.id);
  if (undo.kind === "payment") await deleteSettlement(userId, id);
  else if (undo.kind === "expense") {
    if (!(await deletePersonalExpense(userId, id))) await deleteGroupExpense(userId, id);
  } else if (undo.kind === "change") {
    const { amountPaise, category, description, spentOn } = undo.before;
    const known = (await getCategories(userId)).some((c) => c.id === category);
    if (!Number.isSafeInteger(amountPaise) || amountPaise <= 0 || !known || !isDate(spentOn)) return;
    await applyChange(userId, id, { amountPaise, category, description: String(description).slice(0, 200), spentOn });
  }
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
