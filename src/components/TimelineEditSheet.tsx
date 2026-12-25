import React, { useState } from 'react';
import { X } from 'lucide-react';
import { TimelineEntry } from '../data/sandboxSeed';
import { computeBabyAgeTag, formatMonthLabel, getTodayLocalStr, nowHHMM } from '../utils/dateLocal';
import { useDialogA11y } from '../utils/useDialogA11y';
import { SafeImage } from './SafeImage';

const PRESET_TAGS = ['日常', '微笑', '抬头', '满月', '百天', '里程碑', '原图', '视频'];

interface TimelineEditSheetProps {
  entry: TimelineEntry;
  birthDate?: string;
  onSave: (updated: TimelineEntry) => void;
  onClose: () => void;
}

export function TimelineEditSheet({
  entry,
  birthDate,
  onSave,
  onClose,
}: TimelineEditSheetProps) {
  useDialogA11y(onClose);

  const [date, setDate] = useState(entry.date || getTodayLocalStr());
  const [time, setTime] = useState(entry.time || nowHHMM());
  const [ageTag, setAgeTag] = useState(
    entry.ageTag || (birthDate ? computeBabyAgeTag(birthDate, entry.date) : '日常记录')
  );
  const [title, setTitle] = useState(entry.title || '');
  const [note, setNote] = useState(entry.note || '');
  const [tags, setTags] = useState<string[]>(entry.tags?.length ? entry.tags : ['日常']);
  const [customTag, setCustomTag] = useState('');

  function handleDateChange(nextDate: string) {
    const cleanDate = nextDate || getTodayLocalStr();
    setDate(cleanDate);
    if (birthDate) {
      setAgeTag(computeBabyAgeTag(birthDate, cleanDate));
    }
  }

  function toggleTag(tag: string) {
    setTags((prev) => (prev.includes(tag) ? prev.filter((t) => t !== tag) : [...prev, tag]));
  }

  function addCustomTag() {
    const clean = customTag.trim().slice(0, 12);
    if (!clean) return;
    if (!tags.includes(clean)) {
      setTags((prev) => [...prev, clean]);
    }
    setCustomTag('');
  }

  function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    const cleanDate = date || entry.date;
    const cleanTime = time.trim() || undefined;
    const computedAge = birthDate ? computeBabyAgeTag(birthDate, cleanDate) : ageTag.trim() || entry.ageTag;
    const cleanTitle = title.trim() || computedAge || entry.title;
    const cleanTags = tags.length > 0 ? tags : ['日常'];

    onSave({
      ...entry,
      date: cleanDate,
      time: cleanTime,
      monthLabel: formatMonthLabel(cleanDate),
      ageTag: ageTag.trim() || computedAge,
      title: cleanTitle,
      imageAlt: cleanTitle,
      note: note.trim(),
      tags: cleanTags,
    });
    onClose();
  }

  return (
    <div
      className="fixed inset-0 z-[80] flex items-end sm:items-center justify-center bg-black/50 backdrop-blur-[2px] p-0 sm:p-4"
      role="dialog"
      aria-modal="true"
      aria-label="编辑照片与视频信息"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <form
        onSubmit={handleSubmit}
        onClick={(e) => e.stopPropagation()}
        className="w-full sm:max-w-md max-h-[92dvh] rounded-t-2xl sm:rounded-2xl bg-[var(--canvas)] border border-[var(--border)] p-5 sm:p-6 pb-safe flex flex-col gap-5 overflow-y-auto shadow-2xl"
      >
        <div className="sm:hidden mx-auto w-10 h-1 rounded-full bg-[var(--border-strong)] -mt-1" />

        <div className="flex items-start justify-between gap-3">
          <div className="flex items-center gap-3 min-w-0">
            {entry.imageUrl && (
              <div className="w-12 h-12 rounded-lg overflow-hidden bg-[var(--surface-muted)] shrink-0">
                <SafeImage
                  src={entry.imageUrl}
                  alt={entry.title}
                  mediaType={entry.mediaType}
                  compact
                  className="w-full h-full object-cover"
                  fallbackTitle={entry.title}
                />
              </div>
            )}
            <div className="min-w-0">
              <h3 className="font-serif text-xl text-[var(--ink)]">编辑瞬影信息</h3>
              <p className="text-xs text-[var(--ink-muted)] truncate">
                修改日期后将自动重算宝宝天数并重新排列时间线
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="关闭编辑"
            className="min-w-[38px] min-h-[38px] -mr-1 inline-flex items-center justify-center rounded-lg text-[var(--ink-muted)] hover:text-[var(--ink)] hover:bg-[var(--surface-muted)] cursor-pointer shrink-0"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="grid grid-cols-2 gap-3">
          <label className="space-y-1 text-xs">
            <span className="text-[var(--ink-secondary)]">拍摄日期</span>
            <input
              type="date"
              value={date}
              onChange={(e) => handleDateChange(e.target.value)}
              className="w-full px-3 py-2 rounded-lg bg-[var(--surface)] border border-[var(--border)] text-base sm:text-sm font-mono tabular-nums text-[var(--ink)] focus:outline-none focus:border-[var(--accent)]"
            />
          </label>
          <label className="space-y-1 text-xs">
            <span className="text-[var(--ink-secondary)]">拍摄时刻</span>
            <input
              type="time"
              value={time}
              onChange={(e) => setTime(e.target.value)}
              className="w-full px-3 py-2 rounded-lg bg-[var(--surface)] border border-[var(--border)] text-base sm:text-sm font-mono tabular-nums text-[var(--ink)] focus:outline-none focus:border-[var(--accent)]"
            />
          </label>
        </div>

        <div className="space-y-3">
          <label className="block space-y-1 text-xs">
            <span className="text-[var(--ink-secondary)]">标题</span>
            <input
              type="text"
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder="给这一刻起个简短标题"
              className="w-full px-3 py-2 rounded-lg bg-[var(--surface)] border border-[var(--border)] text-base sm:text-sm text-[var(--ink)] focus:outline-none focus:border-[var(--accent)]"
            />
          </label>

          <label className="block space-y-1 text-xs">
            <span className="text-[var(--ink-secondary)]">
              成长阶段标记{birthDate ? '（随日期自动换算，可微调）' : ''}
            </span>
            <input
              type="text"
              value={ageTag}
              onChange={(e) => setAgeTag(e.target.value)}
              placeholder="例如：第 105 天"
              className="w-full px-3 py-2 rounded-lg bg-[var(--surface)] border border-[var(--border)] text-base sm:text-sm text-[var(--ink)] focus:outline-none focus:border-[var(--accent)]"
            />
          </label>

          <label className="block space-y-1 text-xs">
            <span className="text-[var(--ink-secondary)]">文字感悟 / 备注</span>
            <textarea
              rows={3}
              value={note}
              onChange={(e) => setNote(e.target.value)}
              placeholder="写下一句以后翻看时会微笑的话..."
              className="w-full px-3 py-2 rounded-lg bg-[var(--surface)] border border-[var(--border)] text-base sm:text-sm text-[var(--ink)] focus:outline-none focus:border-[var(--accent)] resize-none"
            />
          </label>
        </div>

        <div className="space-y-2">
          <p className="text-xs text-[var(--ink-secondary)]">标签</p>
          <div className="flex flex-wrap gap-1.5">
            {Array.from(new Set([...PRESET_TAGS, ...tags])).map((tag) => {
              const active = tags.includes(tag);
              return (
                <button
                  key={tag}
                  type="button"
                  onClick={() => toggleTag(tag)}
                  className={`px-2.5 py-1 rounded-full text-xs cursor-pointer transition-colors ${
                    active
                      ? 'bg-[var(--ink)] text-[var(--canvas)] font-medium'
                      : 'bg-[var(--surface-muted)] text-[var(--ink-secondary)] hover:text-[var(--ink)]'
                  }`}
                >
                  {tag}
                </button>
              );
            })}
          </div>
          <div className="flex items-center gap-2 pt-1">
            <input
              type="text"
              value={customTag}
              onChange={(e) => setCustomTag(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter') {
                  e.preventDefault();
                  addCustomTag();
                }
              }}
              placeholder="自定义标签，如：第一次翻身"
              className="flex-1 px-3 py-1.5 rounded-lg bg-[var(--surface)] border border-[var(--border)] text-xs text-[var(--ink)] focus:outline-none focus:border-[var(--accent)]"
            />
            <button
              type="button"
              onClick={addCustomTag}
              className="px-3 py-1.5 rounded-lg bg-[var(--surface-muted)] text-xs text-[var(--ink)] cursor-pointer hover:opacity-80"
            >
              添加
            </button>
          </div>
        </div>

        <div className="pt-3 border-t border-[var(--border)] flex items-center justify-end gap-2.5">
          <button
            type="button"
            onClick={onClose}
            className="px-4 py-2 rounded-full border border-[var(--border-strong)] text-xs font-medium text-[var(--ink)] cursor-pointer"
          >
            取消
          </button>
          <button
            type="submit"
            className="px-5 py-2 rounded-full bg-[var(--accent)] text-[var(--accent-ink)] text-xs font-medium hover:bg-[var(--accent-hover)] cursor-pointer"
          >
            保存修改
          </button>
        </div>
      </form>
    </div>
  );
}
