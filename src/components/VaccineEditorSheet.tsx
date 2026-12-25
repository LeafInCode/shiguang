import { useState } from 'react';
import { Trash2, X } from 'lucide-react';
import { VaccineItem } from '../data/sandboxSeed';
import { getTodayLocalStr } from '../utils/dateLocal';
import { useDialogA11y } from '../utils/useDialogA11y';

interface VaccineEditorSheetProps {
  initial?: VaccineItem | null; // null = create custom vaccine
  onSave: (item: VaccineItem, isNew: boolean) => void;
  onDelete?: (id: string) => void;
  onClose: () => void;
}

export function VaccineEditorSheet({
  initial,
  onSave,
  onDelete,
  onClose,
}: VaccineEditorSheetProps) {
  useDialogA11y(onClose);
  const isNew = !initial;
  const [name, setName] = useState(initial?.name ?? '');
  const [dose, setDose] = useState(initial?.dose ?? '第 1 剂');
  const [monthDue, setMonthDue] = useState<number>(initial?.monthDue ?? 3);
  const [category, setCategory] = useState<'免疫规划' | '建议自费'>(
    initial?.category ?? '建议自费'
  );
  const [completed, setCompleted] = useState<boolean>(initial?.completed ?? false);
  const [completedDate, setCompletedDate] = useState<string>(
    initial?.completedDate ?? getTodayLocalStr()
  );
  const [scheduledDate, setScheduledDate] = useState<string>(initial?.scheduledDate ?? '');
  const [clinic, setClinic] = useState<string>(initial?.clinic ?? '');
  const [site, setSite] = useState<string>(initial?.site ?? '');
  const [batchNumber, setBatchNumber] = useState<string>(initial?.batchNumber ?? '');
  const [note, setNote] = useState<string>(initial?.note ?? '');
  const [error, setError] = useState('');

  function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!name.trim()) {
      setError('请填写疫苗名称');
      return;
    }
    const item: VaccineItem = {
      id: initial?.id ?? `vac-custom-${Date.now()}`,
      name: name.trim(),
      dose: dose.trim() || '第 1 剂',
      monthDue: Math.max(0, Math.min(72, Number(monthDue) || 0)),
      category,
      completed,
      completedDate: completed ? completedDate || getTodayLocalStr() : undefined,
      scheduledDate: scheduledDate || undefined,
      clinic: clinic.trim() || undefined,
      site: site.trim() || undefined,
      batchNumber: batchNumber.trim() || undefined,
      note: note.trim() || undefined,
      isCustom: initial?.isCustom ?? isNew,
    };
    onSave(item, isNew);
    onClose();
  }

  return (
    <div
      className="fixed inset-0 z-50 flex items-end sm:items-stretch sm:justify-end bg-black/35 backdrop-blur-[2px]"
      onClick={onClose}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-label={isNew ? '添加疫苗' : '编辑接种记录'}
        onClick={(e) => e.stopPropagation()}
        className="w-full sm:max-w-[440px] max-h-[92dvh] sm:max-h-none sm:h-full rounded-t-2xl sm:rounded-none bg-[var(--canvas)] border-t sm:border-t-0 sm:border-l border-[var(--border)] flex flex-col shadow-2xl overflow-hidden pb-safe sm:pb-0"
      >
        <div className="sm:hidden flex justify-center pt-2.5">
          <span className="w-9 h-1 rounded-full bg-[var(--border-strong)]" />
        </div>
        <div className="px-5 sm:px-6 py-4 sm:py-5 border-b border-[var(--border)] flex items-center justify-between">
          <div>
            <h2 className="font-serif text-xl text-[var(--ink)]">
              {isNew ? '添加疫苗计划' : '编辑接种记录'}
            </h2>
            <p className="text-xs text-[var(--ink-muted)] mt-0.5">
              修改实际接种日期、预约时间、门诊批号与反应备注
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="关闭"
            className="min-w-[40px] min-h-[40px] -mr-2 inline-flex items-center justify-center rounded-lg text-[var(--ink-muted)] hover:text-[var(--ink)] hover:bg-[var(--surface-muted)] cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="flex-1 overflow-y-auto px-5 sm:px-6 py-5 space-y-5">
          <div className="grid grid-cols-3 gap-3">
            <label className="col-span-2 space-y-1.5 text-xs">
              <span className="text-[var(--ink-secondary)]">疫苗名称</span>
              <input
                type="text"
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="如：13 价肺炎 / 五联"
                className="w-full px-3 py-2 rounded-lg bg-[var(--surface)] border border-[var(--border)] text-base sm:text-sm text-[var(--ink)] focus:outline-none focus:border-[var(--accent)]"
              />
            </label>
            <label className="space-y-1.5 text-xs">
              <span className="text-[var(--ink-secondary)]">剂次</span>
              <input
                type="text"
                value={dose}
                onChange={(e) => setDose(e.target.value)}
                placeholder="第 1 剂"
                className="w-full px-3 py-2 rounded-lg bg-[var(--surface)] border border-[var(--border)] text-base sm:text-sm text-[var(--ink)] focus:outline-none focus:border-[var(--accent)]"
              />
            </label>
          </div>

          <div className="grid grid-cols-2 gap-3">
            <label className="space-y-1.5 text-xs">
              <span className="text-[var(--ink-secondary)]">建议月龄</span>
              <input
                type="number"
                min={0}
                max={72}
                value={monthDue}
                onChange={(e) => setMonthDue(Number(e.target.value))}
                className="w-full px-3 py-2 rounded-lg bg-[var(--surface)] border border-[var(--border)] text-base sm:text-sm font-mono tabular-nums text-[var(--ink)]"
              />
            </label>
            <div className="space-y-1.5 text-xs">
              <span className="text-[var(--ink-secondary)] block">类别</span>
              <div className="grid grid-cols-2 gap-1 p-1 rounded-lg bg-[var(--surface-muted)]">
                {(['免疫规划', '建议自费'] as const).map((cat) => (
                  <button
                    key={cat}
                    type="button"
                    onClick={() => setCategory(cat)}
                    className={`py-1.5 rounded-md text-[11px] font-medium cursor-pointer ${
                      category === cat
                        ? 'bg-[var(--surface)] text-[var(--ink)] shadow-sm'
                        : 'text-[var(--ink-muted)]'
                    }`}
                  >
                    {cat === '免疫规划' ? '免费' : '自费'}
                  </button>
                ))}
              </div>
            </div>
          </div>

          <div className="rounded-xl bg-[var(--surface)] border border-[var(--border)] p-4 space-y-3.5">
            <label className="flex items-center justify-between cursor-pointer select-none">
              <span className="text-sm font-medium text-[var(--ink)]">已完成接种</span>
              <input
                type="checkbox"
                checked={completed}
                onChange={(e) => setCompleted(e.target.checked)}
                className="w-4 h-4 accent-[var(--accent)]"
              />
            </label>

            {completed ? (
              <label className="block space-y-1.5 text-xs">
                <span className="text-[var(--ink-secondary)]">实际接种日期</span>
                <input
                  type="date"
                  value={completedDate}
                  onChange={(e) => setCompletedDate(e.target.value)}
                  className="w-full px-3 py-2 rounded-lg bg-[var(--canvas)] border border-[var(--border)] text-base sm:text-sm font-mono tabular-nums text-[var(--ink)]"
                />
              </label>
            ) : (
              <label className="block space-y-1.5 text-xs">
                <span className="text-[var(--ink-secondary)]">预约接种日期（用于导出 .ics 提醒）</span>
                <input
                  type="date"
                  value={scheduledDate}
                  onChange={(e) => setScheduledDate(e.target.value)}
                  className="w-full px-3 py-2 rounded-lg bg-[var(--canvas)] border border-[var(--border)] text-base sm:text-sm font-mono tabular-nums text-[var(--ink)]"
                />
              </label>
            )}
          </div>

          <div className="grid grid-cols-2 gap-3">
            <label className="space-y-1.5 text-xs">
              <span className="text-[var(--ink-secondary)]">接种部位</span>
              <input
                type="text"
                value={site}
                onChange={(e) => setSite(e.target.value)}
                placeholder="如：左大腿外侧/口服"
                className="w-full px-3 py-2 rounded-lg bg-[var(--surface)] border border-[var(--border)] text-base sm:text-sm text-[var(--ink)]"
              />
            </label>
            <label className="space-y-1.5 text-xs">
              <span className="text-[var(--ink-secondary)]">疫苗批号</span>
              <input
                type="text"
                value={batchNumber}
                onChange={(e) => setBatchNumber(e.target.value)}
                placeholder="选填"
                className="w-full px-3 py-2 rounded-lg bg-[var(--surface)] border border-[var(--border)] text-base sm:text-sm font-mono text-[var(--ink)]"
              />
            </label>
          </div>

          <label className="block space-y-1.5 text-xs">
            <span className="text-[var(--ink-secondary)]">接种门诊</span>
            <input
              type="text"
              value={clinic}
              onChange={(e) => setClinic(e.target.value)}
              placeholder="如：社区卫生服务中心"
              className="w-full px-3 py-2 rounded-lg bg-[var(--surface)] border border-[var(--border)] text-base sm:text-sm text-[var(--ink)]"
            />
          </label>

          <label className="block space-y-1.5 text-xs">
            <span className="text-[var(--ink-secondary)]">反应与备注</span>
            <textarea
              rows={3}
              value={note}
              onChange={(e) => setNote(e.target.value)}
              placeholder="例如：留观 30 分钟无异常，当晚体温 37.1℃ 轻微嗜睡"
              className="w-full px-3 py-2 rounded-lg bg-[var(--surface)] border border-[var(--border)] text-base sm:text-sm text-[var(--ink)] resize-none"
            />
          </label>

          {error && <p className="text-xs text-[var(--danger)]">{error}</p>}

          <div className="pt-3 border-t border-[var(--border)] flex items-center justify-between gap-3">
            {!isNew && onDelete ? (
              <button
                type="button"
                onClick={() => {
                  onDelete(initial.id);
                  onClose();
                }}
                className="inline-flex items-center gap-1 text-xs text-[var(--danger)] hover:opacity-80 cursor-pointer"
              >
                <Trash2 className="w-3.5 h-3.5" />
                <span>删除该剂</span>
              </button>
            ) : (
              <span />
            )}

            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={onClose}
                className="px-4 py-2 rounded-lg text-xs font-medium text-[var(--ink-secondary)] hover:bg-[var(--surface-muted)] cursor-pointer"
              >
                取消
              </button>
              <button
                type="submit"
                className="px-5 py-2 rounded-lg bg-[var(--ink)] text-[var(--canvas)] text-xs font-medium cursor-pointer hover:opacity-90"
              >
                {isNew ? '加入清单' : '保存修改'}
              </button>
            </div>
          </div>
        </form>
      </div>
    </div>
  );
}
