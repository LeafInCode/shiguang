import { useEffect, useRef, useState } from 'react';
import { ChevronLeft, ChevronRight, Download, Heart, PencilLine, ShieldCheck, Trash2, X } from 'lucide-react';
import { TimelineEntry } from '../data/sandboxSeed';
import { formatEntryDateTime } from '../utils/dateLocal';
import { isServerMediaRef, preloadServerImage, resolveMediaDownloadUrl } from '../utils/lanSync';
import { isIdbMediaRef, loadMediaDataUrl } from '../utils/mediaStore';
import { SafeImage } from './SafeImage';

interface PhotoLightboxProps {
  entries: TimelineEntry[];
  index: number;
  canEdit?: boolean;
  canDelete?: boolean;
  onChangeIndex: (next: number) => void;
  onClose: () => void;
  onToggleHeart?: (id: string) => void;
  onEdit?: (entry: TimelineEntry) => void;
  onDelete?: (id: string) => void;
}

export function PhotoLightbox({
  entries,
  index,
  canEdit,
  canDelete,
  onChangeIndex,
  onClose,
  onToggleHeart,
  onEdit,
  onDelete,
}: PhotoLightboxProps) {
  const touchStartX = useRef<number | null>(null);
  const [downloading, setDownloading] = useState(false);
  const current = entries[index];

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
      if (e.key === 'ArrowLeft' && index > 0) onChangeIndex(index - 1);
      if (e.key === 'ArrowRight' && index < entries.length - 1) onChangeIndex(index + 1);
    };
    window.addEventListener('keydown', onKeyDown);
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => {
      window.removeEventListener('keydown', onKeyDown);
      document.body.style.overflow = prevOverflow;
    };
  }, [index, entries.length, onChangeIndex, onClose]);

  useEffect(() => {
    const neighbors = [entries[index - 1], entries[index + 1]];
    for (const item of neighbors) {
      if (!item || item.mediaType === 'video') continue;
      if (item.thumbUrl) preloadServerImage(item.thumbUrl);
      if (item.imageUrl && isServerMediaRef(item.imageUrl)) preloadServerImage(item.imageUrl);
    }
  }, [index, entries]);

  if (!current) return null;

  async function handleDownloadOriginal() {
    if (!current?.imageUrl || downloading) return;
    const rawUrl = current.imageUrl;
    const fallbackExt =
      current.mediaType === 'video' ? 'mp4' : rawUrl.includes('image/png') ? 'png' : 'jpg';
    const baseName = `${current.date || 'shiguang'}-${current.title || current.id}`.replace(
      /[\\/:*?"<>|]/g,
      '_'
    );

    if (isServerMediaRef(rawUrl)) {
      const dl = resolveMediaDownloadUrl(rawUrl);
      if (!dl) return;
      const a = document.createElement('a');
      a.href = dl;
      a.download = `${baseName}.${fallbackExt}`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      return;
    }

    setDownloading(true);
    try {
      const resolved = isIdbMediaRef(rawUrl) ? await loadMediaDataUrl(rawUrl) : rawUrl;
      if (!resolved) return;
      const a = document.createElement('a');
      a.href = resolved;
      a.download = `${baseName}.${fallbackExt}`;
      document.body.appendChild(a);
      a.click();
      a.remove();
    } finally {
      setDownloading(false);
    }
  }

  const hasPrev = index > 0;
  const hasNext = index < entries.length - 1;
  const hearts = current.hearts ?? 0;

  return (
    <div
      className="fixed inset-0 z-[70] bg-black/95 text-white flex flex-col select-none"
      role="dialog"
      aria-modal="true"
      aria-label={current.title}
      onTouchStart={(e) => {
        touchStartX.current = e.touches[0]?.clientX ?? null;
      }}
      onTouchEnd={(e) => {
        if (touchStartX.current === null) return;
        const endX = e.changedTouches[0]?.clientX ?? touchStartX.current;
        const dx = endX - touchStartX.current;
        touchStartX.current = null;
        if (dx > 50 && hasPrev) onChangeIndex(index - 1);
        else if (dx < -50 && hasNext) onChangeIndex(index + 1);
      }}
    >
      {/* Top translucent chrome */}
      <div className="flex items-center justify-between px-4 sm:px-6 h-14 shrink-0 bg-gradient-to-b from-black/65 to-transparent">
        <div className="text-xs text-white/80 tabular-nums font-mono">
          {index + 1} / {entries.length} · {formatEntryDateTime(current.date, current.time)}
        </div>
        <div className="flex items-center gap-2">
          {canEdit && onEdit && (
            <button
              type="button"
              onClick={() => onEdit(current)}
              aria-label="编辑信息"
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full bg-white/12 hover:bg-white/22 text-xs text-white cursor-pointer transition-colors"
            >
              <PencilLine className="w-3.5 h-3.5" />
              <span className="hidden sm:inline">编辑</span>
            </button>
          )}
          {current.imageUrl && (
            <button
              type="button"
              disabled={downloading}
              onClick={() => void handleDownloadOriginal()}
              aria-label="保存原件"
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full bg-white/12 hover:bg-white/22 text-xs text-white cursor-pointer transition-colors disabled:opacity-50"
            >
              <Download className="w-3.5 h-3.5" />
              <span className="hidden sm:inline">{downloading ? '导出中…' : '保存原件'}</span>
            </button>
          )}
          {canDelete && onDelete && (
            <button
              type="button"
              onClick={() => {
                onDelete(current.id);
                if (entries.length <= 1) onClose();
                else if (index >= entries.length - 1) onChangeIndex(index - 1);
              }}
              aria-label="删除照片"
              className="p-2 rounded-full text-white/75 hover:text-red-300 hover:bg-white/10 cursor-pointer transition-colors"
            >
              <Trash2 className="w-4 h-4" />
            </button>
          )}
          <button
            type="button"
            onClick={onClose}
            aria-label="关闭大图预览"
            className="p-2 rounded-full text-white/85 hover:text-white hover:bg-white/15 cursor-pointer transition-colors"
          >
            <X className="w-5 h-5" />
          </button>
        </div>
      </div>

      {/* Center image stage */}
      <div className="relative flex-1 min-h-0 flex items-center justify-center px-2 sm:px-14">
        {hasPrev && (
          <button
            type="button"
            onClick={() => onChangeIndex(index - 1)}
            aria-label="上一张"
            className="hidden sm:flex absolute left-4 top-1/2 -translate-y-1/2 w-10 h-10 rounded-full bg-white/12 hover:bg-white/25 items-center justify-center text-white cursor-pointer transition-colors"
          >
            <ChevronLeft className="w-5 h-5" />
          </button>
        )}

        <SafeImage
          src={current.imageUrl}
          thumbSrc={current.thumbUrl}
          alt={current.imageAlt || current.title}
          mediaType={current.mediaType}
          priority
          className="max-w-full max-h-full object-contain rounded-sm"
          fallbackTitle={current.title}
        />

        {hasNext && (
          <button
            type="button"
            onClick={() => onChangeIndex(index + 1)}
            aria-label="下一张"
            className="hidden sm:flex absolute right-4 top-1/2 -translate-y-1/2 w-10 h-10 rounded-full bg-white/12 hover:bg-white/25 items-center justify-center text-white cursor-pointer transition-colors"
          >
            <ChevronRight className="w-5 h-5" />
          </button>
        )}
      </div>

      {/* Bottom caption panel */}
      <div className="px-5 sm:px-8 pt-4 pb-6 pb-safe shrink-0 bg-gradient-to-t from-black/85 via-black/55 to-transparent">
        <div className="max-w-2xl mx-auto space-y-2">
          <div className="flex items-start justify-between gap-4">
            <div className="min-w-0 space-y-1">
              <p className="text-[11px] text-white/65 tracking-wider tabular-nums">
                {current.ageTag} · {formatEntryDateTime(current.date, current.time)}
                {current.exifStripped && (
                  <span className="inline-flex items-center gap-1 ml-2 text-[#8fd0bf]">
                    <ShieldCheck className="w-3 h-3" />
                    隐私已脱敏
                  </span>
                )}
              </p>
              <h3 className="font-serif text-lg sm:text-xl text-white leading-snug">
                {current.title}
              </h3>
            </div>
            {onToggleHeart && (
              <button
                type="button"
                onClick={() => onToggleHeart(current.id)}
                className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full text-xs shrink-0 cursor-pointer transition-colors ${
                  current.heartedByElder
                    ? 'bg-[#a8553a] text-white'
                    : 'bg-white/15 text-white hover:bg-white/25'
                }`}
              >
                <Heart className={`w-3.5 h-3.5 ${current.heartedByElder ? 'fill-current' : ''}`} />
                <span className="tabular-nums">{hearts}</span>
              </button>
            )}
          </div>
          {current.note && (
            <p className="text-xs sm:text-sm text-white/80 leading-relaxed line-clamp-3">
              {current.note}
            </p>
          )}
          <div className="sm:hidden flex items-center justify-between pt-1 text-[11px] text-white/50">
            <span>左右滑动切换照片</span>
            <span>{current.tags.join(' · ')}</span>
          </div>
        </div>
      </div>
    </div>
  );
}
