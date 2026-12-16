import type { Hemisphere, Season } from './types';

const DAY_MS = 86_400_000;

function pad(n: number): string {
  return n < 10 ? `0${n}` : String(n);
}

export type DayPart = 'day' | 'night';
/** Day runs from 06:00 to 17:59 on the device's clock; evening and night count as night. */
export const DAY_STARTS = 6;
export const NIGHT_STARTS = 18;

/** Day or night, by the device's local time. */
export function dayPartOf(d: Date = new Date()): DayPart {
  const h = d.getHours();
  return h >= DAY_STARTS && h < NIGHT_STARTS ? 'day' : 'night';
}

/** Milliseconds until the next switch between day and night, in local time. */
export function msToNextDayPart(d: Date = new Date()): number {
  const h = d.getHours();
  const next = new Date(d);
  next.setMinutes(0, 0, 0);
  if (h < DAY_STARTS) next.setHours(DAY_STARTS);
  else if (h < NIGHT_STARTS) next.setHours(NIGHT_STARTS);
  else {
    next.setDate(next.getDate() + 1);
    next.setHours(DAY_STARTS);
  }
  return next.getTime() - d.getTime();
}

/** The local calendar date as YYYY-MM-DD (never toISOString, which is UTC). */
export function localDate(d: Date = new Date()): string {
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

export function isIsoDate(s: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(s)) return false;
  const [y, m, d] = s.split('-').map(Number) as [number, number, number];
  const dt = new Date(Date.UTC(y, m - 1, d));
  return dt.getUTCFullYear() === y && dt.getUTCMonth() === m - 1 && dt.getUTCDate() === d;
}

function dayNumber(isoDate: string): number {
  const [y, m, d] = isoDate.split('-').map(Number) as [number, number, number];
  return Math.round(Date.UTC(y, m - 1, d) / DAY_MS);
}

/** Whole days from `a` to `b` (positive if b is later). Both are YYYY-MM-DD. */
export function daysBetween(a: string, b: string): number {
  return dayNumber(b) - dayNumber(a);
}

export function addDays(isoDate: string, days: number): string {
  const [y, m, d] = isoDate.split('-').map(Number) as [number, number, number];
  const dt = new Date(Date.UTC(y, m - 1, d + days));
  return `${dt.getUTCFullYear()}-${pad(dt.getUTCMonth() + 1)}-${pad(dt.getUTCDate())}`;
}

/** Meteorological seasons; the southern hemisphere is shifted by six months. */
export function seasonOf(isoDate: string, hemisphere: Hemisphere): Season {
  const month = Number(isoDate.slice(5, 7));
  const shifted = hemisphere === 'north' ? month : ((month + 5) % 12) + 1;
  if (shifted >= 3 && shifted <= 5) return 'spring';
  if (shifted >= 6 && shifted <= 8) return 'summer';
  if (shifted >= 9 && shifted <= 11) return 'autumn';
  return 'winter';
}

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const MONTHS_LONG = [
  'January',
  'February',
  'March',
  'April',
  'May',
  'June',
  'July',
  'August',
  'September',
  'October',
  'November',
  'December',
];
const WEEKDAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];

export function formatDate(isoDate: string, withYear = true): string {
  const [y, m, d] = isoDate.split('-').map(Number) as [number, number, number];
  return withYear ? `${d} ${MONTHS[m - 1]} ${y}` : `${d} ${MONTHS[m - 1]}`;
}

export function formatMonth(yyyyMm: string): string {
  const [y, m] = yyyyMm.split('-').map(Number) as [number, number];
  return `${MONTHS_LONG[m - 1]} ${y}`;
}

export function weekdayOf(isoDate: string): string {
  const [y, m, d] = isoDate.split('-').map(Number) as [number, number, number];
  return WEEKDAYS[new Date(Date.UTC(y, m - 1, d)).getUTCDay()]!;
}

export function relativeDays(fromIso: string, today: string): string {
  const d = daysBetween(fromIso, today);
  if (d === 0) return 'today';
  if (d === 1) return 'yesterday';
  if (d < 0) return d === -1 ? 'tomorrow' : `in ${-d} days`;
  if (d < 60) return `${d} days ago`;
  const months = Math.round(d / 30.4);
  if (months < 24) return `${months} months ago`;
  return `${Math.round(d / 365)} years ago`;
}

export function monthShort(isoDate: string): string {
  return MONTHS[Number(isoDate.slice(5, 7)) - 1]!;
}

export function dayOfMonth(isoDate: string): number {
  return Number(isoDate.slice(8, 10));
}
