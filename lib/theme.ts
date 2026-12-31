export type Theme = "auto" | "light" | "dark";
export const THEME_COOKIE = "theme";

// Auto follows the phone. Anything unexpected in the cookie counts as auto.
export function parseTheme(value: unknown): Theme {
  return value === "light" || value === "dark" ? value : "auto";
}
