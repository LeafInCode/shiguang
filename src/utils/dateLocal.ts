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

export function computeBabyAgeTag(birthDateYmd: string | undefined, targetDateYmd: string): string {
  if (!birthDateYmd || !/^\d{4}-\d{2}-\d{2}$/.test(birthDateYmd) || !/^\d{4}-\d{2}-\d{2}$/.test(targetDateYmd)) {
    return '日常记录';
  }
  const birth = parseLocalYmd(birthDateYmd);
  const target = parseLocalYmd(targetDateYmd);
  birth.setHours(0, 0, 0, 0);
  target.setHours(0, 0, 0, 0);
  const diffDays = Math.round((target.getTime() - birth.getTime()) / 86400000);
  if (diffDays < 0) {
    return '孕期纪念';
  }
  if (diffDays === 0) {
    return '出生当天';
  }
  return `第 ${diffDays} 天`;
}

export function formatEntryDateTime(date: string, time?: string): string {
  return time ? `${date} ${time}` : date;
}

export function compareTimelineEntriesDesc(
  a: { date: string; time?: string; id: string },
  b: { date: string; time?: string; id: string }
): number {
  const dc = b.date.localeCompare(a.date);
  if (dc !== 0) return dc;
  const tc = (b.time || '').localeCompare(a.time || '');
  if (tc !== 0) return tc;
  return b.id.localeCompare(a.id);
}

export function formatHHMMFromMs(ms: number): string {
  const d = new Date(ms);
  return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
}

export function addMinutesToDateTime(
  startDateYmd: string,
  startHHMM: string,
  addMins: number
): { date: string; time: string } {
  const base = parseLocalYmd(startDateYmd);
  const [h, m] = startHHMM.split(':').map(Number);
  base.setHours(h || 0, m || 0, 0, 0);
  const end = new Date(base.getTime() + Math.max(1, Math.round(addMins)) * 60000);
  return {
    date: formatLocalYmd(end),
    time: formatHHMMFromMs(end.getTime()),
  };
}

export function computeSessionSpan(
  startDateYmd: string,
  startHHMM: string,
  endHHMM: string
): { minutes: number; endDate: string } {
  const [sh, sm] = startHHMM.split(':').map(Number);
  const [eh, em] = endHHMM.split(':').map(Number);
  const startMins = (sh || 0) * 60 + (sm || 0);
  const endMins = (eh || 0) * 60 + (em || 0);
  const crossedMidnight = endMins < startMins;
  const minutes = Math.max(1, crossedMidnight ? 1440 - startMins + endMins : endMins - startMins);
  const endDateObj = parseLocalYmd(startDateYmd);
  if (crossedMidnight) {
    endDateObj.setDate(endDateObj.getDate() + 1);
  }
  return {
    minutes,
    endDate: formatLocalYmd(endDateObj),
  };
}

