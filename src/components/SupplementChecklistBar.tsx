import { useState } from 'react';
import { Check, Pill, Plus, Settings2, Trash2, X } from 'lucide-react';
import { CareLogItem, SupplementItem } from '../data/sandboxSeed';

interface SupplementChecklistBarProps {
  selectedDate: string;
  supplements: SupplementItem[];
  dayLogs: CareLogItem[];
  onToggleSupplement: (item: SupplementItem, checked: boolean) => void;
  onSaveSupplements: (next: SupplementItem[]) => void;
}

export function SupplementChecklistBar({
  selectedDate,
  supplements,
  dayLogs,
  onToggleSupplement,
  onSaveSupplements,
}: SupplementChecklistBarProps) {
  const [managing, setManaging] = useState(false);
  const [newName, setNewName] = useState('');
  const [newDose, setNewDose] = useState('1 粒');

  function findLog(supId: string) {
    return dayLogs.find((l) => l.type === 'supplement' && l.supplementId === supId);
  }

  function handleAdd(e: React.FormEvent) {
    e.preventDefault();
    const name = newName.trim();
    if (!name) return;
    const item: SupplementItem = {
      id: `sup-${Date.now()}`,
      name,
      dose: newDose.trim() || '1 次',
    };
    onSaveSupplements([...supplements, item]);
    setNewName('');
    setNewDose('1 粒');
  }

  function handleRemove(id: string) {
    onSaveSupplements(supplements.filter((s) => s.id !== id));
  }

  const completedCount = supplements.filter((s) => Boolean(findLog(s.id))).length;

  return (
    <div className="space-y-2.5">
      <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2 py-2.5 px-3.5 rounded-xl bg-[var(--surface-muted)]/60">
        <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
          <span className="inline-flex items-center gap-1.5 text-xs font-medium text-[var(--ink-secondary)] whitespace-nowrap">
            <Pill className="w-3.5 h-3.5 text-[#5e7350] dark:text-[#9ab388]" />
            <span>营养补充</span>
            <span className="font-mono text-[11px] text-[var(--ink-muted)] tabular-nums">
              {completedCount}/{supplements.length}
            </span>
          </span>

          <div className="flex flex-wrap items-center gap-2">
            {supplements.length === 0 ? (
              <span className="text-xs text-[var(--ink-muted)]">暂未配置补剂，点击右侧添加</span>
            ) : (
              supplements.map((item) => {
                const log = findLog(item.id);
                const done = Boolean(log);
                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => onToggleSupplement(item, !done)}
                    title={
                      done
                        ? `${selectedDate} ${log?.timestamp} 已打卡，再次点击可取消`
                        : `点击记录「${item.name} · ${item.dose}」`
                    }
                    className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-xs transition-colors cursor-pointer whitespace-nowrap ${
                      done
                        ? 'bg-[#5e7350] dark:bg-[#7f9c6d] text-white'
                        : 'bg-[var(--surface)] text-[var(--ink)] hover:bg-[#eef2ea] dark:hover:bg-[#232b1e]'
                    }`}
                  >
                    <span
                      className={`w-3.5 h-3.5 rounded-full flex items-center justify-center shrink-0 ${
                        done
                          ? 'bg-white/25'
                          : 'border border-[var(--border-strong)]'
                      }`}
                    >
                      {done && <Check className="w-2.5 h-2.5" />}
                    </span>
                    <span className="font-medium">{item.name}</span>
                    <span className={`font-mono text-[11px] tabular-nums ${done ? 'opacity-85' : 'text-[var(--ink-muted)]'}`}>
                      {done && log ? log.timestamp : item.dose}
                    </span>
                  </button>
                );
              })
            )}
          </div>
        </div>

        <button
          type="button"
          onClick={() => setManaging((prev) => !prev)}
          className="inline-flex items-center gap-1 text-xs text-[var(--ink-muted)] hover:text-[var(--ink)] cursor-pointer whitespace-nowrap"
        >
          {managing ? (
            <>
              <X className="w-3.5 h-3.5" />
              <span>完成</span>
            </>
          ) : (
            <>
              <Settings2 className="w-3 h-3" />
              <span>管理</span>
            </>
          )}
        </button>
      </div>

      {managing && (
        <div className="rounded-xl border border-[var(--border)] bg-[var(--surface)] p-4 space-y-3">
          <div className="space-y-1.5">
            <p className="text-xs font-medium text-[var(--ink)]">自定义每日营养补剂清单</p>
            <p className="text-[11px] text-[var(--ink-muted)]">
              例如维生素 AD、D3、乳铁蛋白、益生菌等；打卡后会同步写入当日时间线。
            </p>
          </div>

          {supplements.length > 0 && (
            <ul className="divide-y divide-[var(--border)]">
              {supplements.map((item) => (
                <li key={item.id} className="flex items-center justify-between gap-3 py-2 text-xs">
                  <div className="flex items-baseline gap-2 min-w-0">
                    <span className="font-medium text-[var(--ink)]">{item.name}</span>
                    <span className="font-mono text-[var(--ink-muted)] tabular-nums">{item.dose}</span>
                    {item.note && (
                      <span className="text-[var(--ink-muted)] truncate hidden sm:inline">
                        · {item.note}
                      </span>
                    )}
                  </div>
                  <button
                    type="button"
                    onClick={() => handleRemove(item.id)}
                    aria-label={`移除 ${item.name}`}
                    className="min-w-[40px] min-h-[40px] -mr-2 inline-flex items-center justify-center rounded-lg text-[var(--ink-muted)] hover:text-[var(--danger)] hover:bg-[var(--surface-muted)] cursor-pointer shrink-0"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                </li>
              ))}
            </ul>
          )}

          <form onSubmit={handleAdd} className="flex flex-wrap items-center gap-2 pt-1">
            <input
              type="text"
              value={newName}
              onChange={(e) => setNewName(e.target.value)}
              placeholder="补剂名称（如 益生菌）"
              className="flex-1 min-w-[140px] px-3 py-1.5 rounded-lg bg-[var(--canvas)] border border-[var(--border)] text-base sm:text-xs text-[var(--ink)] placeholder:text-[var(--ink-muted)] focus:outline-none focus:border-[var(--accent)]"
            />
            <input
              type="text"
              value={newDose}
              onChange={(e) => setNewDose(e.target.value)}
              placeholder="剂量（如 1 滴）"
              className="w-28 px-3 py-1.5 rounded-lg bg-[var(--canvas)] border border-[var(--border)] text-base sm:text-xs text-[var(--ink)] placeholder:text-[var(--ink-muted)] focus:outline-none focus:border-[var(--accent)]"
            />
            <button
              type="submit"
              className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg bg-[#5e7350] dark:bg-[#7f9c6d] text-white text-xs font-medium cursor-pointer hover:opacity-90 whitespace-nowrap"
            >
              <Plus className="w-3.5 h-3.5" />
              <span>添加</span>
            </button>
          </form>
        </div>
      )}
    </div>
  );
}
