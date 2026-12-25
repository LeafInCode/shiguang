import { useMemo, useState } from 'react';
import { CalendarDays, ChevronLeft, ChevronRight } from 'lucide-react';
import { CareLogItem, CareLogType } from '../data/sandboxSeed';
import { getTodayLocalStr } from '../utils/dateLocal';
import { CARE_VISUALS } from './CareTimeline';

interface DateStripCalendarProps {
  selectedDate: string; // YYYY-MM-DD
  todayStr?: string; // YYYY-MM-DD
  logs: CareLogItem[];
  onSelectDate: (date: string) => void;
}

const WEEKDAYS = ['日', '一', '二', '三', '四', '五', '六'];

function toYmd(d: Date): string {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(
    d.getDate()
  ).padStart(2, '0')}`;
}

function parseYmd(str: string): Date {
  const [y, m, d] = str.split('-').map(Number);
  return new Date(y, (m || 1) - 1, d || 1);
}

export function DateStripCalendar({
  selectedDate,
  todayStr,
  logs,
  onSelectDate,
}: DateStripCalendarProps) {
  const effectiveToday = todayStr || getTodayLocalStr();
  const [monthOpen, setMonthOpen] = useState(false);
  const [monthCursor, setMonthCursor] = useState<Date>(() => parseYmd(selectedDate));

  // Map YYYY-MM-DD -> Set of CareLogTypes for tiny color dots
  const dotsByDate = useMemo(() => {
    const map = new Map<string, Set<CareLogType>>();
    logs.forEach((l) => {
      const key = l.date || effectiveToday;
      if (!map.has(key)) map.set(key, new Set());
      map.get(key)!.add(l.type);
    });
    return map;
  }, [logs, effectiveToday]);

  // 7-day strip ending on or centered around selectedDate
  const weekDays = useMemo(() => {
    const anchor = parseYmd(selectedDate);
    const list: Date[] = [];
    for (let i = -5; i <= 1; i++) {
      const d = new Date(anchor);
      d.setDate(anchor.getDate() + i);
      list.push(d);
    }
    return list;
  }, [selectedDate]);

  // Month grid cells
  const monthGrid = useMemo(() => {
    const year = monthCursor.getFullYear();
    const month = monthCursor.getMonth();
    const firstDay = new Date(year, month, 1);
    const startWeekday = firstDay.getDay();
    const daysInMonth = new Date(year, month + 1, 0).getDate();
    const cells: (Date | null)[] = [];
    for (let i = 0; i < startWeekday; i++) cells.push(null);
    for (let d = 1; d <= daysInMonth; d++) cells.push(new Date(year, month, d));
    return cells;
  }, [monthCursor]);

  const selDateObj = parseYmd(selectedDate);
  const selLabel =
    selectedDate === effectiveToday
      ? `今天 · ${selDateObj.getMonth() + 1}月${selDateObj.getDate()}日`
      : `${selDateObj.getFullYear()}年${selDateObj.getMonth() + 1}月${selDateObj.getDate()}日`;

  function shiftSelected(deltaDays: number) {
    const d = parseYmd(selectedDate);
    d.setDate(d.getDate() + deltaDays);
    onSelectDate(toYmd(d));
    setMonthCursor(new Date(d.getFullYear(), d.getMonth(), 1));
  }

  return (
    <div className="space-y-3">
      {/* Compact bar */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => shiftSelected(-1)}
            aria-label="前一天"
            className="p-1.5 rounded-lg text-[var(--ink-muted)] hover:bg-[var(--surface-muted)] hover:text-[var(--ink)] cursor-pointer"
          >
            <ChevronLeft className="w-4 h-4" />
          </button>
          <span className="text-sm font-medium text-[var(--ink)] tabular-nums min-w-[100px] text-center">
            {selLabel}
          </span>
          <button
            type="button"
            onClick={() => shiftSelected(1)}
            aria-label="后一天"
            className="p-1.5 rounded-lg text-[var(--ink-muted)] hover:bg-[var(--surface-muted)] hover:text-[var(--ink)] cursor-pointer"
          >
            <ChevronRight className="w-4 h-4" />
          </button>
          {selectedDate !== effectiveToday && (
            <button
              type="button"
              onClick={() => onSelectDate(effectiveToday)}
              className="ml-1 px-2.5 py-1 rounded-full bg-[var(--accent-soft)] text-[var(--accent)] text-xs font-medium cursor-pointer"
            >
              回到今天
            </button>
          )}
        </div>

        <button
          type="button"
          onClick={() => {
            setMonthCursor(parseYmd(selectedDate));
            setMonthOpen((prev) => !prev);
          }}
          className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[var(--surface-muted)] text-xs font-medium text-[var(--ink-secondary)] hover:text-[var(--ink)] cursor-pointer whitespace-nowrap"
        >
          <CalendarDays className="w-3.5 h-3.5" />
          <span>{monthOpen ? '收起月历' : '展开月历'}</span>
        </button>
      </div>

      {/* 7-day strip with real 4-color record dots */}
      <div className="grid grid-cols-7 gap-1.5">
        {weekDays.map((d) => {
          const ymd = toYmd(d);
          const isSelected = ymd === selectedDate;
          const isToday = ymd === effectiveToday;
          const dots = dotsByDate.get(ymd);
          return (
            <button
              key={ymd}
              type="button"
              onClick={() => onSelectDate(ymd)}
              className={`py-2.5 px-1 rounded-xl flex flex-col items-center gap-1 transition-colors cursor-pointer ${
                isSelected
                  ? 'bg-[var(--ink)] text-[var(--canvas)]'
                  : 'bg-[var(--surface-muted)]/60 text-[var(--ink)] hover:bg-[var(--surface-muted)]'
              }`}
            >
              <span className={`text-[11px] ${isSelected ? 'opacity-75' : 'text-[var(--ink-muted)]'}`}>
                {isToday ? '今' : `周${WEEKDAYS[d.getDay()]}`}
              </span>
              <span className="font-mono text-sm font-medium tabular-nums">{d.getDate()}</span>
              <div className="flex items-center gap-0.5 h-1.5">
                {dots ? (
                  (['breast', 'formula', 'diaper', 'sleep', 'supplement', 'spitup'] as CareLogType[])
                    .filter((t) => dots.has(t))
                    .map((t) => (
                      <span
                        key={t}
                        className={`w-1.5 h-1.5 rounded-full ${
                          isSelected ? 'bg-[var(--canvas)]/90' : CARE_VISUALS[t].dotBg
                        }`}
                      />
                    ))
                ) : (
                  <span className="w-1 h-1" />
                )}
              </div>
            </button>
          );
        })}
      </div>

      {/* Expandable full month calendar */}
      {monthOpen && (
        <div className="rounded-xl border border-[var(--border)] bg-[var(--surface)] p-4 md:p-5 space-y-4">
          <div className="flex items-center justify-between">
            <button
              type="button"
              onClick={() =>
                setMonthCursor((d) => new Date(d.getFullYear(), d.getMonth() - 1, 1))
              }
              aria-label="上个月"
              className="p-1.5 rounded-lg hover:bg-[var(--surface-muted)] text-[var(--ink-secondary)] cursor-pointer"
            >
              <ChevronLeft className="w-4 h-4" />
            </button>
            <span className="font-serif text-base text-[var(--ink)] tabular-nums">
              {monthCursor.getFullYear()} 年 {monthCursor.getMonth() + 1} 月
            </span>
            <button
              type="button"
              onClick={() =>
                setMonthCursor((d) => new Date(d.getFullYear(), d.getMonth() + 1, 1))
              }
              aria-label="下个月"
              className="p-1.5 rounded-lg hover:bg-[var(--surface-muted)] text-[var(--ink-secondary)] cursor-pointer"
            >
              <ChevronRight className="w-4 h-4" />
            </button>
          </div>

          <div className="grid grid-cols-7 gap-1 text-center text-[11px] text-[var(--ink-muted)]">
            {WEEKDAYS.map((w) => (
              <span key={w} className="py-1">
                {w}
              </span>
            ))}
          </div>

          <div className="grid grid-cols-7 gap-1">
            {monthGrid.map((cell, idx) => {
              if (!cell) return <div key={`empty-${idx}`} />;
              const ymd = toYmd(cell);
              const active = ymd === selectedDate;
              const isToday = ymd === effectiveToday;
              const dots = dotsByDate.get(ymd);
              return (
                <button
                  key={ymd}
                  type="button"
                  onClick={() => {
                    onSelectDate(ymd);
                    setMonthOpen(false);
                  }}
                  className={`min-h-[42px] rounded-lg flex flex-col items-center justify-center gap-0.5 text-xs font-mono tabular-nums cursor-pointer transition-colors ${
                    active
                      ? 'bg-[var(--ink)] text-[var(--canvas)] font-semibold'
                      : isToday
                        ? 'bg-[var(--accent-soft)] text-[var(--accent)] font-semibold'
                        : 'hover:bg-[var(--surface-muted)] text-[var(--ink)]'
                  }`}
                >
                  <span>{cell.getDate()}</span>
                  <div className="flex items-center gap-0.5 h-1">
                    {dots &&
                      (['breast', 'formula', 'diaper', 'sleep', 'supplement', 'spitup'] as CareLogType[])
                        .filter((t) => dots.has(t))
                        .slice(0, 5)
                        .map((t) => (
                          <span
                            key={t}
                            className={`w-1 h-1 rounded-full ${
                              active ? 'bg-[var(--canvas)]' : CARE_VISUALS[t].dotBg
                            }`}
                          />
                        ))}
                  </div>
                </button>
              );
            })}
          </div>
        </div>
      )}
    </div>
  );
}
