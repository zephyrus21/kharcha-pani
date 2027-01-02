const MONTH_RE = /^20\d{2}-(0[1-9]|1[0-2])$/;

export function todayIST(now: Date = new Date()): string {
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Kolkata",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(now);
}

export function isDate(s: string): boolean {
  if (!/^20\d{2}-\d{2}-\d{2}$/.test(s)) return false;
  const time = Date.parse(`${s}T00:00:00Z`);
  return !Number.isNaN(time) && new Date(time).toISOString().slice(0, 10) === s;
}

export function parseMonth(value: unknown, now: Date = new Date()): string {
  return typeof value === "string" && MONTH_RE.test(value) ? value : todayIST(now).slice(0, 7);
}

export function shiftMonth(month: string, by: number): string {
  const total = Number(month.slice(0, 4)) * 12 + Number(month.slice(5, 7)) - 1 + by;
  return `${Math.floor(total / 12)}-${String((total % 12) + 1).padStart(2, "0")}`;
}

export function monthRange(month: string): { from: string; to: string } {
  return { from: `${month}-01`, to: `${shiftMonth(month, 1)}-01` };
}

export function dayLabel(date: string): string {
  return new Intl.DateTimeFormat("en-IN", {
    weekday: "short",
    day: "numeric",
    month: "short",
    timeZone: "UTC",
  }).format(new Date(`${date}T00:00:00Z`));
}

export type Frequency = "weekly" | "monthly" | "yearly";

export function isFrequency(value: unknown): value is Frequency {
  return value === "weekly" || value === "monthly" || value === "yearly";
}

// Always counted from the start date, so a monthly rule from the 31st returns to the 31st after a short month.
export function occurrence(start: string, frequency: Frequency, n: number): string {
  const year = Number(start.slice(0, 4));
  const month = Number(start.slice(5, 7)) - 1;
  const day = Number(start.slice(8, 10));
  if (frequency === "weekly") {
    return new Date(Date.UTC(year, month, day + 7 * n)).toISOString().slice(0, 10);
  }
  const monthsAhead = frequency === "monthly" ? n : 12 * n;
  const total = month + monthsAhead;
  const targetYear = year + Math.floor(total / 12);
  const targetMonth = total % 12;
  const lastDay = new Date(Date.UTC(targetYear, targetMonth + 1, 0)).getUTCDate();
  return new Date(Date.UTC(targetYear, targetMonth, Math.min(day, lastDay))).toISOString().slice(0, 10);
}

// The earliest occurrence on or after `from`. Returns the start when `from` is before it.
export function firstOccurrence(start: string, frequency: Frequency, from: string): string {
  let n = 0;
  while (occurrence(start, frequency, n) < from) n++;
  return occurrence(start, frequency, n);
}

// The earliest occurrence strictly after `after`.
export function nextOccurrence(start: string, frequency: Frequency, after: string): string {
  let n = 0;
  while (occurrence(start, frequency, n) <= after) n++;
  return occurrence(start, frequency, n);
}

export function fullDate(date: string): string {
  return new Intl.DateTimeFormat("en-IN", {
    day: "numeric",
    month: "short",
    year: "numeric",
    timeZone: "UTC",
  }).format(new Date(`${date}T00:00:00Z`));
}

export function monthName(month: string, withYear: boolean) {
  return new Intl.DateTimeFormat("en-IN", {
    month: "long",
    ...(withYear ? { year: "numeric" } : {}),
    timeZone: "UTC",
  }).format(new Date(`${month}-01T00:00:00Z`));
}

// A moment in Indian time, such as "22 Dec 2026, 4:15 pm".
export function momentIST(at: Date): string {
  return new Intl.DateTimeFormat("en-IN", {
    day: "numeric",
    month: "short",
    year: "numeric",
    hour: "numeric",
    minute: "2-digit",
    timeZone: "Asia/Kolkata",
  }).format(at);
}

export function shortDate(date: string): string {
  return new Intl.DateTimeFormat("en-IN", { day: "numeric", month: "short", timeZone: "UTC" }).format(
    new Date(`${date}T00:00:00Z`),
  );
}

export const daysBefore = (date: string, days: number) =>
  new Date(Date.parse(`${date}T00:00:00Z`) - days * 86_400_000).toISOString().slice(0, 10);
