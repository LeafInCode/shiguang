import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  Film,
  Fingerprint,
  Grid3X3,
  Heart,
  ImagePlus,
  LayoutList,
  Maximize2,
  PencilLine,
  Plus,
  ShieldCheck,
  Trash2,
  X,
} from 'lucide-react';
import { TimelineEntry } from '../data/sandboxSeed';
import { formatFileSizeLabel, stripImageExifLocally } from '../utils/crypto';
import {
  computeFastFileHash,
  dHashSimilarityPercent,
} from '../utils/vaultCrypto';
import {
  compareTimelineEntriesDesc,
  computeBabyAgeTag,
  formatEntryDateTime,
  formatMonthKey,
  formatMonthLabel,
  getTodayLocalStr,
  nowHHMM,
  offsetLocalYmd,
} from '../utils/dateLocal';
import {
  isLanConnectedAndUnlocked,
  isServerMediaRef,
  uploadMediaThumbToServer,
} from '../utils/lanSync';
import {
  extractMediaCaptureDateTime,
  getTimestampSourceLabel,
  TimestampSource,
} from '../utils/mediaMetadata';
import { createVideoPosterBlob, prepareImageInBackground } from '../utils/mediaThumb';
import { getMediaStorageInfo, saveMediaDataUrl, saveMediaFile } from '../utils/mediaStore';
import { isVideoMediaRef, SafeImage } from './SafeImage';
import { PhotoLightbox } from './PhotoLightbox';
import { TimelineEditSheet } from './TimelineEditSheet';
import { VirtualFixedRowList, VirtualVariableList } from './WindowedVirtualList';

type PhotoViewMode = 'grid' | 'story';
type TimeScope = 'all' | 'week' | 'month';

const MAX_BATCH_FILES = 30;
const RAW_AUTO_THRESHOLD_BYTES = 15 * 1024 * 1024;

interface PendingBatchItem {
  uid: string;
  kind: 'image' | 'video';
  rawFile: File;
  thumbBlob: Blob | null;
  previewUrl: string;
  origSizeKB: number;
  imageDims: string;
  hash: string;
  fileHash: string;
  captureDate: string;
  captureTime: string;
  timeSource: TimestampSource;
  duplicateMatch: { title: string; similarity: number } | null;
}

interface TimelineSandboxProps {
  entries: TimelineEntry[];
  totalCount?: number;
  monthCounts?: Array<{ key: string; count: number }> | null;
  hasMore?: boolean;
  loadingMore?: boolean;
  onLoadMore?: () => void | Promise<void>;
  onLoadMonth?: (monthKey: string) => void | Promise<void>;
  defaultAgeDays?: number;
  birthDate?: string;
  canWrite: boolean;
  canDelete: boolean;
  composerOpen?: boolean;
  onComposerOpenChange?: (open: boolean) => void;
  onAddEntry: (entry: TimelineEntry) => void;
  onUpdateEntry?: (entry: TimelineEntry) => void;
  onToggleHeart?: (id: string) => void;
  onDeleteEntry: (id: string) => void;
}

