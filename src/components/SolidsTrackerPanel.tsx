import { useMemo, useState } from 'react';
import { AlertTriangle, Check, Plus, Trash2 } from 'lucide-react';
import { SolidFoodItem, SolidStatus } from '../data/solidsData';
import { getTodayLocalStr } from '../utils/dateLocal';

interface SolidsTrackerPanelProps {
  items: SolidFoodItem[];
  onChangeItems: (next: SolidFoodItem[]) => void;
}

const STATUS_CYCLE: SolidStatus[] = ['untested', 'observing', 'safe', 'reaction'];

const STATUS_META: Record<
  SolidStatus,
  { label: string; badgeClass: string; desc: string }
> = {
  untested: {
    label: '未尝试',
    badgeClass: 'bg-[var(--surface-muted)] text-[var(--ink-muted)]',
    desc: '点击开始试敏',
  },
  observing: {
    label: '观察 3 天',
    badgeClass: 'bg-[var(--warn-soft)] text-[var(--warn)]',
    desc: '留意皮疹/吐泻',
  },
  safe: {
    label: '已安全',
    badgeClass: 'bg-[#e6f1ee] dark:bg-[#1a2c27] text-[#21574b] dark:text-[#8fd0bf]',
    desc: '无不良反应',
  },
  reaction: {
    label: '有反应',
    badgeClass: 'bg-[#f8ecec] dark:bg-[#312121] text-[#8c3d3d] dark:text-[#eab0b0]',
    desc: '暂停并记症状',
  },
};

function getObservingDayHint(firstTriedDate?: string): { text: string; done: boolean } | null {
  if (!firstTriedDate) return null;
  const todayStr = getTodayLocalStr();
  const [y1, m1, d1] = firstTriedDate.split('-').map(Number);
  const [y2, m2, d2] = todayStr.split('-').map(Number);
  if (!y1 || !m1 || !d1 || !y2 || !m2 || !d2) return null;
  const start = new Date(y1, m1 - 1, d1).getTime();
  const now = new Date(y2, m2 - 1, d2).getTime();
  const diffDays = Math.floor((now - start) / 86400000);
  if (diffDays < 0) return null;
  if (diffDays >= 3) {
    return { text: '已满 3 天 · 可确认是否安全', done: true };
  }
  return { text: `观察第 ${diffDays + 1}/3 天`, done: false };
}

