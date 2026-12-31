import { fullDate, isDate, isFrequency, nextOccurrence, occurrence, type Frequency } from "./dates.ts";

export type Schedule = { frequency: Frequency; date: string; endDate: string | null };

function field(form: FormData, name: string): string {
  const value = form.get(name);
  return typeof value === "string" ? value.trim() : "";
}

// Client-safe: no server imports. Reads the repeat option, the date (spentOn) and the optional end date.
export function parseSchedule(
  form: FormData,
): { ok: true; value: Schedule } | { ok: false; error: string } {
  const frequency = field(form, "repeat");
  if (!isFrequency(frequency)) return { ok: false, error: "Choose how often it repeats." };

  const date = field(form, "spentOn");
  if (!isDate(date)) return { ok: false, error: "Enter a valid date." };

  const endText = field(form, "endDate");
  if (endText === "") return { ok: true, value: { frequency, date, endDate: null } };
  if (!isDate(endText)) return { ok: false, error: "Enter a valid end date." };
  if (endText < date) return { ok: false, error: "The end date can't be before the date." };
  return { ok: true, value: { frequency, date, endDate: endText } };
}

// Under the form's date: how many entries are added now (due on or before today), and the next one.
// Counting stops at 400 steps, so a bad date cannot run long.
export function repeatSummary(schedule: Schedule, today: string): string {
  const { frequency, date, endDate } = schedule;
  const inRange = (d: string) => endDate === null || d <= endDate;

  let count = 0;
  while (count < 400) {
    const due = occurrence(date, frequency, count);
    if (due > today || !inRange(due)) break;
    count++;
  }

  const next = date > today ? date : nextOccurrence(date, frequency, today);
  const nextText = inRange(next) ? `Next: ${fullDate(next)}` : "";
  if (count === 0) return nextText;
  const adds = `Adds ${count} ${count === 1 ? "expense" : "expenses"} now.`;
  return nextText ? `${adds} ${nextText}` : adds;
}