export function TimelineSandbox({
  entries,
  totalCount,
  monthCounts,
  hasMore = false,
  loadingMore = false,
  onLoadMore,
  onLoadMonth,
  defaultAgeDays,
  birthDate,
  canWrite,
  canDelete,
  composerOpen,
  onComposerOpenChange,
  onAddEntry,
  onUpdateEntry,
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
  const [lightboxEntryId, setLightboxEntryId] = useState<string | null>(null);
  const [editingEntry, setEditingEntry] = useState<TimelineEntry | null>(null);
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
  const [keepOriginal, setKeepOriginal] = useState(true);
  const [pendingImages, setPendingImages] = useState<PendingBatchItem[]>([]);
  const [batchOverrideDate, setBatchOverrideDate] = useState('');
  const [prepStatus, setPrepStatus] = useState('');
  const [skippedDupNotice, setSkippedDupNotice] = useState('');
  const [errorMsg, setErrorMsg] = useState('');
  const [processing, setProcessing] = useState(false);
  const [saving, setSaving] = useState(false);
  const [uploadStatus, setUploadStatus] = useState('');
  const [uploadProgress, setUploadProgress] = useState(0);
  const [gridCols, setGridCols] = useState<number>(() =>
    typeof window !== 'undefined' && window.innerWidth >= 640 ? 4 : 3
  );
  const [storyCols, setStoryCols] = useState<number>(() =>
    typeof window !== 'undefined' && window.innerWidth >= 768 ? 2 : 1
  );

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
    if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return;
    const smMq = window.matchMedia('(min-width: 640px)');
    const mdMq = window.matchMedia('(min-width: 768px)');
    const updateCols = () => {
      setGridCols(smMq.matches ? 4 : 3);
      setStoryCols(mdMq.matches ? 2 : 1);
    };
    updateCols();
    smMq.addEventListener?.('change', updateCols);
    mdMq.addEventListener?.('change', updateCols);
    return () => {
      smMq.removeEventListener?.('change', updateCols);
      mdMq.removeEventListener?.('change', updateCols);
    };
  }, []);

  const loadMoreSentinelRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (!hasMore || loadingMore || !onLoadMore) return;
    if (timeScope === 'month' && selectedMonth !== 'all') return;
    const node = loadMoreSentinelRef.current;
    if (!node || typeof IntersectionObserver === 'undefined') return;
    const observer = new IntersectionObserver(
      (obsEntries) => {
        if (obsEntries.some((item) => item.isIntersecting)) {
          void onLoadMore();
        }
      },
      { rootMargin: '600px 0px' }
    );
    observer.observe(node);
    return () => observer.disconnect();
  }, [hasMore, loadingMore, onLoadMore, timeScope, selectedMonth, entries.length]);

  useEffect(() => {
    if (timeScope === 'month' && selectedMonth !== 'all' && onLoadMonth) {
      void onLoadMonth(selectedMonth);
    }
  }, [timeScope, selectedMonth, onLoadMonth]);

  const monthCountLookup = useMemo(() => {
    const map = new Map<string, number>();
    if (Array.isArray(monthCounts)) {
      for (const m of monthCounts) map.set(m.key, m.count);
    }
    return map;
  }, [monthCounts]);

  const monthOptions = useMemo(() => {
    const map = new Map<string, { key: string; label: string; count: number }>();
    if (Array.isArray(monthCounts) && monthCounts.length > 0) {
      for (const m of monthCounts) {
        map.set(m.key, { key: m.key, label: formatMonthLabel(`${m.key}-01`), count: m.count });
      }
    }
    entries.forEach((e) => {
      const key = formatMonthKey(e.date);
      const existing = map.get(key);
      if (existing) {
        if (!monthCountLookup.has(key)) existing.count += 1;
      } else {
        map.set(key, { key, label: formatMonthLabel(e.date), count: 1 });
      }
    });
    return Array.from(map.values()).sort((a, b) => b.key.localeCompare(a.key));
  }, [entries, monthCounts, monthCountLookup]);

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
    return [...list].sort(compareTimelineEntriesDesc);
  }, [entries, timeScope, selectedMonth, tagFilter]);

  const groupedByMonth = useMemo(() => {
    const groups: { key: string; label: string; items: TimelineEntry[] }[] = [];
    const map = new Map<string, { key: string; label: string; items: TimelineEntry[] }>();
    filteredEntries.forEach((entry) => {
      const key = formatMonthKey(entry.date);
      let grp = map.get(key);
      if (!grp) {
        grp = { key, label: formatMonthLabel(entry.date), items: [] };
        map.set(key, grp);
        groups.push(grp);
      }
      grp.items.push(entry);
    });
    return groups;
  }, [filteredEntries]);

  type VirtualGridRow =
    | { kind: 'header'; key: string; label: string; count: number; isFirstGroup: boolean }
    | { kind: 'tiles'; key: string; items: TimelineEntry[] };

  const virtualGridRows = useMemo<VirtualGridRow[]>(() => {
    const rows: VirtualGridRow[] = [];
    groupedByMonth.forEach((group, groupIdx) => {
      const serverMonthCount =
        tagFilter === '全部' && timeScope !== 'week' ? monthCountLookup.get(group.key) : undefined;
      rows.push({
        kind: 'header',
        key: `hdr:${group.key}`,
        label: group.label,
        count: serverMonthCount ?? group.items.length,
        isFirstGroup: groupIdx === 0,
      });
      for (let i = 0; i < group.items.length; i += gridCols) {
        rows.push({
          kind: 'tiles',
          key: `row:${group.key}:${i}`,
          items: group.items.slice(i, i + gridCols),
        });
      }
    });
    return rows;
  }, [groupedByMonth, gridCols]);

  const activeLightboxIdx = useMemo(() => {
    if (!lightboxEntryId) return null;
    const idx = filteredEntries.findIndex((e) => e.id === lightboxEntryId);
    return idx >= 0 ? idx : null;
  }, [lightboxEntryId, filteredEntries]);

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
    const availableSlots = Math.max(0, MAX_BATCH_FILES - pendingImages.length);
    if (availableSlots === 0) {
      setErrorMsg(`单次最多排队 ${MAX_BATCH_FILES} 项，请先保存当前队列后再继续添加。`);
      e.target.value = '';
      return;
    }
    const slice = validFiles.slice(0, availableSlots);
    setErrorMsg(
      validFiles.length > availableSlots
        ? `本次已选取前 ${availableSlots} 项（单次上限 ${MAX_BATCH_FILES} 项）`
        : ''
    );
    setProcessing(true);
    setSkippedDupNotice('');
    try {
      const existingExactSet = new Set(entries.map((item) => item.fileHash).filter(Boolean) as string[]);
      const seenExactHashes = new Set<string>(
        pendingImages.map((item) => item.fileHash).filter(Boolean)
      );
      const batchVisualHashes: { title: string; pHash: string }[] = pendingImages
        .filter((item) => item.kind === 'image' && item.hash)
        .map((item) => ({ title: `${item.captureDate} 队列照片`, pHash: item.hash }));

      const batch: PendingBatchItem[] = [];
      let skippedExactCount = 0;

      for (let idx = 0; idx < slice.length; idx++) {
        const file = slice[idx];
        setPrepStatus(`正在检测去重与拍摄时间 (${idx + 1}/${slice.length})…`);
        const isVideo =
          file.type.startsWith('video/') || /\.(mp4|mov|webm)$/i.test(file.name);
        const sizeKB = Math.max(1, Math.round(file.size / 1024));
        const [fileHash, meta] = await Promise.all([
          computeFastFileHash(file).catch(() => ''),
          extractMediaCaptureDateTime(file),
        ]);

        if (fileHash && (existingExactSet.has(fileHash) || seenExactHashes.has(fileHash))) {
          skippedExactCount += 1;
          continue;
        }
        if (fileHash) {
          seenExactHashes.add(fileHash);
        }

        const uid = `pending-${Date.now()}-${idx}-${Math.random().toString(36).slice(2, 6)}`;

        if (isVideo) {
          const posterBlob = await createVideoPosterBlob(file, 720, 0.82);
          const previewUrl = posterBlob ? URL.createObjectURL(posterBlob) : '';
          batch.push({
            uid,
            kind: 'video',
            rawFile: file,
            thumbBlob: posterBlob,
            previewUrl,
            origSizeKB: sizeKB,
            imageDims: `视频 · ${formatFileSizeLabel(file.size)}`,
            hash: '',
            fileHash,
            captureDate: meta.date,
            captureTime: meta.time,
            timeSource: meta.source,
            duplicateMatch: null,
          });
          continue;
        }

        const prepped = await prepareImageInBackground(file, 720, 0.82, true);
        const previewUrl = prepped ? URL.createObjectURL(prepped.blob) : URL.createObjectURL(file);
        const imageDims =
          prepped && prepped.width > 0
            ? `${prepped.width} × ${prepped.height}`
            : formatFileSizeLabel(file.size);

        const hash = prepped?.pHash || '';
        let best: { title: string; similarity: number } | null = null;
        if (hash) {
          for (const entry of entries) {
            const existingHash = entry.pHash;
            if (!existingHash) continue;
            const sim = dHashSimilarityPercent(hash, existingHash);
            if (sim >= 82 && (!best || sim > best.similarity)) {
              best = { title: entry.title, similarity: sim };
            }
          }
          for (const peer of batchVisualHashes) {
            const sim = dHashSimilarityPercent(hash, peer.pHash);
            if (sim >= 82 && (!best || sim > best.similarity)) {
              best = { title: peer.title, similarity: sim };
            }
          }
          batchVisualHashes.push({ title: `${meta.date} 待传图`, pHash: hash });
        }

        batch.push({
          uid,
          kind: 'image',
          rawFile: file,
          thumbBlob: prepped?.blob ?? null,
          previewUrl,
          origSizeKB: sizeKB,
          imageDims,
          hash,
          fileHash,
          captureDate: meta.date,
          captureTime: meta.time,
          timeSource: meta.source,
          duplicateMatch: best,
        });
      }

      if (skippedExactCount > 0) {
        setSkippedDupNotice(
          `已自动过滤 ${skippedExactCount} 份完全相同的重复照片或视频（已在相册或本次队列中）`
        );
      }

      if (batch.length > 0) {
        setPendingImages((prev) =>
          [...prev, ...batch]
            .slice(0, MAX_BATCH_FILES)
            .sort((a, b) => {
              const dc = b.captureDate.localeCompare(a.captureDate);
              return dc !== 0 ? dc : b.captureTime.localeCompare(a.captureTime);
            })
        );
      }
    } catch {
      setErrorMsg('媒体文件读取失败，建议勾选「保留原图直传」后重试。');
    } finally {
      setPrepStatus('');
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
      const customBaseTitle = title.trim();

      if (pendingImages.length === 0) {
        const dateStr = getTodayLocalStr();
        const timeStr = nowHHMM();
        const computedAge = birthDate
          ? computeBabyAgeTag(birthDate, dateStr)
          : ageTag.trim() || defaultAgeLabel;
        onAddEntry({
          id: `tl-${Date.now()}`,
          date: dateStr,
          time: timeStr,
          monthLabel: formatMonthLabel(dateStr),
          ageTag: computedAge,
          title: customBaseTitle || computedAge,
          note: note.trim() || '安静归档于家里的小米 10 Pro。',
          exifStripped: true,
          originalSizeKB: 0,
          encryptedSizeKB: 2,
          tags: ['日常'],
          hearts: 0,
          deviceId: 'local-browser',
        });
      } else {
        const queue = [...pendingImages];
        const total = queue.length;
        const progressArr = new Array<number>(total).fill(0);
        let nextIndex = 0;
        let completedCount = 0;
        let abortedError: unknown = null;

        const updateAggregateProgress = (idx: number, pct: number, label: string) => {
          progressArr[idx] = pct;
          const sum = progressArr.reduce((acc, v) => acc + v, 0);
          setUploadProgress(Math.min(100, Math.round(sum / total)));
          setUploadStatus(label);
        };

        const runWorker = async () => {
          while (!abortedError) {
            const i = nextIndex++;
            if (i >= total) return;
            const item = queue[i];
            const id = `tl-${Date.now()}-${i}`;
            const itemDate = item.captureDate || getTodayLocalStr();
            const itemTime = item.captureTime || nowHHMM();
            const itemMonthLabel = formatMonthLabel(itemDate);
            const itemAgeTag = birthDate
              ? computeBabyAgeTag(birthDate, itemDate)
              : ageTag.trim() || defaultAgeLabel;
            const itemTitle = customBaseTitle
              ? total > 1
                ? `${customBaseTitle} (${i + 1}/${total})`
                : customBaseTitle
              : `${itemAgeTag}${item.kind === 'video' ? '小视频' : '日常'}`;

            const shouldUseRaw =
              item.kind === 'video' || keepOriginal || item.rawFile.size >= RAW_AUTO_THRESHOLD_BYTES;

            if (shouldUseRaw) {
              updateAggregateProgress(
                i,
                5,
                `正在并发上传（已完成 ${completedCount}/${total} 项）…`
              );
              const saved = await saveMediaFile(
                id,
                item.rawFile,
                (pct) =>
                  updateAggregateProgress(
                    i,
                    pct,
                    `正在并发上传（已完成 ${completedCount}/${total} 项）…`
                  ),
                item.thumbBlob
              );
              onAddEntry({
                id,
                date: itemDate,
                time: itemTime,
                monthLabel: itemMonthLabel,
                ageTag: itemAgeTag,
                title: itemTitle,
                note:
                  note.trim() ||
                  (saved.mediaKind === 'video'
                    ? '成长视频片段，直存于小米家庭主机硬盘。'
                    : '原图无损直传保留完整画质，安放于小米家庭主机。'),
                imageUrl: saved.ref,
                thumbUrl: saved.thumbRef,
                imageAlt: itemTitle,
                mediaType: saved.mediaKind,
                mediaMime: saved.mime,
                exifStripped: false,
                originalSizeKB: item.origSizeKB,
                encryptedSizeKB: item.origSizeKB,
                tags: saved.mediaKind === 'video' ? ['视频'] : ['原图'],
                pHash: item.hash || undefined,
                fileHash: item.fileHash || undefined,
                hearts: 0,
                deviceId: 'local-browser',
              });
            } else {
              updateAggregateProgress(
                i,
                40,
                `正在处理并上传（已完成 ${completedCount}/${total} 项）…`
              );
              const cleaned = await stripImageExifLocally(item.rawFile);
              const mediaRef = await saveMediaDataUrl(id, cleaned.dataUrl);
              let thumbRef: string | undefined;
              if (item.thumbBlob && isServerMediaRef(mediaRef)) {
                const thumbRes = await uploadMediaThumbToServer(mediaRef, item.thumbBlob);
                if (thumbRes.ok) thumbRef = thumbRes.url;
              }
              onAddEntry({
                id,
                date: itemDate,
                time: itemTime,
                monthLabel: itemMonthLabel,
                ageTag: itemAgeTag,
                title: itemTitle,
                note: note.trim() || '已在本地抹除定位信息，并按拍摄时间归入时间线。',
                imageUrl: mediaRef,
                thumbUrl: thumbRef,
                imageAlt: itemTitle,
                mediaType: 'image',
                mediaMime: 'image/jpeg',
                exifStripped: true,
                originalSizeKB: cleaned.originalSizeKB,
                encryptedSizeKB: Math.round(cleaned.cleanedSizeKB * 1.006) + 2,
                tags: ['日常'],
                pHash: item.hash || undefined,
                fileHash: item.fileHash || undefined,
                hearts: 0,
                deviceId: 'local-browser',
              });
            }

            completedCount += 1;
            updateAggregateProgress(
              i,
              100,
              `已完成 ${completedCount}/${total} 项上传…`
            );
            if (item.previewUrl.startsWith('blob:')) {
              URL.revokeObjectURL(item.previewUrl);
            }
            setPendingImages((prev) => prev.filter((p) => p.uid !== item.uid));
          }
        };

        const workerCount = total > 1 ? Math.min(2, total) : 1;
        await Promise.all(
          Array.from({ length: workerCount }, () =>
            runWorker().catch((err) => {
              if (!abortedError) abortedError = err;
            })
          )
        );
        if (abortedError) throw abortedError;
      }

      setTitle('');
      setNote('');
      setBatchOverrideDate('');
      setPendingImages([]);
      setSkippedDupNotice('');
      setUploadStatus('');
      setUploadProgress(0);
      setErrorMsg('');
      setOpen(false);
    } catch (err) {
      setErrorMsg(
        err instanceof Error
          ? `${err.message}（已完成部分已保留，可点保存继续上传剩余项）`
          : '保存中断，已完成部分已保留，请重试剩余项。'
      );
    } finally {
      setSaving(false);
    }
  }

  const [leadEntry, ...restEntries] = filteredEntries;
  const storyRows = useMemo(() => {
    const rows: TimelineEntry[][] = [];
    for (let i = 0; i < restEntries.length; i += storyCols) {
      rows.push(restEntries.slice(i, i + storyCols));
    }
    return rows;
  }, [restEntries, storyCols]);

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
        /* Windowed virtualized month-grouped photo grid (constant DOM node count even for 10,000+ photos) */
        <VirtualFixedRowList
          rows={virtualGridRows}
          getRowKey={(row) => row.key}
          isStickyRow={(row) => row.kind === 'header'}
          overscanPx={360}
          getRowHeight={(row, containerWidth, viewportWidth) => {
            if (row.kind === 'header') {
              return row.isFirstGroup ? 44 : 68;
            }
            const gap = viewportWidth >= 640 ? 6 : 4;
            const tile = Math.max(72, Math.floor((containerWidth - gap * (gridCols - 1)) / gridCols));
            return tile + gap;
          }}
          renderRow={(row, rowIndex, _containerWidth, _viewportWidth, isPinned) => {
            if (row.kind === 'header') {
              return (
                <div
                  className={`${
                    isPinned ? 'pt-2.5 ' : row.isFirstGroup ? '' : 'pt-6 '
                  }pb-2.5 bg-[var(--canvas)]/96 backdrop-blur-sm border-b border-[var(--border)]/45 mb-2.5 flex items-baseline justify-between`}
                >
                  <h3 className="font-serif text-base sm:text-lg text-[var(--ink)]">{row.label}</h3>
                  <span className="text-xs text-[var(--ink-muted)] tabular-nums">
                    {row.count} 张
                  </span>
                </div>
              );
            }
            return (
              <div className="grid grid-cols-3 sm:grid-cols-4 gap-1 sm:gap-1.5 mb-1 sm:mb-1.5">
                {row.items.map((entry) => (
                  <button
                    key={entry.id}
                    type="button"
                    onClick={() => setLightboxEntryId(entry.id)}
                    className="group relative aspect-square rounded-md sm:rounded-lg overflow-hidden bg-[var(--surface-muted)] text-left cursor-pointer focus:outline-none focus:ring-2 focus:ring-[var(--accent)]"
                    aria-label={`查看 ${entry.title}`}
                  >
                    <SafeImage
                      src={entry.imageUrl}
                      thumbSrc={entry.thumbUrl}
                      alt={entry.imageAlt || entry.title}
                      mediaType={entry.mediaType}
                      compact
                      priority={rowIndex <= 2}
                      className="w-full h-full object-cover md:transition-transform md:duration-300 md:group-hover:scale-[1.03]"
                      fallbackTitle={entry.title}
                    />
                    <div className="absolute inset-x-0 bottom-0 p-1.5 sm:p-2 bg-gradient-to-t from-black/75 via-black/35 to-transparent flex items-end justify-between gap-1">
                      <span className="text-[11px] font-mono text-white tabular-nums truncate drop-shadow-sm">
                        {entry.date.slice(5)}
                        {entry.time ? ` · ${entry.time}` : ''}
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
            );
          }}
        />
      ) : (
        /* Editorial story mode with variable-height sliding-window virtualization */
        <div className="space-y-10 sm:space-y-16">
          {leadEntry && (
            <article className="group grid grid-cols-1 lg:grid-cols-12 gap-6 lg:gap-12 items-center">
              {leadEntry.imageUrl &&
                (isVideoMediaRef(leadEntry.imageUrl, leadEntry.mediaType) ? (
                  <div className="relative lg:col-span-7 aspect-[4/3] rounded-2xl overflow-hidden bg-black">
                    <SafeImage
                      src={leadEntry.imageUrl}
                      thumbSrc={leadEntry.thumbUrl}
                      alt={leadEntry.imageAlt || leadEntry.title}
                      mediaType="video"
                      priority
                      className="w-full h-full object-contain"
                      fallbackTitle={leadEntry.title}
                    />
                    <button
                      type="button"
                      onClick={() => setLightboxEntryId(leadEntry.id)}
                      aria-label={`全屏观看 ${leadEntry.title}`}
                      className="absolute top-3 right-3 p-2 rounded-full bg-black/60 text-white hover:bg-black/80 cursor-pointer"
                    >
                      <Maximize2 className="w-4 h-4" />
                    </button>
                  </div>
                ) : (
                  <button
                    type="button"
                    onClick={() => setLightboxEntryId(leadEntry.id)}
                    className="lg:col-span-7 aspect-[4/3] rounded-2xl overflow-hidden bg-[var(--surface-muted)] cursor-zoom-in block w-full"
                  >
                    <SafeImage
                      src={leadEntry.imageUrl}
                      thumbSrc={leadEntry.thumbUrl}
                      alt={leadEntry.imageAlt || leadEntry.title}
                      mediaType={leadEntry.mediaType}
                      priority
                      className="w-full h-full object-cover md:transition-transform md:duration-500 md:group-hover:scale-[1.015]"
                      fallbackTitle={leadEntry.title}
                    />
                  </button>
                ))}

              <div className={`${leadEntry.imageUrl ? 'lg:col-span-5' : 'lg:col-span-12'} space-y-4 sm:space-y-5`}>
                <p className="text-xs tracking-widest text-[var(--ink-muted)] tabular-nums">
                  {leadEntry.ageTag} · {formatEntryDateTime(leadEntry.date, leadEntry.time)}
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

                  <div className="flex items-center gap-3">
                    {canWrite && onUpdateEntry && (
                      <button
                        type="button"
                        onClick={() => setEditingEntry(leadEntry)}
                        aria-label={`编辑 ${leadEntry.title}`}
                        className="text-xs text-[var(--ink-muted)] hover:text-[var(--ink)] transition-colors inline-flex items-center gap-1 cursor-pointer opacity-75 hover:opacity-100"
                      >
                        <PencilLine className="w-3.5 h-3.5" />
                        <span>编辑</span>
                      </button>
                    )}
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
              </div>
            </article>
          )}

          {storyRows.length > 0 && (
            <div className="pt-10 border-t border-[var(--border)]">
              <VirtualVariableList
                items={storyRows}
                getKey={(row) => row.map((item) => item.id).join(':')}
                estimatedItemHeight={420}
                gapY={44}
                overscanPx={1100}
                directRenderThreshold={8}
                renderItem={(row, rowIdx) => (
                  <div className="grid grid-cols-1 md:grid-cols-2 gap-10 lg:gap-12">
                    {row.map((entry) => (
                      <article key={entry.id} className="group space-y-4">
                        {entry.imageUrl &&
                          (isVideoMediaRef(entry.imageUrl, entry.mediaType) ? (
                            <div className="relative aspect-[4/3] rounded-2xl overflow-hidden bg-black">
                              <SafeImage
                                src={entry.imageUrl}
                                thumbSrc={entry.thumbUrl}
                                alt={entry.imageAlt || entry.title}
                                mediaType="video"
                                priority={rowIdx < 2}
                                className="w-full h-full object-contain"
                                fallbackTitle={entry.title}
                              />
                              <button
                                type="button"
                                onClick={() => setLightboxEntryId(entry.id)}
                                aria-label={`全屏观看 ${entry.title}`}
                                className="absolute top-3 right-3 p-2 rounded-full bg-black/60 text-white hover:bg-black/80 cursor-pointer"
                              >
                                <Maximize2 className="w-4 h-4" />
                              </button>
                            </div>
                          ) : (
                            <button
                              type="button"
                              onClick={() => setLightboxEntryId(entry.id)}
                              className="aspect-[4/3] rounded-2xl overflow-hidden bg-[var(--surface-muted)] cursor-zoom-in block w-full"
                            >
                              <SafeImage
                                src={entry.imageUrl}
                                thumbSrc={entry.thumbUrl}
                                alt={entry.imageAlt || entry.title}
                                mediaType={entry.mediaType}
                                priority={rowIdx < 2}
                                className="w-full h-full object-cover md:transition-transform md:duration-500 md:group-hover:scale-[1.02]"
                                fallbackTitle={entry.title}
                              />
                            </button>
                          ))}

                        <div className="space-y-2">
                          <div className="flex items-center justify-between gap-4">
                            <p className="text-xs tracking-wider text-[var(--ink-muted)] tabular-nums">
                              {entry.ageTag} · {formatEntryDateTime(entry.date, entry.time)}
                            </p>
                            <div className="flex items-center gap-1">
                              {canWrite && onUpdateEntry && (
                                <button
                                  type="button"
                                  onClick={() => setEditingEntry(entry)}
                                  aria-label={`编辑 ${entry.title}`}
                                  className="p-1.5 text-[var(--ink-muted)] hover:text-[var(--ink)] transition-opacity cursor-pointer opacity-60 sm:opacity-0 sm:group-hover:opacity-100 sm:focus:opacity-100"
                                >
                                  <PencilLine className="w-3.5 h-3.5" />
                                </button>
                              )}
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
              />
            </div>
          )}
        </div>
      )}

      {hasMore && !(timeScope === 'month' && selectedMonth !== 'all') && (
        <div
          ref={loadMoreSentinelRef}
          className="pt-4 pb-2 flex flex-col items-center justify-center gap-2"
        >
          <button
            type="button"
            disabled={loadingMore}
            onClick={() => onLoadMore?.()}
            className="px-5 py-2.5 rounded-full border border-[var(--border-strong)] bg-[var(--surface)] text-xs text-[var(--ink)] hover:bg-[var(--surface-muted)] transition-colors cursor-pointer disabled:opacity-60 tabular-nums"
          >
            {loadingMore
              ? '正在加载更多回忆…'
              : `加载更多回忆（已显示 ${entries.length} / ${Math.max(totalCount ?? entries.length, entries.length)}）`}
          </button>
        </div>
      )}

      {loadingMore && timeScope === 'month' && selectedMonth !== 'all' && (
        <p className="py-3 text-center text-xs text-[var(--ink-muted)]">正在加载该月全部照片…</p>
      )}

      {/* Quiet local IndexedDB storage footprint hint */}
      <p className="text-[11px] text-[var(--ink-muted)] tabular-nums pt-2">
        离线相册存储：IndexedDB 已存 {storageInfo?.photoCount ?? 0} 张新上传照片
        {storageInfo?.usedMB != null && storageInfo?.quotaMB != null
          ? ` · 浏览器已用 ${storageInfo.usedMB} MB / 约 ${storageInfo.quotaMB} MB`
          : ''}
      </p>

      {/* Fullscreen swipe lightbox */}
      {activeLightboxIdx !== null && (
        <PhotoLightbox
          entries={filteredEntries}
          index={activeLightboxIdx}
          canEdit={Boolean(canWrite && onUpdateEntry)}
          canDelete={canDelete}
          onChangeIndex={(nextIdx) => {
            setLightboxEntryId(filteredEntries[nextIdx]?.id ?? null);
          }}
          onClose={() => setLightboxEntryId(null)}
          onToggleHeart={onToggleHeart}
          onEdit={(entry) => setEditingEntry(entry)}
          onDelete={(id) => {
            const nextNeighbor =
              filteredEntries[activeLightboxIdx + 1]?.id ??
              filteredEntries[activeLightboxIdx - 1]?.id ??
              null;
            onDeleteEntry(id);
            setLightboxEntryId(nextNeighbor);
          }}
        />
      )}

      {editingEntry && onUpdateEntry && (
        <TimelineEditSheet
          entry={editingEntry}
          birthDate={birthDate}
          onSave={(updated) => {
            onUpdateEntry(updated);
            if (lightboxEntryId === updated.id) {
              setLightboxEntryId(updated.id);
            }
          }}
          onClose={() => setEditingEntry(null)}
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
                <div className="space-y-3">
                  <div className="flex items-center justify-between gap-2 text-xs">
                    <span className="inline-flex items-center gap-1.5 text-[var(--accent)] font-medium tabular-nums">
                      <ShieldCheck className="w-3.5 h-3.5" />
                      <span>已选 {pendingImages.length}/{MAX_BATCH_FILES} 项（已读取拍摄时间）</span>
                    </span>
                    {pendingImages.length > 1 && (
                      <div className="flex items-center gap-1">
                        <input
                          type="date"
                          value={batchOverrideDate}
                          onChange={(e) => setBatchOverrideDate(e.target.value)}
                          aria-label="批量统一日期"
                          className="px-1.5 py-0.5 rounded bg-[var(--canvas)] border border-[var(--border)] text-[11px] text-[var(--ink)]"
                        />
                        <button
                          type="button"
                          disabled={!batchOverrideDate}
                          onClick={() => {
                            if (!batchOverrideDate) return;
                            setPendingImages((prev) =>
                              prev.map((p) => ({
                                ...p,
                                captureDate: batchOverrideDate,
                                timeSource: 'manual',
                              }))
                            );
                          }}
                          className="px-2 py-0.5 rounded bg-[var(--surface-muted)] text-[11px] text-[var(--ink)] disabled:opacity-40 cursor-pointer whitespace-nowrap"
                        >
                          统一日期
                        </button>
                      </div>
                    )}
                  </div>

                  <div className="max-h-[260px] overflow-y-auto space-y-2 pr-0.5">
                    {pendingImages.map((img) => {
                      const itemAge = birthDate
                        ? computeBabyAgeTag(birthDate, img.captureDate)
                        : defaultAgeLabel;
                      return (
                        <div
                          key={img.uid}
                          className="flex items-center gap-2.5 p-2 rounded-xl bg-[var(--canvas)] border border-[var(--border)]"
                        >
                          <div className="relative w-14 h-14 rounded-lg overflow-hidden bg-[var(--surface-muted)] shrink-0">
                            {img.previewUrl ? (
                              <img
                                src={img.previewUrl}
                                alt="待上传"
                                className="w-full h-full object-cover"
                              />
                            ) : (
                              <div className="w-full h-full flex items-center justify-center bg-black/85 text-white">
                                <Film className="w-4 h-4" />
                              </div>
                            )}
                            {img.kind === 'video' && (
                              <span className="absolute left-1 bottom-1 px-1 rounded bg-black/70 text-[9px] text-white">
                                视频
                              </span>
                            )}
                          </div>

                          <div className="flex-1 min-w-0 space-y-1">
                            <div className="flex items-center gap-1.5">
                              <input
                                type="date"
                                value={img.captureDate}
                                disabled={saving}
                                onChange={(e) => {
                                  const nextDate = e.target.value || getTodayLocalStr();
                                  setPendingImages((prev) =>
                                    prev.map((p) =>
                                      p.uid === img.uid
                                        ? { ...p, captureDate: nextDate, timeSource: 'manual' }
                                        : p
                                    )
                                  );
                                }}
                                aria-label="该项拍摄日期"
                                className="min-w-0 flex-1 px-1.5 py-1 rounded bg-[var(--surface)] border border-[var(--border)] text-xs text-[var(--ink)] tabular-nums"
                              />
                              <input
                                type="time"
                                value={img.captureTime}
                                disabled={saving}
                                onChange={(e) => {
                                  const nextTime = e.target.value || nowHHMM();
                                  setPendingImages((prev) =>
                                    prev.map((p) =>
                                      p.uid === img.uid
                                        ? { ...p, captureTime: nextTime, timeSource: 'manual' }
                                        : p
                                    )
                                  );
                                }}
                                aria-label="该项拍摄时刻"
                                className="w-[82px] px-1.5 py-1 rounded bg-[var(--surface)] border border-[var(--border)] text-xs text-[var(--ink)] tabular-nums"
                              />
                            </div>
                            <p className="text-[11px] text-[var(--ink-muted)] truncate tabular-nums">
                              {itemAge} · {img.imageDims} · {getTimestampSourceLabel(img.timeSource)}
                            </p>
                          </div>

                          <button
                            type="button"
                            disabled={saving}
                            onClick={() => {
                              if (img.previewUrl.startsWith('blob:')) {
                                URL.revokeObjectURL(img.previewUrl);
                              }
                              setPendingImages((prev) => prev.filter((p) => p.uid !== img.uid));
                            }}
                            aria-label="移除该项"
                            className="p-1.5 rounded-lg text-[var(--ink-muted)] hover:text-[var(--danger)] hover:bg-[var(--surface-muted)] cursor-pointer shrink-0 disabled:opacity-40"
                          >
                            <X className="w-4 h-4" />
                          </button>
                        </div>
                      );
                    })}
                  </div>

                  {pendingImages[0]?.hash && pendingImages.length === 1 && (
                    <p className="flex items-center gap-1.5 text-[11px] font-mono text-[var(--ink-muted)]">
                      <Fingerprint className="w-3.5 h-3.5" />
                      <span>指纹 {pendingImages[0].hash}</span>
                    </p>
                  )}
                  {pendingImages.some((p) => p.duplicateMatch) && (
                    <div className="flex items-start justify-between gap-2 p-2.5 rounded-lg bg-[var(--warn-soft)] text-[var(--warn)] text-xs">
                      <div className="flex items-start gap-1.5">
                        <AlertTriangle className="w-3.5 h-3.5 shrink-0 mt-0.5" />
                        <span>
                          检测到 {pendingImages.filter((p) => p.duplicateMatch).length} 张高度相似照片（最高{' '}
                          {Math.max(
                            ...pendingImages.map((p) => p.duplicateMatch?.similarity ?? 0)
                          )}
                          %），可能为连拍重复图
                        </span>
                      </div>
                      <button
                        type="button"
                        disabled={saving}
                        onClick={() => {
                          setPendingImages((prev) => {
                            prev.forEach((p) => {
                              if (p.duplicateMatch && p.previewUrl.startsWith('blob:')) {
                                URL.revokeObjectURL(p.previewUrl);
                              }
                            });
                            return prev.filter((p) => !p.duplicateMatch);
                          });
                        }}
                        className="shrink-0 px-2 py-0.5 rounded bg-[var(--surface)] text-[var(--warn)] font-medium hover:opacity-85 cursor-pointer"
                      >
                        一键移除相似图
                      </button>
                    </div>
                  )}
                </div>
              )}

              {skippedDupNotice && (
                <p className="flex items-start gap-1.5 p-2.5 rounded-lg bg-[#e6f1ee] dark:bg-[#1a2c27] text-[#21574b] dark:text-[#8fd0bf] text-xs">
                  <ShieldCheck className="w-3.5 h-3.5 shrink-0 mt-0.5" />
                  <span>{skippedDupNotice}</span>
                </p>
              )}

              <div className="space-y-2.5">
                <label className="block rounded-xl border border-dashed border-[var(--border-strong)] bg-[var(--canvas)] hover:bg-[var(--surface-muted)]/60 transition-colors cursor-pointer py-6 text-center">
                  <div className="flex flex-col items-center justify-center gap-1.5 text-[var(--ink-muted)]">
                    <ImagePlus className="w-6 h-6 text-[var(--accent)]" />
                    <span className="text-xs sm:text-sm text-[var(--ink-secondary)]">
                      {processing
                        ? prepStatus || '正在准备照片或视频…'
                        : pendingImages.length > 0
                          ? `继续添加照片或视频（最多 ${MAX_BATCH_FILES} 项）`
                          : `批量选择照片或视频（最多 ${MAX_BATCH_FILES} 项，自动识别拍摄时间）`}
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
                  <span>默认保留原图直传（不压缩画质；如需省空间或抹除 EXIF 可取消勾选）</span>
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
                  placeholder={
                    pendingImages.length > 1
                      ? '统一标题（选填，留空则按每张拍摄日期自动生成）'
                      : '给这一刻起个标题（选填）...'
                  }
                  className="w-full pb-2.5 border-b border-[var(--border-strong)] bg-transparent font-serif text-xl text-[var(--ink)] placeholder:text-[var(--ink-muted)]/60 focus:outline-none focus:border-[var(--accent)]"
                />
                {pendingImages.length === 0 && (
                  <input
                    type="text"
                    value={ageTag}
                    onChange={(e) => setAgeTag(e.target.value)}
                    placeholder={defaultAgeLabel}
                    className="w-full pb-2 border-b border-[var(--border)] bg-transparent text-base sm:text-sm text-[var(--ink-secondary)] focus:outline-none focus:border-[var(--accent)]"
                  />
                )}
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
