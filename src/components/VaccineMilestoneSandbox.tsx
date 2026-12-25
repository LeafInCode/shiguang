import { useMemo, useState } from 'react';
import { CalendarPlus, Check, Info, Pencil, Plus } from 'lucide-react';
import { BabyProfile, calculateAgeInfo } from '../data/domainTypes';
import { MilestoneItem, VaccineItem } from '../data/sandboxSeed';
import { SolidFoodItem } from '../data/solidsData';
import { formatLocalYmd } from '../utils/dateLocal';
import { SolidsTrackerPanel } from './SolidsTrackerPanel';
import { VaccineEditorSheet } from './VaccineEditorSheet';
import { MilestoneEditorSheet } from './MilestoneEditorSheet';

interface VaccineMilestoneSandboxProps {
  profile?: BabyProfile;
  vaccines: VaccineItem[];
  milestones: MilestoneItem[];
  solids?: SolidFoodItem[];
  canWrite: boolean;
  onToggleVaccine: (id: string) => void;
  onToggleMilestone: (id: string) => void;
  onSaveVaccine?: (item: VaccineItem, isNew: boolean) => void;
  onDeleteVaccine?: (id: string) => void;
  onSaveMilestone?: (item: MilestoneItem, isNew: boolean) => void;
  onDeleteMilestone?: (id: string) => void;
  onChangeSolids?: (next: SolidFoodItem[]) => void;
}

function monthRangeMatches(rangeText: string, refMonth: number): boolean {
  const nums = rangeText.match(/\d+(?:\.\d+)?/g);
  if (!nums || nums.length === 0) return false;
  const start = Number(nums[0]);
  const end = nums.length >= 2 ? Number(nums[1]) : start + 0.9;
  return refMonth >= Math.max(0, start - 0.3) && refMonth <= end + 0.5;
}

