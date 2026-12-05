import { randomUUID } from 'node:crypto';

/** True for null, undefined, non-strings and strings containing only whitespace. */
export function isBlank(value: unknown): boolean {
  return typeof value !== 'string' || value.trim().length === 0;
}

export function normalizeEmail(email: string): string {
  return email.trim().toLowerCase();
}

export function generateId(): string {
  return randomUUID();
}

export function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

/**
 * Adds calendar months in UTC. The day of month is clamped to the length of the
 * target month (31 Jan + 1 month = 28/29 Feb), like java.time.Period.
 */
export function addMonthsUtc(date: Date, months: number): Date {
  const target = new Date(
    Date.UTC(
      date.getUTCFullYear(),
      date.getUTCMonth() + months,
      1,
      date.getUTCHours(),
      date.getUTCMinutes(),
      date.getUTCSeconds(),
      date.getUTCMilliseconds(),
    ),
  );
  const lastDay = new Date(Date.UTC(target.getUTCFullYear(), target.getUTCMonth() + 1, 0)).getUTCDate();
  target.setUTCDate(Math.min(date.getUTCDate(), lastDay));
  return target;
}

export function addYearsUtc(date: Date, years: number): Date {
  return addMonthsUtc(date, years * 12);
}
