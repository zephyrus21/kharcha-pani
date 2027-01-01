// Turns on repeating expenses: their screens, the Repeat field, their actions and the daily job.
export function recurringEnabled(): boolean {
  return process.env.RECURRING_ENABLED === "true";
}

// Adding by voice needs both services; without their keys the button isn't shown.
export function voiceEnabled(): boolean {
  return Boolean(process.env.ELEVENLABS_API_KEY && process.env.ANTHROPIC_API_KEY);
}
