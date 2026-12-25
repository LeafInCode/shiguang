import { useMemo, useState } from 'react';
import { Printer } from 'lucide-react';
import { BabyProfile, calculateAgeInfo } from '../data/domainTypes';
import {
  CareLogItem,
  GrowthRecord,
  MilestoneItem,
  TimelineEntry,
} from '../data/sandboxSeed';
import {
  compareTimelineEntriesDesc,
  formatEntryDateTime,
  formatMonthKey,
  formatMonthLabel,
  getTodayLocalStr,
} from '../utils/dateLocal';
import { isVideoMediaRef, SafeImage } from './SafeImage';

interface MonthlyKeepsakeViewProps {
  profile: BabyProfile;
  todayStr?: string;
  timeline: TimelineEntry[];
  careLogs: CareLogItem[];
  growthRecords: GrowthRecord[];
  milestones: MilestoneItem[];
}

export function MonthlyKeepsakeView({
  profile,
  todayStr,
  timeline,
  careLogs,
  growthRecords,
  milestones,
}: MonthlyKeepsakeViewProps) {
  const activeToday = todayStr || getTodayLocalStr();
  const currentMonthKey = formatMonthKey(activeToday);

  const monthOptions = useMemo(() => {
    const map = new Map<string, string>();
    map.set(currentMonthKey, formatMonthLabel(activeToday));
    timeline.forEach((t) => {
      const k = formatMonthKey(t.date);
      if (!map.has(k)) map.set(k, formatMonthLabel(t.date));
    });
    careLogs.forEach((c) => {
      const d = c.date || activeToday;
      const k = formatMonthKey(d);
      if (!map.has(k)) map.set(k, formatMonthLabel(d));
    });
    return Array.from(map.entries())
      .map(([key, label]) => ({ key, label }))
      .sort((a, b) => b.key.localeCompare(a.key));
  }, [timeline, careLogs, activeToday, currentMonthKey]);

  const [selectedMonth, setSelectedMonth] = useState<string>(() => {
    const firstPhotoMonth = timeline.find((t) => Boolean(t.imageUrl))?.date;
    return firstPhotoMonth ? formatMonthKey(firstPhotoMonth) : currentMonthKey;
  });

  const activeMonthKey = monthOptions.some((m) => m.key === selectedMonth)
    ? selectedMonth
    : monthOptions[0]?.key || currentMonthKey;
  const issueLabel =
    monthOptions.find((m) => m.key === activeMonthKey)?.label || formatMonthLabel(activeToday);

  const ageInfo = useMemo(() => calculateAgeInfo(profile), [profile]);
  const issueNum = Math.max(1, Math.floor(ageInfo.actualMonths));

  const featuredPhotos = useMemo(() => {
    const inMonth = timeline.filter(
      (t) =>
        Boolean(t.imageUrl) &&
        !isVideoMediaRef(t.imageUrl, t.mediaType) &&
        formatMonthKey(t.date) === activeMonthKey
    );
    return [...inMonth].sort(compareTimelineEntriesDesc).slice(0, 5);
  }, [timeline, activeMonthKey]);

  const monthCareLogs = useMemo(
    () => careLogs.filter((c) => formatMonthKey(c.date || activeToday) === activeMonthKey),
    [careLogs, activeMonthKey, activeToday]
  );

  const todayCareLogs = useMemo(
    () => careLogs.filter((c) => (c.date || activeToday) === activeToday),
    [careLogs, activeToday]
  );

  const achievedMilestones = useMemo(() => {
    const inMonth = milestones.filter(
      (m) => m.achieved && m.achievedDate && formatMonthKey(m.achievedDate) === activeMonthKey
    );
    return inMonth.length > 0 ? inMonth : milestones.filter((m) => m.achieved);
  }, [milestones, activeMonthKey]);

  const isCurrentMonth = activeMonthKey === currentMonthKey;
  const statLogs = isCurrentMonth ? todayCareLogs : monthCareLogs;

  const totalFormula = statLogs
    .filter((c) => c.type === 'formula')
    .reduce((acc, c) => acc + (c.valueNum ?? 0), 0);
  const totalSleepHrs = (
    statLogs
      .filter((c) => c.type === 'sleep')
      .reduce((acc, c) => acc + (c.valueNum ?? 0), 0) / 60
  ).toFixed(1);

  const latestWeight = [...growthRecords]
    .filter((g) => typeof g.weight === 'number')
    .sort((a, b) => b.month - a.month)[0];
  const latestHeight = [...growthRecords]
    .filter((g) => typeof g.height === 'number')
    .sort((a, b) => b.month - a.month)[0];

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 no-print">
        <div className="space-y-2">
          <p className="text-sm text-[var(--ink-secondary)]">
            按月自动汇聚精选照片、体格数据与点亮的里程碑，可随时打印或存为 PDF 纪念。
          </p>
          {monthOptions.length > 1 && (
            <div className="flex flex-wrap items-center gap-1.5" role="tablist" aria-label="选择月刊月份">
              {monthOptions.map((m) => (
                <button
                  key={m.key}
                  type="button"
                  role="tab"
                  aria-selected={activeMonthKey === m.key}
                  onClick={() => setSelectedMonth(m.key)}
                  className={`px-3 py-1 rounded-full text-xs cursor-pointer transition-colors whitespace-nowrap ${
                    activeMonthKey === m.key
                      ? 'bg-[var(--ink)] text-[var(--canvas)] font-medium'
                      : 'bg-[var(--surface-muted)] text-[var(--ink-secondary)] hover:text-[var(--ink)]'
                  }`}
                >
                  {m.label}
                </button>
              ))}
            </div>
          )}
        </div>
        <button
          type="button"
          onClick={() => window.print()}
          className="inline-flex items-center gap-2 px-4 py-2 rounded-lg bg-[var(--accent)] text-[var(--accent-ink)] text-xs font-medium hover:bg-[var(--accent-hover)] transition-colors whitespace-nowrap shrink-0 self-start sm:self-auto cursor-pointer"
        >
          <Printer className="w-3.5 h-3.5" />
          <span>打印 / 另存为 PDF 月刊</span>
        </button>
      </div>

      {/* Printable editorial keepsake magazine sheet */}
      <article className="print-keepsake bg-[var(--surface)] border border-[var(--border)] rounded-xl p-5 sm:p-8 md:p-12 space-y-8 sm:space-y-10 max-w-[920px] mx-auto">
        <header className="text-center space-y-3 border-b border-[var(--border)] pb-6 sm:pb-8">
          <p className="text-xs text-[var(--ink-muted)] tracking-widest">
            拾光家庭刊物 · 第 {issueNum} 期 · {issueLabel}
          </p>
          <h3 className="font-serif text-2xl sm:text-3xl md:text-5xl text-[var(--ink)] tracking-tight">
            {profile.nickname}的成长月刊
          </h3>
          <p className="text-sm text-[var(--ink-secondary)] tabular-nums">
            出生 {ageInfo.actualDays} 天
            {profile.isPremature && ageInfo.correctionDays > 0
              ? ` · 纠正月龄 ${ageInfo.correctedMonths} 个月`
              : ` · 约 ${ageInfo.actualMonths} 个月`}
            {' '}· 私密本地排印
          </p>
        </header>

        {/* Quiet 4-metric monthly snapshot */}
        <div className="grid grid-cols-2 md:grid-cols-4 gap-6 text-center py-2">
          <div>
            <p className="text-xs text-[var(--ink-muted)]">最新体重</p>
            <p className="font-serif text-2xl md:text-3xl text-[var(--ink)] tabular-nums mt-1">
              {latestWeight?.weight ?? '--'}{' '}
              <span className="text-xs font-sans text-[var(--ink-muted)]">kg</span>
            </p>
          </div>
          <div>
            <p className="text-xs text-[var(--ink-muted)]">最新身高</p>
            <p className="font-serif text-2xl md:text-3xl text-[var(--ink)] tabular-nums mt-1">
              {latestHeight?.height ?? '--'}{' '}
              <span className="text-xs font-sans text-[var(--ink-muted)]">cm</span>
            </p>
          </div>
          <div>
            <p className="text-xs text-[var(--ink-muted)]">
              {isCurrentMonth ? '今日记录配方奶' : '本月累计配方奶'}
            </p>
            <p className="font-serif text-2xl md:text-3xl text-[var(--ink)] tabular-nums mt-1">
              {totalFormula}{' '}
              <span className="text-xs font-sans text-[var(--ink-muted)]">ml</span>
            </p>
          </div>
          <div>
            <p className="text-xs text-[var(--ink-muted)]">
              {isCurrentMonth ? '今日记录睡眠' : '本月累计睡眠'}
            </p>
            <p className="font-serif text-2xl md:text-3xl text-[var(--ink)] tabular-nums mt-1">
              {totalSleepHrs}{' '}
              <span className="text-xs font-sans text-[var(--ink-muted)]">小时</span>
            </p>
          </div>
        </div>

        {/* Curated photo essay */}
        {featuredPhotos.length === 0 ? (
          <div className="rounded-lg border border-dashed border-[var(--border-strong)] py-10 text-center text-sm text-[var(--ink-muted)]">
            {issueLabel} 还没有上传照片瞬影，拍一张即可自动排进本月画册。
          </div>
        ) : (
          <div className="space-y-8">
            <figure className="space-y-3">
              <div className="aspect-[16/10] rounded-lg overflow-hidden bg-[var(--surface-muted)]">
                <SafeImage
                  src={featuredPhotos[0].imageUrl}
                  alt={featuredPhotos[0].imageAlt || featuredPhotos[0].title}
                  className="w-full h-full object-cover"
                  fallbackTitle={featuredPhotos[0].title}
                />
              </div>
              <figcaption className="flex flex-col sm:flex-row sm:items-baseline justify-between gap-2 pt-1">
                <p className="font-serif text-lg text-[var(--ink)]">
                  {featuredPhotos[0].title}
                </p>
                <p className="text-xs font-mono text-[var(--ink-muted)] tabular-nums">
                  {formatEntryDateTime(featuredPhotos[0].date, featuredPhotos[0].time)} · {featuredPhotos[0].ageTag}
                </p>
              </figcaption>
              <p className="text-sm leading-relaxed text-[var(--ink-secondary)] max-w-2xl">
                {featuredPhotos[0].note}
              </p>
            </figure>

            {featuredPhotos.length > 1 && (
              <div className="grid grid-cols-1 md:grid-cols-2 gap-6 pt-2">
                {featuredPhotos.slice(1).map((item) => (
                  <figure key={item.id} className="space-y-2.5">
                    <div className="aspect-[4/3] rounded-lg overflow-hidden bg-[var(--surface-muted)]">
                      <SafeImage
                        src={item.imageUrl}
                        alt={item.imageAlt || item.title}
                        className="w-full h-full object-cover"
                        fallbackTitle={item.title}
                      />
                    </div>
                    <figcaption className="space-y-1">
                      <p className="font-serif text-base text-[var(--ink)]">{item.title}</p>
                      <p className="text-xs text-[var(--ink-muted)] tabular-nums">
                        {formatEntryDateTime(item.date, item.time)} · {item.ageTag}
                      </p>
                      <p className="text-xs leading-relaxed text-[var(--ink-secondary)]">
                        {item.note}
                      </p>
                    </figcaption>
                  </figure>
                ))}
              </div>
            )}
          </div>
        )}

        {/* Achieved milestones footer essay */}
        <div className="border-t border-[var(--border)] pt-8 grid grid-cols-1 md:grid-cols-12 gap-6">
          <div className="md:col-span-4">
            <h4 className="font-serif text-lg text-[var(--ink)]">点亮的成长时刻</h4>
            <p className="text-xs text-[var(--ink-muted)] mt-1">
              共展示 {achievedMilestones.length} 个成长里程碑
            </p>
          </div>
          <div className="md:col-span-8 space-y-2.5">
            {achievedMilestones.length === 0 ? (
              <p className="text-sm text-[var(--ink-muted)]">等待第一枚小勋章被点亮。</p>
            ) : (
              achievedMilestones.map((m) => (
                <div
                  key={m.id}
                  className="flex items-baseline justify-between gap-4 pb-2 border-b border-[var(--border)]/60 text-sm"
                >
                  <span className="text-[var(--ink)]">{m.title}</span>
                  <span className="text-xs font-mono text-[var(--ink-muted)] tabular-nums shrink-0">
                    {m.achievedDate || m.monthRange}
                  </span>
                </div>
              ))
            )}
          </div>
        </div>
      </article>
    </div>
  );
}
