import crypto from 'crypto';

/**
 * Returns current YYYY-MM-DD in Asia/Kolkata timezone.
 */
export function getIstDateString(date: Date = new Date()): string {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Kolkata',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit'
  }).formatToParts(date);
  const y = parts.find((p) => p.type === 'year')!.value;
  const m = parts.find((p) => p.type === 'month')!.value;
  const d = parts.find((p) => p.type === 'day')!.value;
  return `${y}-${m}-${d}`;
}

/**
 * Builds an ISO-8601 timestamp with +05:30 offset from a local IST date and HH:MM(:SS).
 */
export function istDateTimeToDate(dateStr: string, timeStr: string): Date {
  const normalizedTime = timeStr.length === 5 ? `${timeStr}:00` : timeStr;
  return new Date(`${dateStr}T${normalizedTime}+05:30`);
}

export function getIstHour(date: Date): number {
  const hourStr = new Intl.DateTimeFormat('en-GB', {
    timeZone: 'Asia/Kolkata',
    hour: '2-digit',
    hour12: false
  }).format(date);
  return Number(hourStr);
}

export function getIstDayOfWeek(dateStr: string): number {
  const d = new Date(`${dateStr}T12:00:00+05:30`);
  return d.getUTCDay();
}

export function generateRef(prefix: string): string {
  const ymd = getIstDateString().replace(/-/g, '').slice(2);
  const rand = crypto.randomBytes(3).toString('hex').toUpperCase();
  return `${prefix}-${ymd}-${rand}`;
}

export function roundMoney(val: number): number {
  return Math.round((val + Number.EPSILON) * 100) / 100;
}
