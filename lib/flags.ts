// Turns on repeating expenses: their screens, the Repeat field, their actions and the daily job.
export function recurringEnabled(): boolean {
  return process.env.RECURRING_ENABLED === "true";
}
