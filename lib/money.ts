const MAX_RUPEE_DIGITS = 8;

// Accepts "1,250.50", "₹99", ".5", "1."; returns integer paise or null.
export function parseRupees(input: string): number | null {
  const match = /^(\d*)(?:\.(\d{0,2}))?$/.exec(input.replace(/[₹,\s]/g, ""));
  if (!match) return null;
  const [, whole = "", frac = ""] = match;
  if (whole === "" && frac === "") return null;
  if (whole.length > MAX_RUPEE_DIGITS) return null;
  const paise = Number(whole || "0") * 100 + Number(frac.padEnd(2, "0"));
  return paise > 0 ? paise : null;
}

// Whole rupees show without decimals: ₹2,400 but ₹2,400.50.
export function formatPaise(paise: number): string {
  const sign = paise < 0 ? "-" : "";
  const abs = Math.abs(paise);
  const rupees = Math.trunc(abs / 100).toLocaleString("en-IN");
  const paisePart = abs % 100 === 0 ? "" : `.${String(abs % 100).padStart(2, "0")}`;
  return `${sign}₹${rupees}${paisePart}`;
}

// Plain "1250.50" string for an edit form's amount field; integer arithmetic only.
export function paiseToRupeeString(paise: number): string {
  const remainder = paise % 100;
  return `${(paise - remainder) / 100}.${String(remainder).padStart(2, "0")}`;
}
