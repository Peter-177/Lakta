// Replaces Arabic-Indic digits (U+0660–U+0669) with Western (0–9)
// Safe to call on strings that already contain only Western digits
export function normalizeDigits(input: string): string {
  return input.replace(/[٠-٩]/g, (d) => String(d.charCodeAt(0) - 0x0660));
}
