import { useMemo, useState } from 'react';
import { Baby, Droplets, Heart, Moon, PencilLine, Pill, Plus, Trash2, Wind } from 'lucide-react';
import { CareLogItem, CareLogType } from '../data/sandboxSeed';

export const CARE_VISUALS: Record<
  CareLogType,
  {
    label: string;
    icon: typeof Heart;
    // Domain-native muted pigments (readable in both warm-paper light and charcoal night mode)
    dotBg: string;
    softBg: string;
    textColor: string;
  }
> = {
  breast: {
    label: '亲喂',
    icon: Heart,
    dotBg: 'bg-[#b85d5d] dark:bg-[#d98585]',
    softBg: 'bg-[#f8ecec] dark:bg-[#312121]',
    textColor: 'text-[#8c3d3d] dark:text-[#eab0b0]',
  },
  formula: {
    label: '配方奶',
    icon: Droplets,
    dotBg: 'bg-[#c28329] dark:bg-[#e0ab58]',
    softBg: 'bg-[#f7efe1] dark:bg-[#302719]',
    textColor: 'text-[#8f5c14] dark:text-[#ecc37c]',
  },
  diaper: {
    label: '换尿片',
    icon: Baby,
    dotBg: 'bg-[#2f7565] dark:bg-[#5eb09c]',
    softBg: 'bg-[#e6f1ee] dark:bg-[#1a2c27]',
    textColor: 'text-[#21574b] dark:text-[#8fd0bf]',
  },
  sleep: {
    label: '睡眠',
    icon: Moon,
    dotBg: 'bg-[#4d6294] dark:bg-[#8aa0d4]',
    softBg: 'bg-[#eaeef7] dark:bg-[#1e2433]',
    textColor: 'text-[#35466d] dark:text-[#b2c3eb]',
  },
  supplement: {
    label: '营养',
    icon: Pill,
    dotBg: 'bg-[#5e7350] dark:bg-[#7f9c6d]',
    softBg: 'bg-[#eef2ea] dark:bg-[#232b1e]',
    textColor: 'text-[#44563a] dark:text-[#b4c8a6]',
  },
  spitup: {
    label: '吐奶/拍嗝',
    icon: Wind,
    dotBg: 'bg-[#7c6354] dark:bg-[#b69986]',
    softBg: 'bg-[#f2ece8] dark:bg-[#2a231f]',
    textColor: 'text-[#614b3e] dark:text-[#d8c0b1]',
  },
};

function parseMinutes(hhmm: string): number {
  const [hStr, mStr] = hhmm.split(':');
  const h = Number(hStr);
  const m = Number(mStr);
  if (Number.isNaN(h) || Number.isNaN(m)) return 0;
  return h * 60 + m;
}

function formatInterval(diffMins: number): string {
  if (diffMins < 0) return '';
  if (diffMins < 60) return `间隔 ${diffMins} 分钟`;
  const h = Math.floor(diffMins / 60);
  const m = diffMins % 60;
  return m > 0 ? `间隔 ${h} 小时 ${m} 分` : `间隔 ${h} 小时`;
}

interface CareTimelineProps {
  logs: CareLogItem[];
  canDelete: boolean;
  onDeleteLog: (id: string) => void;
  onEditLog?: (item: CareLogItem) => void;
  onBackfill?: () => void;
}

