/**
 * The site shows an e-mail address but never a phone number (CLAUDE.md, hard rule 8). This is the
 * one generic phone pattern shared by the content tests and the static-pages build, which refuses
 * to write a page that matches it. It is generic on purpose: no real number is written anywhere.
 *
 * It matches 9 to 15 digits shaped like a phone number, with an optional `+country` prefix, an
 * optional area code (bare or in parentheses) and space, dot or hyphen separators:
 * `+1 (555) 010-0199`, `(11) 95555-0100`, `11955550100`. Years and ranges (`2019 – 2023`,
 * `2024-03`) do not match.
 *
 * The same pattern works with `grep -P`:
 *   grep -rPn "$(pnpm -s exec tsx scripts/lib/phone-guard.ts)" src dist
 */
export const PHONE_PATTERN = String.raw`(?<!\d)(?:\+\d{1,3}[\s.-]?)?\(?\d{2,3}\)?[\s.-]?\d{3,5}[\s.-]?\d{4}(?!\d)`;

/** Every phone-like substring of `text`. */
export function findPhoneLike(text: string): string[] {
  return Array.from(text.matchAll(new RegExp(PHONE_PATTERN, 'g')), (match) => match[0]);
}

/** Throws when `text` contains something that looks like a phone number. */
export function assertNoPhoneNumber(text: string, where: string): void {
  const found = findPhoneLike(text);
  if (found.length > 0) {
    throw new Error(
      `${where} contains ${found.length} phone-like string(s). The site never shows a phone number (CLAUDE.md, rule 8).`,
    );
  }
}

// Running the file prints the pattern, for grep.
if (import.meta.main) console.log(PHONE_PATTERN);
