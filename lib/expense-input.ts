import { isDate } from "./dates.ts";
import { parseRupees } from "./money.ts";
import { computeSplits, isSplitType, type Split, type SplitType } from "./split.ts";

export type ExpenseInput = {
  amountPaise: number;
  category: string;
  description: string;
  spentOn: string;
};

export type GroupExpenseInput = ExpenseInput & {
  paidBy: string;
  splitType: SplitType;
  splits: Split[];
};

const MAX_DESCRIPTION = 200;
const CHECK_VALUES = "Check the split values.";

function field(form: FormData, name: string): string {
  const value = form.get(name);
  return typeof value === "string" ? value.trim() : "";
}

// `categories` holds the IDs that may be submitted.
export function parseExpenseInput(
  form: FormData,
  categories: string[],
): { ok: true; value: ExpenseInput } | { ok: false; error: string } {
  const amountPaise = parseRupees(field(form, "amount"));
  if (amountPaise === null) return { ok: false, error: "Enter a valid amount, like 1250 or 99.50." };

  const category = field(form, "category");
  if (!categories.includes(category)) return { ok: false, error: "Choose a category." };

  const description = field(form, "description");
  if (description === "") return { ok: false, error: "Add a note, like Dinner at Dominos." };
  if (description.length > MAX_DESCRIPTION)
    return { ok: false, error: `Note must be ${MAX_DESCRIPTION} characters or fewer.` };

  const spentOn = field(form, "spentOn");
  if (!isDate(spentOn)) return { ok: false, error: "Enter a valid date." };

  return { ok: true, value: { amountPaise, category, description, spentOn } };
}

// A value typed as "0" or "0.00" means "leave this person out". Anything else must parse.
function isZeroText(text: string): boolean {
  return /^[\d.]+$/.test(text) && Number(text) === 0;
}

// Shared by the server parser and the live preview, so both read the typed split values the same way.
export function resolveSplits(
  splitType: string,
  amountPaise: number,
  members: string[],
  values: Record<string, string>,
): { ok: true; splits: Split[] } | { ok: false; error: string } {
  if (!isSplitType(splitType)) return { ok: false, error: CHECK_VALUES };
  if (splitType === "equal") {
    const entries = members.filter((m) => m !== "").map((userId) => ({ userId, value: 0 }));
    return computeSplits("equal", amountPaise, entries);
  }

  const entries: { userId: string; value: number }[] = [];
  for (const [userId, raw] of Object.entries(values)) {
    const text = raw.trim();
    const digits = text.replace(/[₹,\s]/g, "");
    // A blank or zero value leaves that person out. Exact amounts are paise and percentages are basis points.
    if (digits === "" || isZeroText(digits)) continue;
    const value = parseRupees(text);
    if (value === null) return { ok: false, error: CHECK_VALUES };
    entries.push({ userId, value });
  }
  return computeSplits(splitType, amountPaise, entries);
}

export function parseGroupExpenseInput(
  form: FormData,
  categories: string[],
): { ok: true; value: GroupExpenseInput } | { ok: false; error: string } {
  const base = parseExpenseInput(form, categories);
  if (!base.ok) return base;

  const paidBy = field(form, "paidBy");
  const splitType = field(form, "splitType");
  if (!isSplitType(splitType)) return { ok: false, error: CHECK_VALUES };

  const members = form.getAll("member").map((m) => (typeof m === "string" ? m.trim() : ""));
  const values: Record<string, string> = {};
  form.forEach((raw, key) => {
    if (key.startsWith("value:") && typeof raw === "string") values[key.slice("value:".length)] = raw;
  });

  const computed = resolveSplits(splitType, base.value.amountPaise, members, values);
  if (!computed.ok) return computed;
  return { ok: true, value: { ...base.value, paidBy, splitType, splits: computed.splits } };
}