export function VaccineMilestoneSandbox({
  profile,
  vaccines,
  milestones,
  solids,
  canWrite,
  onToggleVaccine,
  onToggleMilestone,
  onSaveVaccine,
  onDeleteVaccine,
  onSaveMilestone,
  onDeleteMilestone,
  onChangeSolids,
}: VaccineMilestoneSandboxProps) {
  const ageInfo = useMemo(() => (profile ? calculateAgeInfo(profile) : null), [profile]);
  const isPrematureCorrected = Boolean(
    profile?.isPremature && ageInfo && ageInfo.correctionDays > 0
  );
  const vaccineRefMonths = ageInfo?.actualMonths ?? null;
  const milestoneRefMonths = ageInfo
    ? isPrematureCorrected
      ? ageInfo.correctedMonths
      : ageInfo.actualMonths
    : null;
  const [vacFilter, setVacFilter] = useState<'all' | 'pending' | 'done'>('all');
  const [exportNotice, setExportNotice] = useState('');
  const [section, setSection] = useState<'vaccine' | 'solids'>('vaccine');
  const [vaccineEditor, setVaccineEditor] = useState<{ open: boolean; item: VaccineItem | null }>({
    open: false,
    item: null,
  });
  const [milestoneEditor, setMilestoneEditor] = useState<{
    open: boolean;
    item: MilestoneItem | null;
  }>({
    open: false,
    item: null,
  });

  const filteredVaccines = useMemo(() => {
    if (vacFilter === 'pending') return vaccines.filter((v) => !v.completed);
    if (vacFilter === 'done') return vaccines.filter((v) => v.completed);
    return vaccines;
  }, [vaccines, vacFilter]);

  const doneVacCount = vaccines.filter((v) => v.completed).length;
  const doneMilestoneCount = milestones.filter((m) => m.achieved).length;

  const canEditVaccines = canWrite && Boolean(onSaveVaccine);
  const canEditMilestones = canWrite && Boolean(onSaveMilestone);

  function handleExportIcs() {
    const pending = vaccines.filter((v) => !v.completed);
    if (pending.length === 0) {
      setExportNotice('所有计划内疫苗都已完成，无需导出提醒。');
      return;
    }
    const baseDate = new Date();
    const lines = [
      'BEGIN:VCALENDAR',
      'VERSION:2.0',
      'PRODID:-//Shiguang Archive//Local Privacy Vault//ZH',
    ];
    let scheduledCount = 0;
    pending.forEach((v, idx) => {
      const hasCustomDate = Boolean(v.scheduledDate && /^\d{4}-\d{2}-\d{2}$/.test(v.scheduledDate));
      if (hasCustomDate) scheduledCount += 1;
      const ymd = hasCustomDate
        ? (v.scheduledDate as string).replace(/-/g, '')
        : formatLocalYmd(new Date(baseDate.getTime() + (idx + 1) * 14 * 86400000)).replace(/-/g, '');
      const descParts = [`${v.category}`, `建议接种月龄 ${v.monthDue} 月`];
      if (v.clinic) descParts.push(`门诊：${v.clinic}`);
      if (v.note) descParts.push(`备注：${v.note}`);
      lines.push(
        'BEGIN:VEVENT',
        `UID:${v.id}@local.shiguang`,
        `DTSTART;VALUE=DATE:${ymd}`,
        `SUMMARY:宝宝疫苗提醒：${v.name}（${v.dose}）`,
        `DESCRIPTION:${descParts.join(' · ')}`,
        'END:VEVENT'
      );
    });
    lines.push('END:VCALENDAR');

    const blob = new Blob([lines.join('\r\n')], { type: 'text/calendar;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'baby-vaccine-schedule.ics';
    a.click();
    URL.revokeObjectURL(url);
    setExportNotice(
      scheduledCount > 0
        ? `已生成 ${pending.length} 条待接种提醒（其中 ${scheduledCount} 条使用你设定的预约日期）。`
        : `已生成包含 ${pending.length} 条待接种提醒的本地 .ics 日历文件。`
    );
  }

  return (
    <div className="space-y-6">
      {solids && onChangeSolids && (
        <div
          role="tablist"
          aria-label="成长记录分类"
          className="inline-flex items-center gap-1 p-1 rounded-lg bg-[var(--surface-muted)] text-xs"
        >
          <button
            type="button"
            role="tab"
            aria-selected={section === 'vaccine'}
            onClick={() => setSection('vaccine')}
            className={`px-3 py-1.5 rounded-md font-medium cursor-pointer transition-colors ${
              section === 'vaccine'
                ? 'bg-[var(--surface)] text-[var(--ink)] shadow-sm'
                : 'text-[var(--ink-muted)] hover:text-[var(--ink)]'
            }`}
          >
            疫苗与里程碑
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={section === 'solids'}
            onClick={() => setSection('solids')}
            className={`px-3 py-1.5 rounded-md font-medium cursor-pointer transition-colors ${
              section === 'solids'
                ? 'bg-[var(--surface)] text-[var(--ink)] shadow-sm'
                : 'text-[var(--ink-muted)] hover:text-[var(--ink)]'
            }`}
          >
            辅食排敏清单
          </button>
        </div>
      )}

      {section === 'solids' && solids && onChangeSolids ? (
        <SolidsTrackerPanel items={solids} onChangeItems={onChangeSolids} />
      ) : (
        <div className="space-y-5">
          {isPrematureCorrected && ageInfo && (
            <div className="flex items-start gap-2.5 px-4 py-3 rounded-xl bg-[var(--accent-soft)]/75 text-[var(--ink)] text-xs leading-relaxed">
              <Info className="w-4 h-4 text-[var(--accent)] shrink-0 mt-0.5" />
              <p>
                已启用早产纠正月龄（减{' '}
                <strong className="tabular-nums">
                  {Math.round(ageInfo.correctionDays / 7)}
                </strong>{' '}
                周）：<strong>疫苗接种</strong>仍按<strong>实际月龄 {ageInfo.actualMonths} 月</strong>正常安排；<strong>里程碑参考</strong>已切换为<strong>纠正月龄 {ageInfo.correctedMonths} 月</strong>，请放宽心态观察宝宝自己的节奏。
              </p>
            </div>
          )}

          <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 lg:gap-8 items-start">
          {/* Left: Vaccine schedule */}
          <div className="lg:col-span-7 bg-[var(--surface)] border border-[var(--border)] rounded-xl p-4 sm:p-5 md:p-6 space-y-5">
            <div className="flex flex-wrap items-start justify-between gap-3 border-b border-[var(--border)] pb-4">
              <div className="space-y-1">
                <h3 className="font-serif text-xl text-[var(--ink)]">国家免疫规划与接种清单</h3>
                <p className="text-xs text-[var(--ink-muted)] tabular-nums">
                  已完成 {doneVacCount} / {vaccines.length} 剂 · 点左侧打勾，点条目编辑日期与备注
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                {canEditVaccines && (
                  <button
                    type="button"
                    onClick={() => setVaccineEditor({ open: true, item: null })}
                    className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg bg-[var(--ink)] text-[var(--canvas)] text-xs font-medium hover:opacity-90 transition-opacity whitespace-nowrap cursor-pointer"
                  >
                    <Plus className="w-3.5 h-3.5" />
                    <span>添加疫苗</span>
                  </button>
                )}
                <button
                  type="button"
                  onClick={handleExportIcs}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-[var(--border-strong)] text-xs font-medium text-[var(--ink)] hover:bg-[var(--surface-muted)] transition-colors whitespace-nowrap cursor-pointer"
                >
                  <CalendarPlus className="w-3.5 h-3.5 text-[var(--accent)]" />
                  <span>导出 .ics</span>
                </button>
              </div>
            </div>

            {exportNotice && (
              <p className="text-xs text-[var(--accent)] bg-[var(--accent-soft)] px-3 py-2 rounded-lg">
                {exportNotice}
              </p>
            )}

            <div className="grid grid-cols-3 w-full sm:w-auto sm:inline-flex items-center gap-1 p-1 rounded-lg bg-[var(--surface-muted)]">
              {(
                [
                  { key: 'all', label: '全部' },
                  { key: 'pending', label: '待接种' },
                  { key: 'done', label: '已完成' },
                ] as const
              ).map((tab) => (
                <button
                  key={tab.key}
                  type="button"
                  onClick={() => setVacFilter(tab.key)}
                  className={`px-3 py-1.5 sm:py-1 rounded text-xs font-medium cursor-pointer transition-colors ${
                    vacFilter === tab.key
                      ? 'bg-[var(--surface)] text-[var(--ink)] shadow-sm'
                      : 'text-[var(--ink-muted)] hover:text-[var(--ink)]'
                  }`}
                >
                  {tab.label}
                </button>
              ))}
            </div>

            <div className="divide-y divide-[var(--border)]">
              {filteredVaccines.map((v) => {
                const detailParts: string[] = [];
                if (!v.completed && v.scheduledDate) detailParts.push(`预约 ${v.scheduledDate}`);
                if (v.site) detailParts.push(v.site);
                if (v.clinic) detailParts.push(v.clinic);
                if (v.batchNumber) detailParts.push(`批号 ${v.batchNumber}`);

                return (
                  <div
                    key={v.id}
                    className="group flex items-start justify-between gap-3 py-3 hover:bg-[var(--surface-muted)]/40 px-2 -mx-2 rounded-lg transition-colors"
                  >
                    <button
                      type="button"
                      disabled={!canWrite}
                      aria-label={v.completed ? `取消 ${v.name} 完成状态` : `标记 ${v.name} 已完成`}
                      onClick={() => canWrite && onToggleVaccine(v.id)}
                      className={`mt-0.5 w-5 h-5 rounded flex items-center justify-center border shrink-0 transition-colors cursor-pointer disabled:cursor-default ${
                        v.completed
                          ? 'bg-[var(--accent)] border-[var(--accent)] text-[var(--accent-ink)]'
                          : 'border-[var(--border-strong)] bg-[var(--surface)] hover:border-[var(--accent)]'
                      }`}
                    >
                      {v.completed && <Check className="w-3.5 h-3.5" />}
                    </button>

                    <button
                      type="button"
                      disabled={!canWrite}
                      onClick={() => {
                        if (!canWrite) return;
                        if (canEditVaccines) {
                          setVaccineEditor({ open: true, item: v });
                        } else {
                          onToggleVaccine(v.id);
                        }
                      }}
                      className="flex-1 min-w-0 flex items-start justify-between gap-3 text-left cursor-pointer disabled:cursor-default"
                    >
                      <div className="min-w-0 space-y-0.5">
                        <p
                          className={`text-sm font-medium ${
                            v.completed ? 'text-[var(--ink-muted)] line-through' : 'text-[var(--ink)]'
                          }`}
                        >
                          {v.name} · {v.dose}
                          {v.isCustom && (
                            <span className="ml-1.5 text-[11px] font-normal text-[var(--accent)] no-underline inline-block">
                              自定义
                            </span>
                          )}
                        </p>
                        <p className="text-xs text-[var(--ink-muted)] tabular-nums">
                          {v.monthDue === 0 ? '出生时' : `${v.monthDue} 月龄`} · {v.category}
                          {!v.completed &&
                            vaccineRefMonths !== null &&
                            v.monthDue <= vaccineRefMonths && (
                              <span className="ml-1.5 text-[var(--warn)] font-medium">
                                · 已到实际月龄
                              </span>
                            )}
                        </p>
                        {detailParts.length > 0 && (
                          <p className="text-[11px] text-[var(--ink-secondary)] tabular-nums truncate">
                            {detailParts.join(' · ')}
                          </p>
                        )}
                        {v.note && (
                          <p className="text-[11px] text-[var(--ink-muted)] line-clamp-2">
                            备注：{v.note}
                          </p>
                        )}
                      </div>

                      <div className="flex items-center gap-1.5 shrink-0 pt-0.5">
                        <span
                          className={`text-xs font-mono tabular-nums whitespace-nowrap ${
                            !v.completed && v.scheduledDate
                              ? 'text-[var(--accent)] font-medium'
                              : 'text-[var(--ink-muted)]'
                          }`}
                        >
                          {v.completed
                            ? v.completedDate || '已完成'
                            : v.scheduledDate
                              ? `约 ${v.scheduledDate.slice(5)}`
                              : '待接种'}
                        </span>
                        {canEditVaccines && (
                          <Pencil className="w-3.5 h-3.5 text-[var(--ink-muted)] opacity-60 sm:opacity-0 sm:group-hover:opacity-100 transition-opacity" />
                        )}
                      </div>
                    </button>
                  </div>
                );
              })}
            </div>
          </div>

          {/* Right: Developmental milestones */}
          <div className="lg:col-span-5 bg-[var(--surface)] border border-[var(--border)] rounded-xl p-4 sm:p-5 md:p-6 space-y-5">
            <div className="flex items-start justify-between gap-3 border-b border-[var(--border)] pb-4">
              <div className="space-y-1">
                <h3 className="font-serif text-xl text-[var(--ink)]">成长里程碑手账</h3>
                <p className="text-xs text-[var(--ink-muted)] tabular-nums">
                  已点亮 {doneMilestoneCount} / {milestones.length} 个阶段 · 点条目修改日期与小故事
                </p>
              </div>
              {canEditMilestones && (
                <button
                  type="button"
                  onClick={() => setMilestoneEditor({ open: true, item: null })}
                  className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-[var(--border-strong)] text-xs font-medium text-[var(--ink)] hover:bg-[var(--surface-muted)] transition-colors whitespace-nowrap cursor-pointer shrink-0"
                >
                  <Plus className="w-3.5 h-3.5" />
                  <span>添加</span>
                </button>
              )}
            </div>

            <div className="divide-y divide-[var(--border)]">
              {milestones.map((m) => (
                <div
                  key={m.id}
                  className="group flex items-start gap-3 py-3.5 hover:bg-[var(--surface-muted)]/40 px-2 -mx-2 rounded-lg transition-colors"
                >
                  <button
                    type="button"
                    disabled={!canWrite}
                    aria-label={m.achieved ? `取消 ${m.title} 达成状态` : `标记 ${m.title} 已达成`}
                    onClick={() => canWrite && onToggleMilestone(m.id)}
                    className={`mt-0.5 w-5 h-5 rounded-full flex items-center justify-center border shrink-0 transition-colors cursor-pointer disabled:cursor-default ${
                      m.achieved
                        ? 'bg-[var(--accent)] border-[var(--accent)] text-[var(--accent-ink)]'
                        : 'border-[var(--border-strong)] bg-[var(--surface)] hover:border-[var(--accent)]'
                    }`}
                  >
                    {m.achieved && <Check className="w-3 h-3" />}
                  </button>

                  <button
                    type="button"
                    disabled={!canWrite}
                    onClick={() => {
                      if (!canWrite) return;
                      if (canEditMilestones) {
                        setMilestoneEditor({ open: true, item: m });
                      } else {
                        onToggleMilestone(m.id);
                      }
                    }}
                    className="flex-1 min-w-0 text-left cursor-pointer disabled:cursor-default"
                  >
                    <div className="flex items-baseline justify-between gap-2">
                      <p className="text-sm font-medium text-[var(--ink)]">
                        {m.title}
                        {m.isCustom && (
                          <span className="ml-1.5 text-[11px] font-normal text-[var(--accent)]">
                            自定义
                          </span>
                        )}
                        {!m.achieved &&
                          milestoneRefMonths !== null &&
                          monthRangeMatches(m.monthRange, milestoneRefMonths) && (
                            <span className="ml-1.5 text-[11px] font-normal text-[var(--accent)]">
                              · {isPrematureCorrected ? '矫正当前阶段' : '当前参考'}
                            </span>
                          )}
                      </p>
                      <div className="flex items-center gap-1.5 shrink-0">
                        <span className="text-xs font-mono text-[var(--ink-muted)] whitespace-nowrap">
                          {m.monthRange}
                        </span>
                        {canEditMilestones && (
                          <Pencil className="w-3 h-3 text-[var(--ink-muted)] opacity-60 sm:opacity-0 sm:group-hover:opacity-100 transition-opacity" />
                        )}
                      </div>
                    </div>
                    <p className="text-xs text-[var(--ink-muted)] mt-0.5 tabular-nums">
                      {m.achieved && m.achievedDate ? `达成于 ${m.achievedDate} · ${m.hint}` : m.hint}
                    </p>
                    {m.note && (
                      <p className="text-[11px] text-[var(--ink-secondary)] mt-1 line-clamp-2">
                        「{m.note}」
                      </p>
                    )}
                  </button>
                </div>
              ))}
            </div>
          </div>
          </div>
        </div>
      )}

      {vaccineEditor.open && onSaveVaccine && (
        <VaccineEditorSheet
          initial={vaccineEditor.item}
          onSave={onSaveVaccine}
          onDelete={onDeleteVaccine}
          onClose={() => setVaccineEditor({ open: false, item: null })}
        />
      )}

      {milestoneEditor.open && onSaveMilestone && (
        <MilestoneEditorSheet
          initial={milestoneEditor.item}
          onSave={onSaveMilestone}
          onDelete={onDeleteMilestone}
          onClose={() => setMilestoneEditor({ open: false, item: null })}
        />
      )}
    </div>
  );
}