export function SolidsTrackerPanel({ items, onChangeItems }: SolidsTrackerPanelProps) {
  const [catFilter, setCatFilter] = useState<'全部' | SolidFoodItem['category']>('全部');
  const [newName, setNewName] = useState('');
  const [newCat, setNewCat] = useState<SolidFoodItem['category']>('蔬果');
  const [isAllergen, setIsAllergen] = useState(false);

  const visible = useMemo(
    () => (catFilter === '全部' ? items : items.filter((i) => i.category === catFilter)),
    [items, catFilter]
  );

  const safeCount = items.filter((i) => i.status === 'safe').length;
  const observingCount = items.filter((i) => i.status === 'observing').length;

  function cycleStatus(id: string) {
    const today = getTodayLocalStr();
    onChangeItems(
      items.map((item) => {
        if (item.id !== id) return item;
        const idx = STATUS_CYCLE.indexOf(item.status);
        const nextStatus = STATUS_CYCLE[(idx + 1) % STATUS_CYCLE.length];
        return {
          ...item,
          status: nextStatus,
          firstTriedDate:
            nextStatus === 'untested' ? undefined : item.firstTriedDate || today,
        };
      })
    );
  }

  function handleAdd(e: React.FormEvent) {
    e.preventDefault();
    const trimmed = newName.trim();
    if (!trimmed) return;
    onChangeItems([
      {
        id: `sf-${Date.now()}`,
        name: trimmed,
        category: newCat,
        status: 'observing',
        firstTriedDate: getTodayLocalStr(),
        isAllergen,
      },
      ...items,
    ]);
    setNewName('');
    setIsAllergen(false);
  }

  return (
    <div className="bg-[var(--surface)] border border-[var(--border)] rounded-xl p-4 sm:p-6 space-y-5">
      <div className="flex flex-wrap items-start justify-between gap-3 border-b border-[var(--border)] pb-4">
        <div className="space-y-1">
          <h3 className="font-serif text-xl text-[var(--ink)]">辅食引入与 3 天排敏清单</h3>
          <p className="text-xs text-[var(--ink-muted)] tabular-nums">
            已安全解锁 {safeCount} 种 · 观察中 {observingCount} 种 · 一次只引入一种新食材连续观察 3 天
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-1 p-1 rounded-lg bg-[var(--surface-muted)] text-xs">
          {(['全部', '谷物', '蔬果', '蛋白/易敏'] as const).map((cat) => (
            <button
              key={cat}
              type="button"
              onClick={() => setCatFilter(cat)}
              className={`px-2.5 py-1 rounded-md cursor-pointer whitespace-nowrap ${
                catFilter === cat
                  ? 'bg-[var(--surface)] text-[var(--ink)] font-medium shadow-sm'
                  : 'text-[var(--ink-muted)] hover:text-[var(--ink)]'
              }`}
            >
              {cat}
            </button>
          ))}
        </div>
      </div>

      {/* Add custom food */}
      <form onSubmit={handleAdd} className="flex flex-col sm:flex-row sm:items-center gap-2.5">
        <input
          type="text"
          value={newName}
          onChange={(e) => setNewName(e.target.value)}
          placeholder="新增食材（如：牛油果泥、番茄泥）"
          className="flex-1 px-3 py-2 rounded-lg bg-[var(--canvas)] border border-[var(--border)] text-base sm:text-xs text-[var(--ink)] placeholder:text-[var(--ink-muted)] focus:outline-none focus:border-[var(--accent)]"
        />
        <div className="flex items-center gap-2">
          <select
            value={newCat}
            onChange={(e) => setNewCat(e.target.value as SolidFoodItem['category'])}
            className="px-2.5 py-2 rounded-lg bg-[var(--canvas)] border border-[var(--border)] text-base sm:text-xs text-[var(--ink)]"
          >
            <option value="谷物">谷物</option>
            <option value="蔬果">蔬果</option>
            <option value="蛋白/易敏">蛋白/易敏</option>
          </select>
          <label className="inline-flex items-center gap-1 text-xs text-[var(--ink-secondary)] whitespace-nowrap cursor-pointer">
            <input
              type="checkbox"
              checked={isAllergen}
              onChange={(e) => setIsAllergen(e.target.checked)}
              className="accent-[var(--accent)]"
            />
            易敏
          </label>
          <button
            type="submit"
            className="inline-flex items-center gap-1 px-3.5 py-2 rounded-lg bg-[var(--ink)] text-[var(--canvas)] text-xs font-medium cursor-pointer whitespace-nowrap"
          >
            <Plus className="w-3.5 h-3.5" />
            <span>添加</span>
          </button>
        </div>
      </form>

      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2.5">
        {visible.map((item) => {
          const meta = STATUS_META[item.status];
          return (
            <div
              key={item.id}
              className="flex items-center justify-between gap-2 p-3 rounded-xl border border-[var(--border)] bg-[var(--canvas)]/60"
            >
              <button
                type="button"
                onClick={() => cycleStatus(item.id)}
                className="flex-1 min-w-0 text-left space-y-1 cursor-pointer"
                title="点击切换状态：未尝试 → 观察 3 天 → 已安全 → 有反应"
              >
                <div className="flex items-center gap-1.5">
                  <span className="text-sm font-medium text-[var(--ink)] truncate">
                    {item.name}
                  </span>
                  {item.isAllergen && (
                    <AlertTriangle className="w-3 h-3 text-[var(--warn)] shrink-0" />
                  )}
                </div>
                <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[11px] text-[var(--ink-muted)]">
                  <span>{item.category}</span>
                  {item.firstTriedDate && (
                    <span className="font-mono tabular-nums">{item.firstTriedDate.slice(5)}</span>
                  )}
                  {item.status === 'observing' && (() => {
                    const hint = getObservingDayHint(item.firstTriedDate);
                    if (!hint) return null;
                    return (
                      <span
                        className={
                          hint.done
                            ? 'text-[#21574b] dark:text-[#8fd0bf] font-medium'
                            : 'text-[var(--warn)]'
                        }
                      >
                        · {hint.text}
                      </span>
                    );
                  })()}
                </div>
              </button>

              <div className="flex items-center gap-1 shrink-0">
                <button
                  type="button"
                  onClick={() => cycleStatus(item.id)}
                  className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-[11px] font-medium cursor-pointer whitespace-nowrap ${meta.badgeClass}`}
                >
                  {item.status === 'safe' && <Check className="w-3 h-3" />}
                  <span>{meta.label}</span>
                </button>
                <button
                  type="button"
                  onClick={() => onChangeItems(items.filter((x) => x.id !== item.id))}
                  aria-label={`移除 ${item.name}`}
                  className="min-w-[38px] min-h-[38px] -mr-2 inline-flex items-center justify-center rounded-lg text-[var(--ink-muted)] hover:text-[var(--danger)] hover:bg-[var(--surface-muted)] cursor-pointer opacity-65 hover:opacity-100"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                </button>
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}
