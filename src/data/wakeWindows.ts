export interface WakeWindowBand {
  label: string;
  minDay: number;
  maxDay: number;
  minWakeMins: number;
  maxWakeMins: number;
  typicalNaps: string;
}

/**
 * Pure static pediatric wake-window reference bands (zero AI / zero external calls).
 * Used to give calm rough nap timing hints from the end of the last recorded sleep.
 */
export const WAKE_WINDOWS: WakeWindowBand[] = [
  { label: '0–1 月', minDay: 0, maxDay: 35, minWakeMins: 45, maxWakeMins: 60, typicalNaps: '按需小睡' },
  { label: '1–2 月', minDay: 36, maxDay: 65, minWakeMins: 60, maxWakeMins: 90, typicalNaps: '4–5 次' },
  { label: '2–3 月', minDay: 66, maxDay: 100, minWakeMins: 75, maxWakeMins: 105, typicalNaps: '4 次左右' },
  { label: '3–4 月', minDay: 101, maxDay: 135, minWakeMins: 90, maxWakeMins: 120, typicalNaps: '3–4 次' },
  { label: '4–6 月', minDay: 136, maxDay: 195, minWakeMins: 105, maxWakeMins: 150, typicalNaps: '3 次' },
  { label: '6–9 月', minDay: 196, maxDay: 285, minWakeMins: 150, maxWakeMins: 210, typicalNaps: '2–3 次' },
  { label: '9–12 月', minDay: 286, maxDay: 380, minWakeMins: 180, maxWakeMins: 240, typicalNaps: '2 次' },
  { label: '12 月+', minDay: 381, maxDay: 9999, minWakeMins: 240, maxWakeMins: 330, typicalNaps: '1–2 次' },
];

export function getWakeWindowBand(ageDays: number): WakeWindowBand {
  return (
    WAKE_WINDOWS.find((b) => ageDays >= b.minDay && ageDays <= b.maxDay) ??
    WAKE_WINDOWS[WAKE_WINDOWS.length - 1]
  );
}

export function formatTimeFromMs(ms: number): string {
  const d = new Date(ms);
  return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
}

export function estimateWakeStatus(
  ageDays: number,
  lastSleepDate?: string,
  lastSleepStartHHMM?: string,
  lastSleepDurationMins?: number,
  nowMs = Date.now()
): {
  band: WakeWindowBand;
  awakeMins: number | null;
  windowStartStr: string | null;
  windowEndStr: string | null;
  state: 'unknown' | 'early' | 'sweet-spot' | 'overtired';
} {
  const band = getWakeWindowBand(ageDays);
  if (!lastSleepDate || !lastSleepStartHHMM) {
    return { band, awakeMins: null, windowStartStr: null, windowEndStr: null, state: 'unknown' };
  }
  const [y, mo, d] = lastSleepDate.split('-').map(Number);
  const [h, m] = lastSleepStartHHMM.split(':').map(Number);
  const startMs = new Date(y, (mo || 1) - 1, d || 1, h || 0, m || 0, 0).getTime();
  const wakeMs = startMs + Math.max(5, lastSleepDurationMins ?? 45) * 60000;
  const awakeMins = Math.floor((nowMs - wakeMs) / 60000);
  if (awakeMins < -30 || awakeMins > 18 * 60) {
    return { band, awakeMins: null, windowStartStr: null, windowEndStr: null, state: 'unknown' };
  }
  const safeAwake = Math.max(0, awakeMins);
  const windowStartStr = formatTimeFromMs(wakeMs + band.minWakeMins * 60000);
  const windowEndStr = formatTimeFromMs(wakeMs + band.maxWakeMins * 60000);
  const state =
    safeAwake < band.minWakeMins
      ? 'early'
      : safeAwake <= band.maxWakeMins
        ? 'sweet-spot'
        : 'overtired';

  return { band, awakeMins: safeAwake, windowStartStr, windowEndStr, state };
}
