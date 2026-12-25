import { useState } from 'react';
import { Trash2, X } from 'lucide-react';
import { MilestoneItem } from '../data/sandboxSeed';
import { getTodayLocalStr } from '../utils/dateLocal';
import { useDialogA11y } from '../utils/useDialogA11y';

interface MilestoneEditorSheetProps {
  initial?: MilestoneItem | null; // null = create custom milestone
  onSave: (item: MilestoneItem, isNew: boolean) => void;
  onDelete?: (id: string) => void;
  onClose: () => void;
}

export function MilestoneEditorSheet({
  initial,
  onSave,
  onDelete,
  onClose,
}: MilestoneEditorSheetProps) {
  useDialogA11y(onClose);
  const isNew = !initial;
  const [title, setTitle] = useState(initial?.title ?? '');
  const [monthRange, setMonthRange] = useState(initial?.monthRange ?? '3–4 月');
  const [hint, setHint] = useState(initial?.hint ?? '');
  const [achieved, setAchieved] = useState<boolean>(initial?.achieved ?? true);
  const [achievedDate, setAchievedDate] = useState<string>(
    initial?.achievedDate ?? getTodayLocalStr()
  );
  const [note, setNote] = useState<string>(initial?.note ?? '');
  const [error, setError] = useState('');

  function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!title.trim()) {
      setError('请填写里程碑标题');
      return;
    }
    const item: MilestoneItem = {
      id: initial?.id ?? `ms-custom-${Date.now()}`,
      title: title.trim(),
      monthRange: monthRange.trim() || '日常',
      hint: hint.trim() || '珍贵的第一次',
      achieved,
      achievedDate: achieved ? achievedDate || getTodayLocalStr() : undefined,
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
        aria-label={isNew ? '添加成长里程碑' : '编辑成长里程碑'}
        onClick={(e) => e.stopPropagation()}
        className="w-full sm:max-w-[420px] max-h-[92dvh] sm:max-h-none sm:h-full rounded-t-2xl sm:rounded-none bg-[var(--canvas)] border-t sm:border-t-0 sm:border-l border-[var(--border)] flex flex-col shadow-2xl overflow-hidden pb-safe sm:pb-0"
      >
        <div className="sm:hidden flex justify-center pt-2.5">
          <span className="w-9 h-1 rounded-full bg-[var(--border-strong)]" />
        </div>
        <div className="px-5 sm:px-6 py-4 sm:py-5 border-b border-[var(--border)] flex items-center justify-between">
          <div>
            <h2 className="font-serif text-xl text-[var(--ink)]">
              {isNew ? '新增成长里程碑' : '编辑里程碑'}
            </h2>
            <p className="text-xs text-[var(--ink-muted)] mt-0.5">
              补填真实达成日期，写下一句当时的画面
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
          <label className="block space-y-1.5 text-xs">
            <span className="text-[var(--ink-secondary)]">里程碑名称</span>
            <input
              type="text"
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder="如：第一次叫爸爸/妈妈"
              className="w-full px-3 py-2 rounded-lg bg-[var(--surface)] border border-[var(--border)] text-base sm:text-sm text-[var(--ink)]"
            />
          </label>

          <div className="grid grid-cols-2 gap-3">
            <label className="space-y-1.5 text-xs">
              <span className="text-[var(--ink-secondary)]">参考月龄</span>
              <input
                type="text"
                value={monthRange}
                onChange={(e) => setMonthRange(e.target.value)}
                placeholder="如：3–4 月"
                className="w-full px-3 py-2 rounded-lg bg-[var(--surface)] border border-[var(--border)] text-base sm:text-sm text-[var(--ink)]"
              />
            </label>
            <label className="flex items-center justify-between pt-6 px-3 rounded-lg bg-[var(--surface)] border border-[var(--border)] text-xs cursor-pointer">
              <span className="text-[var(--ink)] font-medium">已达成</span>
              <input
                type="checkbox"
                checked={achieved}
                onChange={(e) => setAchieved(e.target.checked)}
                className="w-4 h-4 accent-[var(--accent)]"
              />
            </label>
          </div>

          {achieved && (
            <label className="block space-y-1.5 text-xs">
              <span className="text-[var(--ink-secondary)]">达成日期</span>
              <input
                type="date"
                value={achievedDate}
                onChange={(e) => setAchievedDate(e.target.value)}
                className="w-full px-3 py-2 rounded-lg bg-[var(--surface)] border border-[var(--border)] text-base sm:text-sm font-mono tabular-nums text-[var(--ink)]"
              />
            </label>
          )}

          <label className="block space-y-1.5 text-xs">
            <span className="text-[var(--ink-secondary)]">阶段提示（选填）</span>
            <input
              type="text"
              value={hint}
              onChange={(e) => setHint(e.target.value)}
              placeholder="简短描述这个小本领"
              className="w-full px-3 py-2 rounded-lg bg-[var(--surface)] border border-[var(--border)] text-base sm:text-sm text-[var(--ink)]"
            />
          </label>

          <label className="block space-y-1.5 text-xs">
            <span className="text-[var(--ink-secondary)]">当时的小故事（选填）</span>
            <textarea
              rows={3}
              value={note}
              onChange={(e) => setNote(e.target.value)}
              placeholder="比如：早上换尿片时突然自己翻过去了，笑得停不下来"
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
                <span>删除</span>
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
                {isNew ? '添加' : '保存修改'}
              </button>
            </div>
          </div>
        </form>
      </div>
    </div>
  );
}
