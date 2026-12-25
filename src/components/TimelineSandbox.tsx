import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  Film,
  Fingerprint,
  Grid3X3,
  Heart,
  ImagePlus,
  LayoutList,
  Maximize2,
  Plus,
  ShieldCheck,
  Trash2,
  X,
} from 'lucide-react';
import { TimelineEntry } from '../data/sandboxSeed';
import { formatFileSizeLabel, stripImageExifLocally } from '../utils/crypto';
import { computeImageDHash, dHashSimilarityPercent } from '../utils/vaultCrypto';
import {
  formatMonthKey,
  formatMonthLabel,
  getTodayLocalStr,
  offsetLocalYmd,
} from '../utils/dateLocal';
import { isLanConnectedAndUnlocked } from '../utils/lanSync';
import { getMediaStorageInfo, saveMediaDataUrl, saveMediaFile } from '../utils/mediaStore';
import { isVideoMediaRef, SafeImage } from './SafeImage';
import { PhotoLightbox } from './PhotoLightbox';

type PhotoViewMode = 'grid' | 'story';
type TimeScope = 'all' | 'week' | 'month';

interface TimelineSandboxProps {
  entries: TimelineEntry[];
  defaultAgeDays?: number;
  canWrite: boolean;
  canDelete: boolean;
  composerOpen?: boolean;
  onComposerOpenChange?: (open: boolean) => void;
  onAddEntry: (entry: TimelineEntry) => void;
  onToggleHeart?: (id: string) => void;
  onDeleteEntry: (id: string) => void;
}

