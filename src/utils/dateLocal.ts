/**
 * Timezone-safe local calendar helpers.
 * Always use local year/month/day instead of Date.prototype.toISOString().slice(0, 10)
 * so records made between 00:00 and 07:59 UTC+8 never shift to yesterday.
 */

export function formatLocalYmd(d: Date): string {
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

export function getTodayLocalStr(): string {
  return formatLocalYmd(new Date());
}

export function offsetLocalYmd(daysAgo: number): string {
  const d = new Date();
  d.setHours(0, 0, 0, 0);
  d.setDate(d.getDate() - daysAgo);
  return formatLocalYmd(d);
}

export function parseLocalYmd(ymd: string): Date {
  const [y, m, d] = ymd.split('-').map(Number);
  return new Date(y || 2026, (m || 1) - 1, d || 1);
}

export function nowHHMM(): string {
  const d = new Date();
  return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
}

export function formatMonthLabel(ymd: string): string {
  const d = parseLocalYmd(ymd);
  return `${d.getFullYear()} 年 ${d.getMonth() + 1} 月`;
}

export function formatMonthKey(ymd: string): string {
  return ymd.slice(0, 7); // YYYY-MM
}

export function formatElapsedZh(mins: number): string {
  if (mins < 0) return '';
  if (mins < 1) return '刚刚';
  if (mins < 60) return `${Math.floor(mins)} 分钟前`;
  const h = Math.floor(mins / 60);
  const m = Math.floor(mins % 60);
  if (h >= 24) {
    const days = Math.floor(h / 24);
    const remH = h % 24;
    return remH > 0 ? `${days} 天 ${remH} 小时前` : `${days} 天前`;
  }
  return m > 0 ? `${h} 小时 ${m} 分前` : `${h} 小时前`;
}

export function getMinutesSinceEvent(dateYmd: string, hhmm: string, nowMs = Date.now()): number {
  const [y, mo, d] = dateYmd.split('-').map(Number);
  const [h, m] = hhmm.split(':').map(Number);
  if (!y || !mo || !d) return -1;
  const eventTime = new Date(y, mo - 1, d, h || 0, m || 0, 0).getTime();
  return Math.floor((nowMs - eventTime) / 60000);
}
