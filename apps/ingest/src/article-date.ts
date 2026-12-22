/**
 * Shared pure article-date parsing for scraped listings and article metadata.
 *
 * Listing dates carry no zone, so named dates are treated as UTC calendar days.
 * ISO timestamps must carry an explicit zone; offset-less timestamps are rejected
 * so results do not depend on the runner's timezone.
 */

const DATE_ONLY_RE = /^(\d{4})-(\d{2})-(\d{2})$/;
const ISO_TIMESTAMP_RE =
  /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})(?::(\d{2})(?:\.\d{1,9})?)?(Z|[+-]\d{2}:\d{2})$/;
const NAMED_DATE_RE = /([A-Z][a-z]{2,8})\s+(\d{1,2}),?\s+(\d{4})/;
const MONTHS: Readonly<Record<string, number>> = {
  apr: 4, april: 4,
  aug: 8, august: 8,
  dec: 12, december: 12,
  feb: 2, february: 2,
  jan: 1, january: 1,
  jul: 7, july: 7,
  jun: 6, june: 6,
  mar: 3, march: 3,
  may: 5,
  nov: 11, november: 11,
  oct: 10, october: 10,
  sep: 9, sept: 9, september: 9,
};

/**
 * Parse a listing date from named text ("Dec 21, 2026 at 11:38 AM") or an ISO
 * date/timestamp into a UTC YYYY-MM-DD day. Returns undefined when no valid
 * date is present.
 */
export function parseListingDate(raw: string): string | undefined {
  const trimmed = raw.trim();
  if (trimmed.length === 0) return undefined;

  const iso = parseIsoTimestamp(trimmed);
  if (iso !== undefined) return iso.slice(0, 10);

  return parseNamedListingDate(trimmed);
}

export function parsePublishedTimestamp(raw: string | undefined): string | undefined {
  if (!raw) return undefined;
  return parseIsoTimestamp(raw);
}

function daysInMonth(year: number, month: number): number {
  if (month === 2) {
    const isLeapYear = (year % 4 === 0 && year % 100 !== 0) || year % 400 === 0;
    return isLeapYear ? 29 : 28;
  }
  const lengths = [31, 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31];
  return lengths[month - 1] ?? 0;
}

function isValidCalendarDate(year: number, month: number, day: number): boolean {
  if (!Number.isInteger(year) || year < 1 || year > 9999 || month < 1 || month > 12 || day < 1) {
    return false;
  }
  return day <= daysInMonth(year, month);
}

function parseIsoTimestamp(raw: string): string | undefined {
  const trimmed = raw.trim();
  if (trimmed.length === 0) return undefined;

  const dateOnly = DATE_ONLY_RE.exec(trimmed);
  if (dateOnly) {
    const year = Number(dateOnly[1]);
    const month = Number(dateOnly[2]);
    const day = Number(dateOnly[3]);
    if (!isValidCalendarDate(year, month, day)) return undefined;
    return `${dateOnly[1]}-${dateOnly[2]}-${dateOnly[3]}T00:00:00.000Z`;
  }

  const timestamp = ISO_TIMESTAMP_RE.exec(trimmed);
  if (!timestamp) return undefined;

  const year = Number(timestamp[1]);
  const month = Number(timestamp[2]);
  const day = Number(timestamp[3]);
  if (!isValidCalendarDate(year, month, day)) return undefined;

  const hour = Number(timestamp[4]);
  const minute = Number(timestamp[5]);
  const second = Number(timestamp[6] ?? "0");
  if (hour > 23 || minute > 59 || second > 59) return undefined;

  const zone = timestamp[7];
  if (zone !== "Z") {
    const offsetHours = Number(zone.slice(1, 3));
    const offsetMinutes = Number(zone.slice(4, 6));
    if (offsetHours > 23 || offsetMinutes > 59) return undefined;
  }

  const parsed = new Date(trimmed);
  if (Number.isNaN(parsed.getTime())) return undefined;
  const normalizedYear = parsed.getUTCFullYear();
  if (normalizedYear < 1 || normalizedYear > 9999) return undefined;
  return parsed.toISOString();
}

function parseNamedListingDate(raw: string): string | undefined {
  const match = NAMED_DATE_RE.exec(raw);
  if (!match) return undefined;

  const month = MONTHS[match[1].toLowerCase()];
  if (month === undefined) return undefined;

  const day = Number(match[2]);
  const year = Number(match[3]);
  if (!isValidCalendarDate(year, month, day)) return undefined;

  return `${match[3]}-${String(month).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
}