export function TimelineSandbox({
  entries,
  defaultAgeDays,
  canWrite,
  canDelete,
  composerOpen,
  onComposerOpenChange,
  onAddEntry,
  onToggleHeart,
  onDeleteEntry,
}: TimelineSandboxProps) {
  const [internalOpen, setInternalOpen] = useState(false);
  const isOpen = composerOpen ?? internalOpen;
  const setOpen = (next: boolean) => {
    setInternalOpen(next);
    onComposerOpenChange?.(next);
  };

  // Gallery browsing controls (iPhone/Xiaomi album intuition)
  const [viewMode, setViewMode] = useState<PhotoViewMode>('grid');
  const [timeScope, setTimeScope] = useState<TimeScope>('all');
  const [selectedMonth, setSelectedMonth] = useState<string>('all');
  const [tagFilter, setTagFilter] = useState<string>('全部');
  const [lightboxIdx, setLightboxIdx] = useState<number | null>(null);
  const [storageInfo, setStorageInfo] = useState<{
    photoCount: number;
    usedMB: number | null;
    quotaMB: number | null;
  } | null>(null);

  // Composer form state
  const defaultAgeLabel = defaultAgeDays ? `第 ${defaultAgeDays} 天` : '日常记录';
  const [title, setTitle] = useState('');
  const [note, setNote] = useState('');
  const [ageTag, setAgeTag] = useState(defaultAgeLabel);
  const [keepOriginal, setKeepOriginal] = useState(false);
  const [pendingImages, setPendingImages] = useState<
    {
      kind: 'image' | 'video';
      rawFile?: File;
      scrubbedDataUrl?: string;
      previewUrl: string;
      origSizeKB: number;
      cleanedSizeKB: number;
      imageDims: string;
      hash: string;
      exifStripped: boolean;
      duplicateMatch: { title: string; similarity: number } | null;
    }[]
  >([]);
  const [errorMsg, setErrorMsg] = useState('');
  const [processing, setProcessing] = useState(false);
  const [saving, setSaving] = useState(false);
  const [uploadStatus, setUploadStatus] = useState('');
  const [uploadProgress, setUploadProgress] = useState(0);
  const [knownHashes, setKnownHashes] = useState<Record<string, string>>({});

  useEffect(() => {
    if (isOpen) {
      setAgeTag(defaultAgeDays ? `第 ${defaultAgeDays} 天` : '日常记录');
    }
  }, [isOpen, defaultAgeDays]);

  useEffect(() => {
    if (!isOpen) return;
    function handleKey(e: KeyboardEvent) {
      if (e.key === 'Escape') setOpen(false);
    }
    document.addEventListener('keydown', handleKey);
    return () => document.removeEventListener('keydown', handleKey);
  }, [isOpen]);

  useEffect(() => {
    getMediaStorageInfo().then(setStorageInfo).catch(() => {});
  }, [entries.length]);

  useEffect(() => {
    let active = true;
    entries.forEach((entry) => {
      if (entry.pHash && !knownHashes[entry.id]) {
        setKnownHashes((prev) => ({ ...prev, [entry.id]: entry.pHash! }));
        return;
      }
      if (
        entry.imageUrl &&
        !isVideoMediaRef(entry.imageUrl, entry.mediaType) &&
        !entry.imageUrl.startsWith('idb:') &&
        !knownHashes[entry.id]
      ) {
        computeImageDHash(entry.imageUrl)
          .then((h) => {
            if (active) setKnownHashes((prev) => ({ ...prev, [entry.id]: h }));
          })
          .catch(() => {});
      }
    });
    return () => {
      active = false;
    };
  }, [entries, knownHashes]);

  const monthOptions = useMemo(() => {
    const map = new Map<string, { key: string; label: string; count: number }>();
    entries.forEach((e) => {
      const key = formatMonthKey(e.date);
      const existing = map.get(key);
      if (existing) existing.count += 1;
      else map.set(key, { key, label: formatMonthLabel(e.date), count: 1 });
    });
    return Array.from(map.values()).sort((a, b) => b.key.localeCompare(a.key));
  }, [entries]);

  const allTags = useMemo(() => {
    const set = new Set<string>(['全部']);
    entries.forEach((e) => e.tags.forEach((t) => set.add(t)));
    return Array.from(set);
  }, [entries]);

  const filteredEntries = useMemo(() => {
    const weekStart = offsetLocalYmd(6);
    const list = entries.filter((e) => {
      if (timeScope === 'week' && e.date < weekStart) return false;
      if (timeScope === 'month' && selectedMonth !== 'all' && formatMonthKey(e.date) !== selectedMonth) {
        return false;
      }
      if (tagFilter !== '全部' && !e.tags.includes(tagFilter)) return false;
      return true;
    });
    return [...list].sort((a, b) => {
      const dc = b.date.localeCompare(a.date);
      return dc !== 0 ? dc : b.id.localeCompare(a.id);
    });
  }, [entries, timeScope, selectedMonth, tagFilter]);

  const groupedByMonth = useMemo(() => {
    const groups: { key: string; label: string; items: { entry: TimelineEntry; flatIdx: number }[] }[] = [];
    const map = new Map<string, { key: string; label: string; items: { entry: TimelineEntry; flatIdx: number }[] }>();
    filteredEntries.forEach((entry, flatIdx) => {
      const key = formatMonthKey(entry.date);
      let grp = map.get(key);
      if (!grp) {
        grp = { key, label: formatMonthLabel(entry.date), items: [] };
        map.set(key, grp);
        groups.push(grp);
      }
      grp.items.push({ entry, flatIdx });
    });
    return groups;
  }, [filteredEntries]);

  async function handleFileSelect(e: React.ChangeEvent<HTMLInputElement>) {
    const files = Array.from(e.target.files ?? []);
    if (files.length === 0) return;
    const validFiles = files.filter(
      (f) =>
        f.type.startsWith('image/') ||
        f.type.startsWith('video/') ||
        /\.(mp4|mov|webm|heic|jpg|jpeg|png|webp)$/i.test(f.name)
    );
    if (validFiles.length === 0) {
      setErrorMsg('请选择常见照片（JPG / PNG / WebP / HEIC）或视频（MP4 / MOV / WebM）。');
      return;
    }
    setErrorMsg('');
    setProcessing(true);
    try {
      const batch: typeof pendingImages = [];
      for (const file of validFiles.slice(0, 12)) {
        const isVideo =
          file.type.startsWith('video/') || /\.(mp4|mov|webm)$/i.test(file.name);
        const sizeKB = Math.max(1, Math.round(file.size / 1024));

        if (isVideo) {
          const objUrl = URL.createObjectURL(file);
          batch.push({
            kind: 'video',
            rawFile: file,
            previewUrl: objUrl,
            origSizeKB: sizeKB,
            cleanedSizeKB: sizeKB,
            imageDims: `视频 · ${formatFileSizeLabel(file.size)}`,
            hash: '',
            exifStripped: false,
            duplicateMatch: null,
          });
          continue;
        }

        const useRaw = keepOriginal || file.size >= 15 * 1024 * 1024;
        if (useRaw) {
          const objUrl = URL.createObjectURL(file);
          let hash = '';
          let best: { title: string; similarity: number } | null = null;
          try {
            if (file.size <= 35 * 1024 * 1024) {
              hash = await computeImageDHash(objUrl);
              for (const entry of entries) {
                const existingHash = entry.pHash || knownHashes[entry.id];
                if (!existingHash) continue;
                const sim = dHashSimilarityPercent(hash, existingHash);
                if (sim >= 82 && (!best || sim > best.similarity)) {
                  best = { title: entry.title, similarity: sim };
                }
              }
            }
          } catch {
            hash = '';
          }
          batch.push({
            kind: 'image',
            rawFile: file,
            previewUrl: objUrl,
            origSizeKB: sizeKB,
            cleanedSizeKB: sizeKB,
            imageDims: `原图 · ${formatFileSizeLabel(file.size)}`,
            hash,
            exifStripped: false,
            duplicateMatch: best,
          });
          continue;
        }

        const result = await stripImageExifLocally(file);
        const hash = await computeImageDHash(result.dataUrl);
        let best: { title: string; similarity: number } | null = null;
        for (const entry of entries) {
          const existingHash = entry.pHash || knownHashes[entry.id];
          if (!existingHash) continue;
          const sim = dHashSimilarityPercent(hash, existingHash);
          if (sim >= 82 && (!best || sim > best.similarity)) {
            best = { title: entry.title, similarity: sim };
          }
        }
        batch.push({
          kind: 'image',
          scrubbedDataUrl: result.dataUrl,
          previewUrl: result.dataUrl,
          origSizeKB: result.originalSizeKB,
          cleanedSizeKB: result.cleanedSizeKB,
          imageDims: `${result.width} × ${result.height}`,
          hash,
          exifStripped: true,
          duplicateMatch: best,
        });
      }
      setPendingImages((prev) => [...prev, ...batch].slice(0, 12));
    } catch {
      setErrorMsg('媒体文件读取失败，建议勾选「保留原图直传」后重试。');
    } finally {
      setProcessing(false);
      e.target.value = '';
    }
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!canWrite) return;
    if (!title.trim() && pendingImages.length === 0) {
      setErrorMsg('请选择照片或视频，或给这一刻起个简短的标题。');
      return;
    }
    setSaving(true);
    setErrorMsg('');
    setUploadStatus('');
    setUploadProgress(0);
    try {
      const dateStr = getTodayLocalStr();
      const monthLabel = formatMonthLabel(dateStr);
      const baseTitle = title.trim() || defaultAgeLabel;

      if (pendingImages.length === 0) {
        onAddEntry({
          id: `tl-${Date.now()}`,
          date: dateStr,
          monthLabel,
          ageTag: ageTag.trim() || defaultAgeLabel,
          title: baseTitle,
          note: note.trim() || '安静归档于家里的小米 10 Pro。',
          exifStripped: true,
          originalSizeKB: 0,
          encryptedSizeKB: 2,
          tags: ['日常'],
          hearts: 0,
          deviceId: 'local-browser',
        });
      } else {
        for (let i = 0; i < pendingImages.length; i++) {
          const item = pendingImages[i];
          const id = `tl-${Date.now()}-${i}`;
          const itemTitle =
            pendingImages.length > 1 ? `${baseTitle} (${i + 1}/${pendingImages.length})` : baseTitle;

          if (item.rawFile) {
            setUploadStatus(`正在上传第 ${i + 1}/${pendingImages.length} 项…`);
            const saved = await saveMediaFile(id, item.rawFile, setUploadProgress);
            onAddEntry({
              id,
              date: dateStr,
              monthLabel,
              ageTag: ageTag.trim() || defaultAgeLabel,
              title: itemTitle,
              note:
                note.trim() ||
                (saved.mediaKind === 'video'
                  ? '成长视频片段，直存于小米家庭主机硬盘。'
                  : '原图无损直传保留完整画质，安放于小米家庭主机。'),
              imageUrl: saved.ref,
              imageAlt: itemTitle,
              mediaType: saved.mediaKind,
              mediaMime: saved.mime,
              exifStripped: false,
              originalSizeKB: item.origSizeKB,
              encryptedSizeKB: item.cleanedSizeKB,
              tags: saved.mediaKind === 'video' ? ['视频'] : ['原图'],
              pHash: item.hash || undefined,
              hearts: 0,
              deviceId: 'local-browser',
            });
          } else if (item.scrubbedDataUrl) {
            const mediaRef = await saveMediaDataUrl(id, item.scrubbedDataUrl);
            onAddEntry({
              id,
              date: dateStr,
              monthLabel,
              ageTag: ageTag.trim() || defaultAgeLabel,
              title: itemTitle,
              note: note.trim() || '安静归档于家里的小米 10 Pro。',
              imageUrl: mediaRef,
              imageAlt: itemTitle,
              mediaType: 'image',
              mediaMime: 'image/jpeg',
              exifStripped: true,
              originalSizeKB: item.origSizeKB,
              encryptedSizeKB: Math.round(item.cleanedSizeKB * 1.006) + 2,
              tags: ['日常'],
              pHash: item.hash || undefined,
              hearts: 0,
              deviceId: 'local-browser',
            });
          }
          if (item.previewUrl.startsWith('blob:')) {
            URL.revokeObjectURL(item.previewUrl);
          }
        }
      }

      setTitle('');
      setNote('');
      setPendingImages([]);
      setUploadStatus('');
      setUploadProgress(0);
      setErrorMsg('');
      setOpen(false);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : '保存失败，请检查主机连接或存储空间后重试。');
    } finally {
      setSaving(false);
    }
  }

  const [leadEntry, ...restEntries] = filteredEntries;

  return (
    <div className="space-y-6 sm:space-y-8">
      {/* Row 1: Album-style view mode + time scope + primary add button */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2">
          {/* Time scope switcher */}
          <div className="inline-flex items-center gap-0.5 p-1 rounded-lg bg-[var(--surface-muted)] text-xs shrink-0">
            {(
              [
                { id: 'all', label: '全部' },
                { id: 'week', label: '本周' },
                { id: 'month', label: '按月' },
              ] as const
            ).map((s) => (
              <button
                key={s.id}
                type="button"
                onClick={() => {
                  setTimeScope(s.id);
                  if (s.id === 'month' && selectedMonth === 'all' && monthOptions[0]) {
                    setSelectedMonth(monthOptions[0].key);
                  }
                }}
                className={`px-3 py-1.5 rounded-md font-medium cursor-pointer transition-colors whitespace-nowrap ${
                  timeScope === s.id
                    ? 'bg-[var(--surface)] text-[var(--ink)] shadow-sm'
                    : 'text-[var(--ink-muted)] hover:text-[var(--ink)]'
                }`}
              >
                {s.label}
              </button>
            ))}
          </div>

          {/* Grid vs Story mode toggle (iPhone/Xiaomi album style vs journal) */}
          <div className="inline-flex items-center gap-0.5 p-1 rounded-lg bg-[var(--surface-muted)] text-xs shrink-0">
            <button
              type="button"
              onClick={() => setViewMode('grid')}
              aria-label="相册图墙视图"
              className={`inline-flex items-center gap-1 px-2.5 py-1.5 rounded-md cursor-pointer transition-colors ${
                viewMode === 'grid'
                  ? 'bg-[var(--surface)] text-[var(--ink)] font-medium shadow-sm'
                  : 'text-[var(--ink-muted)] hover:text-[var(--ink)]'
              }`}
            >
              <Grid3X3 className="w-3.5 h-3.5" />
              <span className="hidden sm:inline">图墙</span>
            </button>
            <button
              type="button"
              onClick={() => setViewMode('story')}
              aria-label="图文手记视图"
              className={`inline-flex items-center gap-1 px-2.5 py-1.5 rounded-md cursor-pointer transition-colors ${
                viewMode === 'story'
                  ? 'bg-[var(--surface)] text-[var(--ink)] font-medium shadow-sm'
                  : 'text-[var(--ink-muted)] hover:text-[var(--ink)]'
              }`}
            >
              <LayoutList className="w-3.5 h-3.5" />
              <span className="hidden sm:inline">手记</span>
            </button>
          </div>
        </div>

        {canWrite && (
          <button
            type="button"
            onClick={() => setOpen(true)}
            className="inline-flex items-center gap-1.5 px-3.5 sm:px-4 py-2 rounded-full bg-[var(--ink)] text-[var(--canvas)] text-xs font-medium hover:opacity-90 transition-opacity whitespace-nowrap shrink-0 cursor-pointer"
          >
            <Plus className="w-3.5 h-3.5" />
            <span>上传 / 记此刻</span>
          </button>
        )}
      </div>

      {/* Row 2: Month quick-jump strip when scope=month OR subtle tags */}
      {timeScope === 'month' && monthOptions.length > 0 && (
        <div className="flex flex-wrap items-center gap-2">
          {monthOptions.map((m) => {
            const active = selectedMonth === m.key;
            return (
              <button
                key={m.key}
                type="button"
                onClick={() => setSelectedMonth(m.key)}
                className={`px-3.5 py-1.5 rounded-full text-xs whitespace-nowrap shrink-0 cursor-pointer transition-colors tabular-nums ${
                  active
                    ? 'bg-[var(--accent)] text-white font-medium'
                    : 'bg-[var(--surface-muted)] text-[var(--ink-secondary)] hover:text-[var(--ink)]'
                }`}
              >
                {m.label} ({m.count})
              </button>
            );
          })}
        </div>
      )}

      {allTags.length > 1 && (
        <div className="flex flex-wrap items-center gap-x-4 gap-y-1.5 border-b border-[var(--border)]/70 pb-1">
          {allTags.map((tag) => {
            const active = tagFilter === tag;
            return (
              <button
                key={tag}
                type="button"
                onClick={() => setTagFilter(tag)}
                className={`text-xs pb-1.5 transition-colors whitespace-nowrap shrink-0 cursor-pointer border-b-2 ${
                  active
                    ? 'text-[var(--ink)] font-semibold border-[var(--accent)]'
                    : 'text-[var(--ink-muted)] hover:text-[var(--ink)] border-transparent'
                }`}
              >
                {tag}
              </button>
            );
          })}
        </div>
      )}

      {/* Empty state */}
      {filteredEntries.length === 0 ? (
        <div className="py-16 text-center space-y-4">
          <p className="font-serif text-xl text-[var(--ink)]">这个时间段还没有照片</p>
          <p className="text-sm text-[var(--ink-muted)]">切换查看全部照片，或批量上传几张日常瞬间。</p>
          <button
            type="button"
            onClick={() => {
              setTimeScope('all');
              setSelectedMonth('all');
              setTagFilter('全部');
            }}
            className="px-5 py-2 text-xs rounded-full border border-[var(--border-strong)] text-[var(--ink)] cursor-pointer"
          >
            查看全部照片
          </button>
        </div>
      ) : viewMode === 'grid' ? (
        /* iPhone / Xiaomi Gallery style compact month-grouped photo grid */
        <div className="space-y-8">
          {groupedByMonth.map((group) => (
            <section key={group.key} className="space-y-2.5">
              <div className="sticky top-24 sm:top-16 z-20 bg-[var(--canvas)]/92 backdrop-blur-sm py-1.5 flex items-baseline justify-between">
                <h3 className="font-serif text-base sm:text-lg text-[var(--ink)]">
                  {group.label}
                </h3>
                <span className="text-xs text-[var(--ink-muted)] tabular-nums">
                  {group.items.length} 张
                </span>
              </div>

              <div className="grid grid-cols-3 sm:grid-cols-4 gap-1 sm:gap-1.5">
                {group.items.map(({ entry, flatIdx }) => (
                  <button
                    key={entry.id}
                    type="button"
                    onClick={() => setLightboxIdx(flatIdx)}
                    className="group relative aspect-square rounded-md sm:rounded-lg overflow-hidden bg-[var(--surface-muted)] text-left cursor-pointer focus:outline-none focus:ring-2 focus:ring-[var(--accent)]"
                    aria-label={`查看 ${entry.title}`}
                  >
                    <SafeImage
                      src={entry.imageUrl}
                      alt={entry.imageAlt || entry.title}
                      mediaType={entry.mediaType}
                      compact
                      className="w-full h-full object-cover transition-transform duration-300 group-hover:scale-105"
                      fallbackTitle={entry.title}
                    />
                    <div className="absolute inset-x-0 bottom-0 p-1.5 sm:p-2 bg-gradient-to-t from-black/75 via-black/35 to-transparent flex items-end justify-between gap-1">
                      <span className="text-[11px] font-mono text-white tabular-nums truncate drop-shadow-sm">
                        {entry.date.slice(5)}
                      </span>
                      {(entry.hearts ?? 0) > 0 && (
                        <span className="inline-flex items-center gap-0.5 text-[11px] text-white tabular-nums shrink-0 drop-shadow-sm">
                          <Heart className="w-2.5 h-2.5 fill-current" />
                          {entry.hearts}
                        </span>
                      )}
                    </div>
                  </button>
                ))}
              </div>
            </section>
          ))}
        </div>
      ) : (
        /* Editorial story mode (click photo to open fullscreen lightbox) */
        <div className="space-y-10 sm:space-y-16">
          {leadEntry && (
            <article className="group grid grid-cols-1 lg:grid-cols-12 gap-6 lg:gap-12 items-center">
              {leadEntry.imageUrl &&
                (isVideoMediaRef(leadEntry.imageUrl, leadEntry.mediaType) ? (
                  <div className="relative lg:col-span-7 aspect-[4/3] rounded-2xl overflow-hidden bg-black">
                    <SafeImage
                      src={leadEntry.imageUrl}
                      alt={leadEntry.imageAlt || leadEntry.title}
                      mediaType="video"
                      className="w-full h-full object-contain"
                      fallbackTitle={leadEntry.title}
                    />
                    <button
                      type="button"
                      onClick={() => setLightboxIdx(0)}
                      aria-label={`全屏观看 ${leadEntry.title}`}
                      className="absolute top-3 right-3 p-2 rounded-full bg-black/60 text-white hover:bg-black/80 cursor-pointer"
                    >
                      <Maximize2 className="w-4 h-4" />
                    </button>
                  </div>
                ) : (
                  <button
                    type="button"
                    onClick={() => setLightboxIdx(0)}
                    className="lg:col-span-7 aspect-[4/3] rounded-2xl overflow-hidden bg-[var(--surface-muted)] cursor-zoom-in block w-full"
                  >
                    <SafeImage
                      src={leadEntry.imageUrl}
                      alt={leadEntry.imageAlt || leadEntry.title}
                      mediaType={leadEntry.mediaType}
                      className="w-full h-full object-cover transition-transform duration-500 group-hover:scale-[1.015]"
                      fallbackTitle={leadEntry.title}
                    />
                  </button>
                ))}

              <div className={`${leadEntry.imageUrl ? 'lg:col-span-5' : 'lg:col-span-12'} space-y-4 sm:space-y-5`}>
                <p className="text-xs tracking-widest text-[var(--ink-muted)] tabular-nums">
                  {leadEntry.ageTag} · {leadEntry.date}
                </p>

                <h3 className="font-serif text-2xl sm:text-3xl md:text-[34px] leading-[1.24] text-[var(--ink)]">
                  {leadEntry.title}
                </h3>

                <p className="text-[15px] sm:text-[15.5px] leading-[1.85] sm:leading-[1.9] text-[var(--ink-secondary)]">
                  {leadEntry.note}
                </p>

                <div className="flex items-center justify-between pt-4 border-t border-[var(--border)]">
                  <div className="flex items-center gap-4 text-xs text-[var(--ink-muted)]">
                    <span className="inline-flex items-center gap-1 text-[var(--accent)]">
                      {isVideoMediaRef(leadEntry.imageUrl, leadEntry.mediaType) ? (
                        <>
                          <Film className="w-3.5 h-3.5" />
                          <span>家庭主机高清视频</span>
                        </>
                      ) : (
                        <>
                          <ShieldCheck className="w-3.5 h-3.5" />
                          <span>{leadEntry.exifStripped ? '隐私已脱敏' : '无损原图直存'}</span>
                        </>
                      )}
                    </span>
                    {typeof leadEntry.hearts === 'number' && leadEntry.hearts > 0 && (
                      <span className="inline-flex items-center gap-1 tabular-nums">
                        <Heart className="w-3.5 h-3.5 text-[var(--ink-muted)]" />
                        <span>{leadEntry.hearts}</span>
                      </span>
                    )}
                  </div>

                  {canDelete && (
                    <button
                      type="button"
                      onClick={() => onDeleteEntry(leadEntry.id)}
                      aria-label={`删除 ${leadEntry.title}`}
                      className="text-xs text-[var(--ink-muted)] hover:text-[var(--danger)] transition-colors inline-flex items-center gap-1 cursor-pointer opacity-70 hover:opacity-100"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                      <span>移除</span>
                    </button>
                  )}
                </div>
              </div>
            </article>
          )}

          {restEntries.length > 0 && (
            <div className="grid grid-cols-1 md:grid-cols-2 gap-10 lg:gap-12 pt-10 border-t border-[var(--border)]">
              {restEntries.map((entry, idx) => (
                <article key={entry.id} className="group space-y-4">
                  {entry.imageUrl &&
                    (isVideoMediaRef(entry.imageUrl, entry.mediaType) ? (
                      <div className="relative aspect-[4/3] rounded-2xl overflow-hidden bg-black">
                        <SafeImage
                          src={entry.imageUrl}
                          alt={entry.imageAlt || entry.title}
                          mediaType="video"
                          className="w-full h-full object-contain"
                          fallbackTitle={entry.title}
                        />
                        <button
                          type="button"
                          onClick={() => setLightboxIdx(idx + 1)}
                          aria-label={`全屏观看 ${entry.title}`}
                          className="absolute top-3 right-3 p-2 rounded-full bg-black/60 text-white hover:bg-black/80 cursor-pointer"
                        >
                          <Maximize2 className="w-4 h-4" />
                        </button>
                      </div>
                    ) : (
                      <button
                        type="button"
                        onClick={() => setLightboxIdx(idx + 1)}
                        className="aspect-[4/3] rounded-2xl overflow-hidden bg-[var(--surface-muted)] cursor-zoom-in block w-full"
                      >
                        <SafeImage
                          src={entry.imageUrl}
                          alt={entry.imageAlt || entry.title}
                          mediaType={entry.mediaType}
                          className="w-full h-full object-cover transition-transform duration-500 group-hover:scale-[1.02]"
                          fallbackTitle={entry.title}
                        />
                      </button>
                    ))}

                  <div className="space-y-2">
                    <div className="flex items-center justify-between gap-4">
                      <p className="text-xs tracking-wider text-[var(--ink-muted)] tabular-nums">
                        {entry.ageTag} · {entry.date}
                      </p>
                      {canDelete && (
                        <button
                          type="button"
                          onClick={() => onDeleteEntry(entry.id)}
                          aria-label={`删除 ${entry.title}`}
                          className="p-1.5 -mr-1.5 text-[var(--ink-muted)] hover:text-[var(--danger)] transition-opacity cursor-pointer opacity-60 sm:opacity-0 sm:group-hover:opacity-100 sm:focus:opacity-100"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      )}
                    </div>

                    <h4 className="font-serif text-xl sm:text-2xl leading-snug text-[var(--ink)]">
                      {entry.title}
                    </h4>

                    <p className="text-[14.5px] leading-[1.82] text-[var(--ink-secondary)] line-clamp-3">
                      {entry.note}
                    </p>
                  </div>
                </article>
              ))}
            </div>
          )}
        </div>
      )}

      {/* Quiet local IndexedDB storage footprint hint */}
      <p className="text-[11px] text-[var(--ink-muted)] tabular-nums pt-2">
        离线相册存储：IndexedDB 已存 {storageInfo?.photoCount ?? 0} 张新上传照片
        {storageInfo?.usedMB != null && storageInfo?.quotaMB != null
          ? ` · 浏览器已用 ${storageInfo.usedMB} MB / 约 ${storageInfo.quotaMB} MB`
          : ''}
      </p>

      {/* Fullscreen swipe lightbox */}
      {lightboxIdx !== null && (
        <PhotoLightbox
          entries={filteredEntries}
          index={lightboxIdx}
          canDelete={canDelete}
          onChangeIndex={setLightboxIdx}
          onClose={() => setLightboxIdx(null)}
          onToggleHeart={onToggleHeart}
          onDelete={onDeleteEntry}
        />
      )}

      {/* Mobile Bottom Sheet / Desktop Slide-over Batch Composer */}
      {isOpen && canWrite && (
        <div
          className="fixed inset-0 z-50 flex items-end sm:items-stretch sm:justify-end bg-black/40 backdrop-blur-[2px]"
          role="dialog"
          aria-modal="true"
          aria-label="记下此刻"
          onClick={(e) => {
            if (e.target === e.currentTarget) setOpen(false);
          }}
        >
          <form
            onSubmit={handleSubmit}
            className="w-full sm:max-w-md max-h-[92dvh] sm:max-h-none sm:h-full rounded-t-2xl sm:rounded-none bg-[var(--surface)] border-t sm:border-t-0 sm:border-l border-[var(--border)] p-5 sm:p-7 md:p-8 pb-safe sm:pb-8 flex flex-col justify-between gap-6 overflow-y-auto shadow-2xl"
          >
            <div className="space-y-5 sm:space-y-6">
              <div className="sm:hidden mx-auto w-10 h-1 rounded-full bg-[var(--border-strong)] -mt-1" />
              <div className="flex items-start justify-between gap-4">
                <div className="space-y-1">
                  <h3 className="font-serif text-2xl text-[var(--ink)]">上传照片·视频 / 记此刻</h3>
                  <p className="text-xs text-[var(--ink-muted)]">
                    {isLanConnectedAndUnlocked()
                      ? '已连上小米主机：支持 15MB+ 高像素原图与 MP4/MOV 视频流式直传'
                      : '支持一次多选照片或短视频，本地抹除定位信息后暂存本机'}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => setOpen(false)}
                  aria-label="关闭"
                  className="min-w-[40px] min-h-[40px] -mr-2 inline-flex items-center justify-center rounded-lg text-[var(--ink-muted)] hover:text-[var(--ink)] hover:bg-[var(--surface-muted)] cursor-pointer"
                >
                  <X className="w-5 h-5" />
                </button>
              </div>

              {pendingImages.length > 0 && (
                <div className="space-y-2.5">
                  <div className="grid grid-cols-3 gap-1.5">
                    {pendingImages.map((img, i) => (
                      <div key={i} className="relative aspect-square rounded-lg overflow-hidden bg-[var(--surface-muted)]">
                        {img.kind === 'video' ? (
                          <video src={img.previewUrl} muted playsInline className="w-full h-full object-cover bg-black" />
                        ) : (
                          <img src={img.previewUrl} alt={`待上传 ${i + 1}`} className="w-full h-full object-cover" />
                        )}
                        <button
                          type="button"
                          onClick={() => {
                            if (img.previewUrl.startsWith('blob:')) URL.revokeObjectURL(img.previewUrl);
                            setPendingImages((prev) => prev.filter((_, idx) => idx !== i));
                          }}
                          aria-label="移除该项"
                          className="absolute right-1 top-1 p-1 rounded-full bg-black/60 text-white cursor-pointer"
                        >
                          <X className="w-3 h-3" />
                        </button>
                      </div>
                    ))}
                  </div>
                  <p className="flex items-center gap-1.5 text-xs text-[var(--accent)] tabular-nums">
                    <ShieldCheck className="w-3.5 h-3.5" />
                    <span>已选 {pendingImages.length} 项 · {pendingImages[0].imageDims}</span>
                  </p>
                  {pendingImages[0].hash && pendingImages.length === 1 && (
                    <p className="flex items-center gap-1.5 text-[11px] font-mono text-[var(--ink-muted)]">
                      <Fingerprint className="w-3.5 h-3.5" />
                      <span>指纹 {pendingImages[0].hash}</span>
                    </p>
                  )}
                  {pendingImages.some((p) => p.duplicateMatch) && (
                    <p className="flex items-start gap-1.5 p-2.5 rounded-lg bg-[var(--warn-soft)] text-[var(--warn)] text-xs">
                      <AlertTriangle className="w-3.5 h-3.5 shrink-0 mt-0.5" />
                      <span>
                        检测到与已有照片高度相似，可能为连拍重复图（{pendingImages.find((p) => p.duplicateMatch)?.duplicateMatch?.similarity}%）
                      </span>
                    </p>
                  )}
                </div>
              )}

              <div className="space-y-2.5">
                <label className="block rounded-xl border border-dashed border-[var(--border-strong)] bg-[var(--canvas)] hover:bg-[var(--surface-muted)]/60 transition-colors cursor-pointer py-6 text-center">
                  <div className="flex flex-col items-center justify-center gap-1.5 text-[var(--ink-muted)]">
                    <ImagePlus className="w-6 h-6 text-[var(--accent)]" />
                    <span className="text-xs sm:text-sm text-[var(--ink-secondary)]">
                      {processing
                        ? '正在准备照片或视频…'
                        : pendingImages.length > 0
                          ? '继续添加照片或视频（多选）'
                          : '选择照片或视频（支持 15MB+ 原图与短视频）'}
                    </span>
                  </div>
                  <input
                    type="file"
                    accept="image/*,video/mp4,video/quicktime,video/webm"
                    multiple
                    onChange={handleFileSelect}
                    className="hidden"
                  />
                </label>

                <label className="flex items-center gap-2 text-xs text-[var(--ink-muted)] cursor-pointer select-none">
                  <input
                    type="checkbox"
                    checked={keepOriginal}
                    onChange={(e) => setKeepOriginal(e.target.checked)}
                    className="w-4 h-4 accent-[var(--accent)]"
                  />
                  <span>保留原图直传（不压缩画质；超过 15MB 大图或视频自动直传）</span>
                </label>
              </div>

              {saving && uploadStatus && (
                <div className="space-y-1.5">
                  <div className="h-1.5 w-full rounded-full bg-[var(--surface-muted)] overflow-hidden">
                    <div
                      className="h-full bg-[var(--accent)] transition-all duration-150"
                      style={{ width: `${uploadProgress}%` }}
                    />
                  </div>
                  <p className="text-[11px] text-[var(--ink-muted)] tabular-nums">
                    {uploadStatus} {uploadProgress > 0 ? `${uploadProgress}%` : ''}
                  </p>
                </div>
              )}

              <div className="space-y-4">
                <input
                  type="text"
                  value={title}
                  onChange={(e) => setTitle(e.target.value)}
                  placeholder="给这一刻起个标题..."
                  className="w-full pb-2.5 border-b border-[var(--border-strong)] bg-transparent font-serif text-xl text-[var(--ink)] placeholder:text-[var(--ink-muted)]/60 focus:outline-none focus:border-[var(--accent)]"
                />
                <input
                  type="text"
                  value={ageTag}
                  onChange={(e) => setAgeTag(e.target.value)}
                  placeholder={defaultAgeLabel}
                  className="w-full pb-2 border-b border-[var(--border)] bg-transparent text-base sm:text-sm text-[var(--ink-secondary)] focus:outline-none focus:border-[var(--accent)]"
                />
                <textarea
                  rows={3}
                  value={note}
                  onChange={(e) => setNote(e.target.value)}
                  placeholder="写下一句以后翻看时会微笑的话..."
                  className="w-full p-0 bg-transparent text-base sm:text-[15px] leading-relaxed text-[var(--ink-secondary)] placeholder:text-[var(--ink-muted)]/60 focus:outline-none resize-none"
                />
              </div>

              {errorMsg && <p className="text-xs text-[var(--danger)]">{errorMsg}</p>}
            </div>

            <div className="pt-4 border-t border-[var(--border)] flex items-center gap-3">
              <button
                type="button"
                onClick={() => setOpen(false)}
                className="flex-1 py-3 rounded-full border border-[var(--border-strong)] text-sm text-[var(--ink)] cursor-pointer"
              >
                取消
              </button>
              <button
                type="submit"
                disabled={processing || saving}
                className="flex-1 py-3 rounded-full bg-[var(--accent)] text-[var(--accent-ink)] text-sm font-medium hover:bg-[var(--accent-hover)] cursor-pointer disabled:opacity-50"
              >
                {saving
                  ? '保存中…'
                  : pendingImages.length > 1
                    ? `归档 ${pendingImages.length} 张`
                    : '收藏到相册'}
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}
