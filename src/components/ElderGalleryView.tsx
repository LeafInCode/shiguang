import { useEffect, useMemo, useRef, useState } from 'react';
import { Heart, Maximize2, Send } from 'lucide-react';
import { BabyProfile, calculateAgeInfo } from '../data/domainTypes';
import { GrowthRecord, TimelineEntry } from '../data/sandboxSeed';
import {
  compareTimelineEntriesDesc,
  formatEntryDateTime,
  formatMonthKey,
  formatMonthLabel,
} from '../utils/dateLocal';
import { isVideoMediaRef, SafeImage } from './SafeImage';
import { PhotoLightbox } from './PhotoLightbox';
import { VirtualVariableList } from './WindowedVirtualList';

interface ElderGalleryViewProps {
  profile: BabyProfile;
  timeline: TimelineEntry[];
  growthRecords: GrowthRecord[];
  onToggleHeart: (id: string) => void;
  onAddFamilyNote: (entryId: string, author: string, text: string) => void;
  totalCount?: number;
  monthCounts?: Array<{ key: string; count: number }> | null;
  hasMore?: boolean;
  loadingMore?: boolean;
  onLoadMore?: () => void | Promise<void>;
  onLoadMonth?: (monthKey: string) => void | Promise<void>;
}

export function ElderGalleryView({
  profile,
  timeline,
  growthRecords,
  onToggleHeart,
  onAddFamilyNote,
  totalCount,
  monthCounts,
  hasMore = false,
  loadingMore = false,
  onLoadMore,
  onLoadMonth,
}: ElderGalleryViewProps) {
  const [elderName, setElderName] = useState<'外婆' | '外公' | '奶奶' | '爷爷'>('外婆');
  const [monthFilter, setMonthFilter] = useState<string>('all');
  const [lightboxIdx, setLightboxIdx] = useState<number | null>(null);
  const [drafts, setDrafts] = useState<Record<string, string>>({});
  const loadMoreSentinelRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (monthFilter !== 'all' && onLoadMonth) {
      void onLoadMonth(monthFilter);
    }
  }, [monthFilter, onLoadMonth]);

  useEffect(() => {
    if (!hasMore || loadingMore || !onLoadMore || monthFilter !== 'all') return;
    const node = loadMoreSentinelRef.current;
    if (!node || typeof IntersectionObserver === 'undefined') return;
    const observer = new IntersectionObserver(
      (obsEntries) => {
        if (obsEntries.some((item) => item.isIntersecting)) {
          void onLoadMore();
        }
      },
      { rootMargin: '800px 0px' }
    );
    observer.observe(node);
    return () => observer.disconnect();
  }, [hasMore, loadingMore, onLoadMore, monthFilter, timeline.length]);

  const ageInfo = useMemo(() => calculateAgeInfo(profile), [profile]);
  const latestWeight = [...growthRecords]
    .filter((g) => typeof g.weight === 'number')
    .sort((a, b) => b.month - a.month)[0];

  const months = useMemo(() => {
    const map = new Map<string, { key: string; label: string; count: number }>();
    const hasServerMonths = Array.isArray(monthCounts) && monthCounts.length > 0;
    const serverKeys = new Set<string>();
    if (hasServerMonths) {
      for (const m of monthCounts) {
        serverKeys.add(m.key);
        map.set(m.key, { key: m.key, label: formatMonthLabel(`${m.key}-01`), count: m.count });
      }
    }
    timeline.forEach((entry) => {
      const key = formatMonthKey(entry.date);
      const existing = map.get(key);
      if (existing) {
        if (!serverKeys.has(key)) existing.count += 1;
      } else {
        map.set(key, { key, label: formatMonthLabel(entry.date), count: 1 });
      }
    });
    return Array.from(map.values()).sort((a, b) => b.key.localeCompare(a.key));
  }, [timeline, monthCounts]);

  const visibleEntries = useMemo(() => {
    const filtered =
      monthFilter === 'all'
        ? timeline
        : timeline.filter((e) => formatMonthKey(e.date) === monthFilter);
    return [...filtered].sort(compareTimelineEntriesDesc);
  }, [timeline, monthFilter]);

  const displayTotalCount = Math.max(totalCount ?? timeline.length, timeline.length);

  function submitNote(entryId: string) {
    const text = (drafts[entryId] || '').trim();
    if (!text) return;
    onAddFamilyNote(entryId, elderName, text);
    setDrafts((prev) => ({ ...prev, [entryId]: '' }));
  }

  return (
    <div className="max-w-[900px] mx-auto px-4 sm:px-6 md:px-10 pt-8 sm:pt-14 md:pt-20 pb-20 sm:pb-28 space-y-12 sm:space-y-20">
      {/* Printed coffee-table book opening */}
      <header className="text-center space-y-4 sm:space-y-5">
        <p className="text-sm text-[var(--ink-muted)] tracking-widest">
          {profile.nickname}的家庭画册
        </p>
        <h1 className="font-serif text-4xl md:text-6xl text-[var(--ink)] tracking-tight leading-[1.12]">
          第 {ageInfo.actualDays} 天
        </h1>
        <p className="text-base md:text-lg text-[var(--ink-secondary)] tabular-nums">
          {latestWeight?.weight ? `最新体重 ${latestWeight.weight} 公斤 · ` : ''}
          只读浏览，点照片可放大看
        </p>

        <div className="flex items-center justify-center gap-4 sm:gap-6 pt-3 sm:pt-4 text-sm">
          {(['外婆', '外公', '奶奶', '爷爷'] as const).map((label) => (
            <button
              key={label}
              type="button"
              onClick={() => setElderName(label)}
              className={`py-2 px-1.5 transition-colors cursor-pointer whitespace-nowrap ${
                elderName === label
                  ? 'text-[var(--ink)] font-semibold border-b-2 border-[var(--accent)]'
                  : 'text-[var(--ink-muted)] hover:text-[var(--ink)] border-b-2 border-transparent'
              }`}
            >
              {label}
            </button>
          ))}
        </div>

        {/* Large-print month navigation (wrapped so elders never miss hidden months) */}
        {months.length > 0 && (
          <div className="pt-2 flex flex-wrap items-center justify-center gap-2">
            <button
              type="button"
              onClick={() => setMonthFilter('all')}
              className={`px-4 py-2 rounded-full text-sm whitespace-nowrap shrink-0 cursor-pointer transition-colors ${
                monthFilter === 'all'
                  ? 'bg-[var(--ink)] text-[var(--canvas)] font-medium'
                  : 'bg-[var(--surface-muted)] text-[var(--ink-secondary)]'
              }`}
            >
              全部 ({displayTotalCount})
            </button>
            {months.map((m) => (
              <button
                key={m.key}
                type="button"
                onClick={() => setMonthFilter(m.key)}
                className={`px-4 py-2 rounded-full text-sm whitespace-nowrap shrink-0 cursor-pointer transition-colors tabular-nums ${
                  monthFilter === m.key
                    ? 'bg-[var(--ink)] text-[var(--canvas)] font-medium'
                    : 'bg-[var(--surface-muted)] text-[var(--ink-secondary)]'
                }`}
              >
                {m.label} ({m.count})
              </button>
            ))}
          </div>
        )}
      </header>

      {/* Borderless gallery plates (windowed DOM virtualization for smooth scrolling across large albums) */}
      <VirtualVariableList
        items={visibleEntries}
        getKey={(entry) => entry.id}
        estimatedItemHeight={680}
        gapY={72}
        overscanPx={1200}
        directRenderThreshold={8}
        renderItem={(entry, idx) => {
          const hearts = entry.hearts ?? 0;
          const hearted = Boolean(entry.heartedByElder);
          const notes = entry.familyNotes ?? [];

          return (
            <article className="space-y-7">
              {entry.imageUrl &&
                (isVideoMediaRef(entry.imageUrl, entry.mediaType) ? (
                  <div className="relative aspect-[4/3] rounded-2xl overflow-hidden bg-black w-full">
                    <SafeImage
                      src={entry.imageUrl}
                      thumbSrc={entry.thumbUrl}
                      alt={entry.imageAlt || entry.title}
                      mediaType="video"
                      priority={idx < 2}
                      className="w-full h-full object-contain"
                      fallbackTitle={entry.title}
                    />
                    <button
                      type="button"
                      onClick={() => setLightboxIdx(idx)}
                      aria-label={`全屏观看 ${entry.title}`}
                      className="absolute top-3 right-3 p-2.5 rounded-full bg-black/60 text-white hover:bg-black/80 cursor-pointer"
                    >
                      <Maximize2 className="w-4 h-4" />
                    </button>
                  </div>
                ) : (
                  <button
                    type="button"
                    onClick={() => setLightboxIdx(idx)}
                    className="aspect-[4/3] rounded-2xl overflow-hidden bg-[var(--surface-muted)] block w-full cursor-zoom-in"
                    aria-label={`放大查看 ${entry.title}`}
                  >
                    <SafeImage
                      src={entry.imageUrl}
                      thumbSrc={entry.thumbUrl}
                      alt={entry.imageAlt || entry.title}
                      mediaType={entry.mediaType}
                      priority={idx < 2}
                      className="w-full h-full object-cover"
                      fallbackTitle={entry.title}
                    />
                  </button>
                ))}

              <div className="max-w-2xl mx-auto text-center space-y-3.5">
                <p className="text-sm text-[var(--ink-muted)] tabular-nums">
                  {formatEntryDateTime(entry.date, entry.time)} · {entry.ageTag}
                </p>
                <h2 className="font-serif text-3xl md:text-4xl text-[var(--ink)] leading-snug">
                  {entry.title}
                </h2>
                <p className="text-base md:text-[17px] leading-[1.9] text-[var(--ink-secondary)]">
                  {entry.note}
                </p>
              </div>

              <div className="max-w-xl mx-auto space-y-5 pt-2">
                <div className="flex justify-center">
                  <button
                    type="button"
                    onClick={() => onToggleHeart(entry.id)}
                    className={`min-h-[48px] inline-flex items-center gap-2.5 px-7 rounded-full text-base font-medium transition-colors cursor-pointer ${
                      hearted
                        ? 'bg-[var(--accent)] text-[var(--accent-ink)]'
                        : 'bg-[var(--surface-muted)] text-[var(--ink)] hover:opacity-85'
                    }`}
                  >
                    <Heart className={`w-5 h-5 ${hearted ? 'fill-current' : ''}`} />
                    <span className="tabular-nums">
                      {hearted ? `已送红心 · ${hearts}` : `送颗小红心 · ${hearts}`}
                    </span>
                  </button>
                </div>

                {notes.length > 0 && (
                  <div className="space-y-2 text-center pt-2">
                    {notes.map((n) => (
                      <p key={n.id} className="text-sm md:text-base text-[var(--ink-secondary)]">
                        <span className="font-semibold text-[var(--ink)]">{n.author}</span>
                        <span className="mx-1.5 text-[var(--ink-muted)]">·</span>
                        <span>{n.text}</span>
                      </p>
                    ))}
                  </div>
                )}

                <form
                  onSubmit={(e) => {
                    e.preventDefault();
                    submitNote(entry.id);
                  }}
                  className="flex items-center gap-3 border-b border-[var(--border-strong)] pb-2 pt-2"
                >
                  <input
                    type="text"
                    value={drafts[entry.id] || ''}
                    onChange={(e) =>
                      setDrafts((prev) => ({ ...prev, [entry.id]: e.target.value }))
                    }
                    placeholder={`以${elderName}的身份留一句暖心话`}
                    className="flex-1 bg-transparent text-base text-[var(--ink)] placeholder:text-[var(--ink-muted)]/70 focus:outline-none"
                  />
                  <button
                    type="submit"
                    aria-label="发送留言"
                    className="p-2.5 text-[var(--accent)] hover:opacity-75 cursor-pointer shrink-0"
                  >
                    <Send className="w-5 h-5" />
                  </button>
                </form>
              </div>
            </article>
          );
        }}
      />

      {loadingMore && monthFilter !== 'all' && (
        <p className="text-center text-base text-[var(--ink-muted)] py-4">正在翻开这个月的照片…</p>
      )}

      {hasMore && monthFilter === 'all' && (
        <div ref={loadMoreSentinelRef} className="flex justify-center pt-4">
          <button
            type="button"
            disabled={loadingMore}
            onClick={() => onLoadMore?.()}
            className="min-h-[48px] px-8 rounded-full border border-[var(--border-strong)] bg-[var(--surface)] text-base text-[var(--ink)] hover:bg-[var(--surface-muted)] cursor-pointer disabled:opacity-60 tabular-nums"
          >
            {loadingMore
              ? '正在加载更多照片…'
              : `再看更多照片（已看 ${timeline.length} / ${displayTotalCount}）`}
          </button>
        </div>
      )}

      {lightboxIdx !== null && (
        <PhotoLightbox
          entries={visibleEntries}
          index={lightboxIdx}
          onChangeIndex={setLightboxIdx}
          onClose={() => setLightboxIdx(null)}
          onToggleHeart={onToggleHeart}
        />
      )}
    </div>
  );
}
