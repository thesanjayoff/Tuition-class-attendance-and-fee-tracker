export function assertIntegerPaise(amountPaise: number, label = 'amountPaise'): number {
  if (!Number.isFinite(amountPaise) || !Number.isInteger(amountPaise) || amountPaise < 0) {
    throw new Error(`${label} must be a non-negative integer in paise, got ${amountPaise}`);
  }
  return amountPaise;
}

export function rupeesToPaise(rupees: number | string): number {
  const num = typeof rupees === 'string' ? Number(rupees.replace(/[^0-9.-]/g, '')) : rupees;
  if (!Number.isFinite(num) || num < 0) return 0;
  return Math.round(num * 100);
}

export function formatINR(paise: number, showSign = false): string {
  const negative = paise < 0;
  const absPaise = Math.abs(Math.round(paise));
  const rupees = Math.floor(absPaise / 100);
  const remPaise = absPaise % 100;
  const formattedRupees = rupees.toLocaleString('en-IN');
  const numStr = remPaise > 0 ? `${formattedRupees}.${String(remPaise).padStart(2, '0')}` : formattedRupees;
  if (negative) return `-₹${numStr}`;
  if (showSign && paise > 0) return `+₹${numStr}`;
  return `₹${numStr}`;
}

export function todayISO(): string {
  const now = new Date();
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, '0');
  const d = String(now.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export function addDaysISO(dateISO: string, days: number): string {
  const [y, m, d] = dateISO.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d + days));
  return dt.toISOString().slice(0, 10);
}

export function monthsBetweenISO(fromISO: string, toISO: string): number {
  const [fy, fm] = fromISO.split('-').map(Number);
  const [ty, tm] = toISO.split('-').map(Number);
  return (ty - fy) * 12 + (tm - fm);
}

export function formatDateReadable(dateISO: string, locale: 'en' | 'ta' = 'en'): string {
  const [y, m, d] = dateISO.split('-').map(Number);
  if (!y || !m || !d) return dateISO;
  const dt = new Date(y, m - 1, d);
  return dt.toLocaleDateString(locale === 'ta' ? 'ta-IN' : 'en-IN', {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
  });
}

export function getDayName(dayOfWeek: number, locale: 'en' | 'ta' = 'en'): string {
  const en = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
  const ta = ['ஞா', 'தி', 'செ', 'பு', 'வி', 'வெ', 'ச'];
  return locale === 'ta' ? ta[dayOfWeek] ?? '' : en[dayOfWeek] ?? '';
}

export function currentMonthLabel(dateISO = todayISO()): string {
  return dateISO.slice(0, 7);
}

export function daysAgoISO(dateISO: string, refISO = todayISO()): number {
  const [ay, am, ad] = dateISO.split('-').map(Number);
  const [ry, rm, rd] = refISO.split('-').map(Number);
  const a = Date.UTC(ay, am - 1, ad);
  const r = Date.UTC(ry, rm - 1, rd);
  return Math.floor((r - a) / 86_400_000);
}
