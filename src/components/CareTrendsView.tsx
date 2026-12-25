import { useMemo, useState } from 'react';
import { Download } from 'lucide-react';
import { CareLogItem } from '../data/sandboxSeed';
import { formatLocalYmd, getTodayLocalStr, offsetLocalYmd, parseLocalYmd } from '../utils/dateLocal';

interface CareTrendsViewProps {
  logs: CareLogItem[];
  todayStr?: string;
}

function parseMinutes(hhmm: string): number {
  const [h, m] = hhmm.split(':').map(Number);
  return (h || 0) * 60 + (m || 0);
}

function shortDate(ymd: string): string {
  const parts = ymd.split('-');
  return `${Number(parts[1])}/${Number(parts[2])}`;
}

export function CareTrendsView({ logs, todayStr }: CareTrendsViewProps) {
  const [range, setRange] = useState<7 | 30>(7);
  const activeToday = todayStr || getTodayLocalStr();

  const days = useMemo(() => {
    const list: string[] = [];
    for (let i = range - 1; i >= 0; i--) {
      list.push(offsetLocalYmd(i));
    }
    return list;
  }, [range]);

  const series = useMemo(() => {
    const sleepBlocksByDate = new Map<
      string,
      { id: string; startPct: number; heightPct: number; label: string }[]
    >();
    const sleepMinsByDate = new Map<string, number>();
    const pushBlock = (
      dateKey: string,
      durationMins: number,
      block: { id: string; startPct: number; heightPct: number; label: string }
    ) => {
      const list = sleepBlocksByDate.get(dateKey) ?? [];
      list.push(block);
      sleepBlocksByDate.set(dateKey, list);
      sleepMinsByDate.set(dateKey, (sleepMinsByDate.get(dateKey) ?? 0) + durationMins);
    };

    // Split overnight sleep blocks AND daily sleep totals accurately across midnight (00:00)
    logs
      .filter((l) => l.type === 'sleep')
      .forEach((l) => {
        const startDate = l.date || activeToday;
        const startMins = parseMinutes(l.timestamp);
        const dur = Math.max(20, l.valueNum ?? 60);
        const firstDayDur = Math.min(dur, 1440 - startMins);
        pushBlock(startDate, firstDayDur, {
          id: `${l.id}-p1`,
          startPct: (startMins / 1440) * 100,
          heightPct: (firstDayDur / 1440) * 100,
          label: `${l.timestamp} · ${l.summary}`,
        });
        let remaining = dur - firstDayDur;
        let offset = 1;
        while (remaining > 0 && offset <= 2) {
          const nextDateObj = parseLocalYmd(startDate);
          nextDateObj.setDate(nextDateObj.getDate() + offset);
          const nextDateStr = formatLocalYmd(nextDateObj);
          const slice = Math.min(remaining, 1440);
          pushBlock(nextDateStr, slice, {
            id: `${l.id}-p${offset + 1}`,
            startPct: 0,
            heightPct: (slice / 1440) * 100,
            label: `跨夜延续 · ${l.summary}`,
          });
          remaining -= slice;
          offset += 1;
        }
      });

    return days.map((date) => {
      const dayLogs = logs.filter((l) => (l.date || activeToday) === date);
      const formulaMl = dayLogs
        .filter((l) => l.type === 'formula')
        .reduce((s, l) => s + (l.valueNum ?? 0), 0);
      const breastCount = dayLogs.filter((l) => l.type === 'breast').length;
      const diaperCount = dayLogs.filter((l) => l.type === 'diaper').length;
      const sleepMins = sleepMinsByDate.get(date) ?? 0;
      const hasSupplement = dayLogs.some((l) => l.type === 'supplement');
      return {
        date,
        label: shortDate(date),
        formulaMl,
        breastCount,
        diaperCount,
        sleepHrs: Number((sleepMins / 60).toFixed(1)),
        hasSupplement,
        sleepBlocks: sleepBlocksByDate.get(date) ?? [],
      };
    });
  }, [days, logs, activeToday]);

  const activeDays = series.filter((s) => s.formulaMl > 0 || s.breastCount > 0 || s.sleepHrs > 0 || s.diaperCount > 0);
  const avgFormula =
    activeDays.length > 0
      ? Math.round(activeDays.reduce((s, d) => s + d.formulaMl, 0) / activeDays.length)
      : 0;
  const avgSleep =
    activeDays.length > 0
      ? (activeDays.reduce((s, d) => s + d.sleepHrs, 0) / activeDays.length).toFixed(1)
      : '0.0';
  const supplementDays = series.filter((s) => s.hasSupplement).length;
  const maxFormula = Math.max(200, ...series.map((s) => s.formulaMl));
  const maxDiaper = Math.max(4, ...series.map((s) => s.diaperCount));

  return (
    <div className="space-y-8">
      {/* Range switcher + concise grounded metrics */}
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div className="flex flex-wrap items-baseline gap-6 text-xs text-[var(--ink-muted)] tabular-nums">
          <div>
            <span className="block text-[11px] mb-0.5">日均配方奶</span>
            <span className="font-mono text-xl font-medium text-[var(--ink)]">{avgFormula}</span>
            <span className="ml-1">ml</span>
          </div>
          <div>
            <span className="block text-[11px] mb-0.5">日均记录睡眠</span>
            <span className="font-mono text-xl font-medium text-[var(--ink)]">{avgSleep}</span>
            <span className="ml-1">h</span>
          </div>
          <div>
            <span className="block text-[11px] mb-0.5">营养补剂打卡</span>
            <span className="font-mono text-xl font-medium text-[#5e7350] dark:text-[#9ab388]">
              {supplementDays}
            </span>
            <span className="ml-1">/ {range} 天</span>
          </div>
        </div>

        <div className="flex items-center gap-2 flex-wrap">
          <div className="inline-flex items-center gap-1 p-1 rounded-lg bg-[var(--surface-muted)] text-xs">
            {([7, 30] as const).map((r) => (
              <button
                key={r}
                type="button"
                onClick={() => setRange(r)}
                className={`px-3 py-1 rounded-md font-medium cursor-pointer transition-colors ${
                  range === r
                    ? 'bg-[var(--surface)] text-[var(--ink)] shadow-sm'
                    : 'text-[var(--ink-muted)] hover:text-[var(--ink)]'
                }`}
              >
                近 {r} 天
              </button>
            ))}
          </div>
          <button
            type="button"
            onClick={() => {
              const typeMap: Record<CareLogItem['type'], string> = {
                breast: '亲喂',
                formula: '配方奶',
                diaper: '换尿片',
                sleep: '睡眠',
                supplement: '营养',
                spitup: '吐奶/拍嗝',
              };
              const esc = (v: string | undefined) =>
                `"${String(v ?? '').replace(/"/g, '""')}"`;
              const header = ['日期', '时间', '类型', '摘要', '详情', '大便颜色', '大便性状', '吐奶/拍嗝', '看护人', '备注'];
              const sorted = [...logs].sort((a, b) => {
                const dc = (b.date || activeToday).localeCompare(a.date || activeToday);
                return dc !== 0 ? dc : b.timestamp.localeCompare(a.timestamp);
              });
              const rows = sorted.map((l) => [
                esc(l.date || activeToday),
                esc(l.timestamp),
                esc(typeMap[l.type]),
                esc(l.summary),
                esc(l.detail),
                esc(l.stoolColor),
                esc(l.stoolTexture),
                esc(l.spitupKind),
                esc(l.caregiver),
                esc(l.note),
              ].join(','));
              const csv = '\uFEFF' + [header.join(','), ...rows].join('\r\n');
              const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
              const url = URL.createObjectURL(blob);
              const a = document.createElement('a');
              a.href = url;
              a.download = `shiguang-care-logs-${activeToday}.csv`;
              a.click();
              URL.revokeObjectURL(url);
            }}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[var(--surface-muted)] text-xs font-medium text-[var(--ink)] hover:opacity-85 cursor-pointer whitespace-nowrap"
          >
            <Download className="w-3.5 h-3.5" />
            <span>导出 CSV</span>
          </button>
        </div>
      </div>

      {/* Chart 1: 跨日 24 小时睡眠色块分布图 (gold-standard pediatric rhythm view) */}
      <section className="rounded-xl bg-[var(--surface)] border border-[var(--border)] p-4 sm:p-5 space-y-4">
        <div className="flex flex-wrap items-baseline justify-between gap-2">
          <h3 className="font-serif text-lg text-[var(--ink)]">24 小时睡眠色块分布</h3>
          <span className="text-[11px] text-[var(--ink-muted)]">
            {range === 30 ? '左右滑动浏览 30 天昼夜节律' : '纵轴 00:00 → 24:00 · 一眼看昼夜节律'}
          </span>
        </div>

        <div className="overflow-x-auto no-scrollbar">
          <div className={range === 30 ? 'min-w-[560px]' : ''}>
            <div className="flex gap-2">
              <div className="flex flex-col justify-between text-[11px] font-mono text-[var(--ink-muted)] tabular-nums h-44 pr-1 shrink-0">
                <span>00:00</span>
                <span>06:00</span>
                <span>12:00</span>
                <span>18:00</span>
                <span>24:00</span>
              </div>
              <div
                className="flex-1 grid gap-1 h-44 relative"
                style={{ gridTemplateColumns: `repeat(${range}, minmax(0, 1fr))` }}
              >
                {/* Subtle horizontal reference lines */}
                {[25, 50, 75].map((pct) => (
                  <div
                    key={pct}
                    aria-hidden="true"
                    className="absolute inset-x-0 h-px bg-[var(--border)] pointer-events-none"
                    style={{ top: `${pct}%` }}
                  />
                ))}
                {series.map((day) => (
                  <div
                    key={day.date}
                    className="relative h-full rounded bg-[var(--surface-muted)]/55 overflow-hidden"
                  >
                    {day.sleepBlocks.map((b) => (
                      <div
                        key={b.id}
                        title={`${day.date} ${b.label}`}
                        className="absolute inset-x-0.5 rounded-sm bg-[#4d6294] dark:bg-[#8aa0d4] opacity-90 hover:opacity-100 transition-opacity"
                        style={{ top: `${b.startPct}%`, height: `${Math.max(4, b.heightPct)}%` }}
                      />
                    ))}
                  </div>
                ))}
              </div>
            </div>

            <div
              className="grid gap-1 pl-10 pt-2 text-[11px] font-mono text-[var(--ink-muted)] tabular-nums text-center"
              style={{ gridTemplateColumns: `repeat(${range}, minmax(0, 1fr))` }}
            >
              {series.map((day, idx) => {
                const showLabel = range === 7 || idx % 5 === 0 || idx === series.length - 1;
                return (
                  <span
                    key={day.date}
                    className={day.date === activeToday ? 'text-[var(--ink)] font-semibold' : ''}
                  >
                    {showLabel ? (day.date === activeToday && range === 7 ? '今天' : day.label) : ''}
                  </span>
                );
              })}
            </div>
          </div>
        </div>
      </section>

      {/* Chart 2: Daily Formula ml + Breastfeeding sessions */}
      <section className="grid grid-cols-1 md:grid-cols-2 gap-4">
        <div className="rounded-xl bg-[var(--surface)] border border-[var(--border)] p-4 sm:p-5 space-y-4">
          <div className="flex flex-wrap items-baseline justify-between gap-2">
            <h3 className="font-serif text-lg text-[var(--ink)]">每日配方奶与亲喂</h3>
            <div className="flex items-center gap-3 text-[11px] text-[var(--ink-muted)]">
              <span className="inline-flex items-center gap-1">
                <span className="w-2 h-2 rounded-full bg-[#c28329] dark:bg-[#e0ab58]" />
                配方奶 ml
              </span>
              <span className="inline-flex items-center gap-1">
                <span className="w-2 h-2 rounded-full bg-[#b85d5d] dark:bg-[#d98585]" />
                亲喂次
              </span>
            </div>
          </div>

          <div className="overflow-x-auto no-scrollbar">
            <div className={range === 30 ? 'min-w-[460px]' : ''}>
              <div
                className="grid gap-1.5 items-end h-32 pt-2"
                style={{ gridTemplateColumns: `repeat(${range}, minmax(0, 1fr))` }}
              >
                {series.map((day) => {
                  const barPct = Math.round((day.formulaMl / maxFormula) * 100);
                  return (
                    <div
                      key={day.date}
                      title={`${day.date} · 配方奶 ${day.formulaMl}ml · 亲喂 ${day.breastCount} 次`}
                      className="flex flex-col items-center justify-end gap-1 h-full"
                    >
                      {day.breastCount > 0 && range === 7 && (
                        <span className="text-[11px] font-mono text-[#8c3d3d] dark:text-[#eab0b0] tabular-nums">
                          {day.breastCount}次
                        </span>
                      )}
                      <div className="w-full max-w-[28px] flex-1 flex items-end">
                        <div
                          className="w-full rounded-t-md bg-[#c28329] dark:bg-[#e0ab58] transition-all"
                          style={{
                            height: day.formulaMl > 0 ? `${Math.max(8, barPct)}%` : '2px',
                            opacity: day.formulaMl > 0 ? 1 : 0.2,
                          }}
                        />
                      </div>
                    </div>
                  );
                })}
              </div>

              <div
                className="grid gap-1.5 pt-2 text-[11px] font-mono text-[var(--ink-muted)] tabular-nums text-center"
                style={{ gridTemplateColumns: `repeat(${range}, minmax(0, 1fr))` }}
              >
                {series.map((day, idx) => {
                  const show = range === 7 || idx % 6 === 0 || idx === series.length - 1;
                  return (
                    <span key={day.date}>
                      {show ? (day.date === activeToday && range === 7 ? '今' : day.label) : ''}
                    </span>
                  );
                })}
              </div>
            </div>
          </div>
        </div>

        {/* Chart 3: Diapers + Supplement streak */}
        <div className="rounded-xl bg-[var(--surface)] border border-[var(--border)] p-4 sm:p-5 space-y-4">
          <div className="flex flex-wrap items-baseline justify-between gap-2">
            <h3 className="font-serif text-lg text-[var(--ink)]">尿片与营养打卡</h3>
            <div className="flex items-center gap-3 text-[11px] text-[var(--ink-muted)]">
              <span className="inline-flex items-center gap-1">
                <span className="w-2 h-2 rounded-full bg-[#2f7565] dark:bg-[#5eb09c]" />
                尿片
              </span>
              <span className="inline-flex items-center gap-1">
                <span className="w-2 h-2 rounded-full bg-[#5e7350] dark:bg-[#7f9c6d]" />
                AD/D3
              </span>
            </div>
          </div>

          <div className="overflow-x-auto no-scrollbar">
            <div className={range === 30 ? 'min-w-[460px]' : ''}>
              <div
                className="grid gap-1.5 items-end h-32 pt-2"
                style={{ gridTemplateColumns: `repeat(${range}, minmax(0, 1fr))` }}
              >
                {series.map((day) => {
                  const barPct = Math.round((day.diaperCount / maxDiaper) * 100);
                  return (
                    <div
                      key={day.date}
                      title={`${day.date} · 尿片 ${day.diaperCount} 次 · 营养补充 ${day.hasSupplement ? '已打卡' : '未打卡'}`}
                      className="flex flex-col items-center justify-end gap-1.5 h-full"
                    >
                      <div className="w-full max-w-[28px] flex-1 flex items-end">
                        <div
                          className="w-full rounded-t-md bg-[#2f7565] dark:bg-[#5eb09c] transition-all"
                          style={{
                            height: day.diaperCount > 0 ? `${Math.max(10, barPct)}%` : '2px',
                            opacity: day.diaperCount > 0 ? 1 : 0.2,
                          }}
                        />
                      </div>
                      <span
                        className={`w-2 h-2 rounded-full shrink-0 ${
                          day.hasSupplement
                            ? 'bg-[#5e7350] dark:bg-[#7f9c6d]'
                            : 'bg-[var(--border-strong)] opacity-45'
                        }`}
                      />
                    </div>
                  );
                })}
              </div>

              <div
                className="grid gap-1.5 pt-2 text-[11px] font-mono text-[var(--ink-muted)] tabular-nums text-center"
                style={{ gridTemplateColumns: `repeat(${range}, minmax(0, 1fr))` }}
              >
                {series.map((day, idx) => {
                  const show = range === 7 || idx % 6 === 0 || idx === series.length - 1;
                  return (
                    <span key={day.date}>
                      {show ? (day.date === activeToday && range === 7 ? '今' : day.label) : ''}
                    </span>
                  );
                })}
              </div>
            </div>
          </div>
        </div>
      </section>
    </div>
  );
}