export function CareTimeline({
  logs,
  canDelete,
  onDeleteLog,
  onEditLog,
  onBackfill,
}: CareTimelineProps) {
  const [filter, setFilter] = useState<'all' | CareLogType>('all');

  const sortedAll = useMemo(
    () => [...logs].sort((a, b) => parseMinutes(b.timestamp) - parseMinutes(a.timestamp)),
    [logs]
  );

  const visibleLogs = useMemo(() => {
    if (filter === 'all') return sortedAll;
    return sortedAll.filter((l) => l.type === filter);
  }, [sortedAll, filter]);

  const counts = useMemo(
    () => ({
      all: logs.length,
      breast: logs.filter((l) => l.type === 'breast').length,
      formula: logs.filter((l) => l.type === 'formula').length,
      diaper: logs.filter((l) => l.type === 'diaper').length,
      sleep: logs.filter((l) => l.type === 'sleep').length,
      supplement: logs.filter((l) => l.type === 'supplement').length,
      spitup: logs.filter((l) => l.type === 'spitup').length,
    }),
    [logs]
  );

  const avgInterval = useMemo(() => {
    if (filter === 'all' || visibleLogs.length < 2) return '';
    let sum = 0;
    let pairs = 0;
    for (let i = 0; i < visibleLogs.length - 1; i++) {
      const diff = parseMinutes(visibleLogs[i].timestamp) - parseMinutes(visibleLogs[i + 1].timestamp);
      if (diff > 0) {
        sum += diff;
        pairs += 1;
      }
    }
    if (pairs === 0) return '';
    return `平均${formatInterval(Math.round(sum / pairs))}`;
  }, [filter, visibleLogs]);

  return (
    <section className="space-y-7">
      {/* Header + 4-color category switcher (one line OR single type) */}
      <div className="flex flex-col md:flex-row md:items-end justify-between gap-4">
        <div className="space-y-1">
          <div className="flex items-baseline gap-3 flex-wrap">
            <h2 className="font-serif text-2xl text-[var(--ink)]">24 小时照护时间线</h2>
            {avgInterval && (
              <span className="text-xs font-mono text-[var(--ink-muted)] tabular-nums">
                {avgInterval}
              </span>
            )}
            {onBackfill && (
              <button
                type="button"
                onClick={onBackfill}
                className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-[var(--surface-muted)] text-xs font-medium text-[var(--ink)] hover:opacity-80 cursor-pointer whitespace-nowrap"
              >
                <Plus className="w-3 h-3" />
                <span>补记</span>
              </button>
            )}
          </div>
          <p className="text-xs text-[var(--ink-muted)]">
            按颜色区分记录类型 · 点击任意一条可编辑时间或补充备注
          </p>
        </div>

        <div
          className="flex flex-wrap items-center gap-1.5"
          role="tablist"
          aria-label="筛选照护时间线"
        >
          <button
            type="button"
            role="tab"
            aria-selected={filter === 'all'}
            onClick={() => setFilter('all')}
            className={`px-3 py-1.5 rounded-full text-xs font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
              filter === 'all'
                ? 'bg-[var(--ink)] text-[var(--canvas)]'
                : 'bg-[var(--surface-muted)] text-[var(--ink-secondary)] hover:text-[var(--ink)]'
            }`}
          >
            全部 {counts.all}
          </button>

          {(['breast', 'formula', 'diaper', 'sleep', 'supplement', 'spitup'] as CareLogType[]).map((type) => {
            const v = CARE_VISUALS[type];
            const Icon = v.icon;
            const active = filter === type;
            return (
              <button
                key={type}
                type="button"
                role="tab"
                aria-selected={active}
                onClick={() => setFilter(type)}
                className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full text-xs font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                  active
                    ? `${v.dotBg} text-white`
                    : `${v.softBg} ${v.textColor} hover:opacity-85`
                }`}
              >
                <Icon className="w-3 h-3" />
                <span>{v.label}</span>
                <span className="font-mono tabular-nums opacity-80">{counts[type]}</span>
              </button>
            );
          })}
        </div>
      </div>

      {/* 24-Hour Horizontal Rhythm Strip (00:00 -> 24:00) — exact inner track alignment */}
      <div className="space-y-2">
        <div className="h-9 rounded-lg bg-[var(--surface-muted)]/80 px-3 flex items-center">
          <div className="relative w-full h-full flex items-center">
            {/* Subtle axis baseline */}
            <div className="absolute inset-x-0 top-1/2 -translate-y-1/2 h-px bg-[var(--border-strong)]" />
            {/* Hourly ticks */}
            {[0, 6, 12, 18, 24].map((h) => (
              <div
                key={h}
                className="absolute top-2 bottom-2 w-px bg-[var(--border)] -translate-x-1/2"
                style={{ left: `${(h / 24) * 100}%` }}
              />
            ))}
            {/* Event markers */}
            {visibleLogs.map((log) => {
              const mins = parseMinutes(log.timestamp);
              const pct = Math.min(99, Math.max(1, (mins / 1440) * 100));
              const v = CARE_VISUALS[log.type];
              const Icon = v.icon;
              return (
                <button
                  key={log.id}
                  type="button"
                  onClick={() => onEditLog?.(log)}
                  title={`${log.timestamp} · ${log.summary}`}
                  aria-label={`${log.timestamp} ${log.summary}`}
                  style={{ left: `${pct}%` }}
                  className={`absolute top-1/2 -translate-x-1/2 -translate-y-1/2 w-5 h-5 rounded-full ${v.dotBg} text-white flex items-center justify-center shadow-sm ring-2 ring-[var(--canvas)] transition-transform hover:scale-125 cursor-pointer`}
                >
                  <Icon className="w-2.5 h-2.5" />
                </button>
              );
            })}
          </div>
        </div>
        <div className="flex justify-between text-[11px] font-mono text-[var(--ink-muted)] tabular-nums px-1">
          <span>00:00</span>
          <span>06:00</span>
          <span>12:00</span>
          <span>18:00</span>
          <span>24:00</span>
        </div>
      </div>

      {/* Vertical Chronological Spine with 4-color icon nodes */}
      {visibleLogs.length === 0 ? (
        <p className="text-sm text-[var(--ink-muted)] py-10 text-center">
          当前筛选下暂无记录。
        </p>
      ) : (
        <div className="relative pl-12 md:pl-24">
          {/* Continuous vertical spine line */}
          <div
            aria-hidden="true"
            className="absolute left-[19px] md:left-[67px] top-3 bottom-3 w-[1.5px] bg-[var(--border-strong)]"
          />

          <ul className="space-y-1">
            {visibleLogs.map((log, idx) => {
              const v = CARE_VISUALS[log.type];
              const Icon = v.icon;
              const prevLog = visibleLogs[idx + 1];
              const diffMins = prevLog
                ? parseMinutes(log.timestamp) - parseMinutes(prevLog.timestamp)
                : -1;
              const showInterval = filter !== 'all' && diffMins > 0;

              return (
                <li key={log.id} className="group relative py-3">
                  {/* Left HH:MM timestamp (desktop) */}
                  <span className="hidden md:block absolute -left-24 top-4 w-12 text-right font-mono text-xs text-[var(--ink-muted)] tabular-nums">
                    {log.timestamp}
                  </span>

                  {/* Colored icon node sitting directly on the spine */}
                  <span
                    className={`absolute -left-12 md:-left-[41px] top-3 w-8 h-8 rounded-full ${v.dotBg} text-white flex items-center justify-center ring-4 ring-[var(--canvas)] shrink-0`}
                    aria-hidden="true"
                  >
                    <Icon className="w-4 h-4" />
                  </span>

                  <div className="flex items-start justify-between gap-4 pl-2">
                    <button
                      type="button"
                      onClick={() => onEditLog?.(log)}
                      className={`min-w-0 space-y-0.5 text-left flex-1 ${
                        onEditLog ? 'cursor-pointer' : 'cursor-default'
                      }`}
                    >
                      <div className="flex flex-wrap items-baseline gap-2.5">
                        <span className="md:hidden font-mono text-xs text-[var(--ink-muted)] tabular-nums">
                          {log.timestamp}
                          {log.endTimestamp
                            ? `–${log.endDate && log.endDate !== log.date ? '次日 ' : ''}${log.endTimestamp}`
                            : ''}
                        </span>
                        <span className="text-[15px] font-medium text-[var(--ink)] group-hover:underline underline-offset-4 decoration-[var(--border-strong)]">
                          {log.summary}
                        </span>
                        {log.endTimestamp && (
                          <span className="hidden md:inline font-mono text-[11px] text-[var(--ink-muted)] tabular-nums">
                            {log.timestamp}–{log.endDate && log.endDate !== log.date ? '次日 ' : ''}
                            {log.endTimestamp}
                          </span>
                        )}
                        <span className={`text-xs font-medium ${v.textColor}`}>
                          {v.label}
                        </span>
                      </div>
                      <p className="text-xs text-[var(--ink-muted)]">
                        {log.detail}
                        {log.caregiver && (
                          <span className="ml-2 text-[var(--ink-secondary)]">· {log.caregiver}</span>
                        )}
                        {showInterval && (
                          <span className="ml-2 font-mono tabular-nums text-[var(--ink-secondary)]">
                            · 距上次{formatInterval(diffMins)}
                          </span>
                        )}
                      </p>
                      {(log.stoolColor === '偏白/灰' ||
                        log.stoolColor === '带血丝' ||
                        log.spitupKind === '喷射性吐奶') && (
                        <p className="text-[11px] text-[var(--danger)] pt-0.5">
                          {log.spitupKind === '喷射性吐奶'
                            ? '提示：喷射性吐奶若反复出现，建议及时就医评估'
                            : '提示：异常便色建议拍照留存并及时咨询儿科医生'}
                        </p>
                      )}
                      {log.note && (
                        <p className="text-xs text-[var(--ink-secondary)] pt-0.5 leading-relaxed">
                          备注：{log.note}
                        </p>
                      )}
                    </button>

                    <div className="flex items-center gap-0.5 shrink-0">
                      {onEditLog && (
                        <button
                          type="button"
                          onClick={() => onEditLog(log)}
                          aria-label={`编辑 ${log.summary}`}
                          className="min-w-[40px] min-h-[40px] sm:min-w-[34px] sm:min-h-[34px] inline-flex items-center justify-center rounded-lg text-[var(--ink-muted)] hover:text-[var(--ink)] hover:bg-[var(--surface-muted)] transition-colors cursor-pointer opacity-60 sm:opacity-0 sm:group-hover:opacity-100 sm:focus:opacity-100"
                        >
                          <PencilLine className="w-3.5 h-3.5" />
                        </button>
                      )}
                      {canDelete && (
                        <button
                          type="button"
                          onClick={() => onDeleteLog(log.id)}
                          aria-label={`删除 ${log.summary}`}
                          className="min-w-[40px] min-h-[40px] sm:min-w-[34px] sm:min-h-[34px] inline-flex items-center justify-center rounded-lg text-[var(--ink-muted)] hover:text-[var(--danger)] hover:bg-[var(--surface-muted)] transition-colors cursor-pointer opacity-55 sm:opacity-0 sm:group-hover:opacity-100 sm:focus:opacity-100"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      )}
                    </div>
                  </div>
                </li>
              );
            })}
          </ul>
        </div>
      )}
    </section>
  );
}
