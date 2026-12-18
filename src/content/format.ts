/**
 * Formatting helpers shared by the desktop apps and the static /resume/ page. They avoid `Intl`
 * so the build output does not depend on the machine's locale.
 */

import { ui } from './ui-strings';

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

/** Matches `YYYY-MM` with a real month (01 to 12). */
export const YEAR_MONTH_RE = /^\d{4}-(0[1-9]|1[0-2])$/;

/** Matches `YYYY` or `YYYY-MM`. */
export const PARTIAL_DATE_RE = /^\d{4}(-(0[1-9]|1[0-2]))?$/;

interface ParsedDate {
  year: string;
  month: string | null;
}

function parse(date: string): ParsedDate {
  if (!PARTIAL_DATE_RE.test(date)) throw new Error(`Invalid date "${date}": use YYYY or YYYY-MM.`);
  const [year = '', month] = date.split('-');
  return { year, month: month ? (MONTHS[Number(month) - 1] ?? null) : null };
}

/** `2025-06` becomes `Jun 2025`; `2019` stays `2019`. */
export function formatDate(date: string): string {
  const { year, month } = parse(date);
  return month ? `${month} ${year}` : year;
}

/**
 * A date range as the CV writes it: `Jun 2025 – Present`, `2019 – 2023`, and `Aug – Dec 2022`
 * when both ends fall in the same year.
 */
export function formatPeriod(start: string, end: string | null): string {
  if (end === null) return `${formatDate(start)} – ${ui.dates.present}`;
  const a = parse(start);
  const b = parse(end);
  if (a.year === b.year && a.month && b.month) return `${a.month} – ${b.month} ${b.year}`;
  return `${formatDate(start)} – ${formatDate(end)}`;
}

/** Orders `YYYY` / `YYYY-MM` strings chronologically; a null end (ongoing) sorts last. */
export function compareDates(a: string | null, b: string | null): number {
  if (a === b) return 0;
  if (a === null) return 1;
  if (b === null) return -1;
  return a < b ? -1 : 1;
}

/** `https://www.linkedin.com/in/x/` becomes `linkedin.com/in/x`, for printed and visible links. */
export function displayUrl(url: string): string {
  return url
    .replace(/^https?:\/\//, '')
    .replace(/^www\./, '')
    .replace(/\/$/, '');
}
