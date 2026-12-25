import { useEffect, useRef, useState } from 'react';
import { AlertTriangle, Camera, Film, ImagePlus, ShieldCheck, X } from 'lucide-react';
import { TimelineEntry } from '../data/sandboxSeed';
import { formatFileSizeLabel, stripImageExifLocally } from '../utils/crypto';
import {
  computeFastFileHash,
  computeImageDHash,
  dHashSimilarityPercent,
} from '../utils/vaultCrypto';
import { computeBabyAgeTag, formatMonthLabel, getTodayLocalStr, nowHHMM } from '../utils/dateLocal';
import { isLanConnectedAndUnlocked } from '../utils/lanSync';
import {
  extractMediaCaptureDateTime,
  getTimestampSourceLabel,
  TimestampSource,
} from '../utils/mediaMetadata';
import { createVideoPosterBlob, prepareImageInBackground } from '../utils/mediaThumb';
import { saveMediaDataUrl, saveMediaFile } from '../utils/mediaStore';
import { useDialogA11y } from '../utils/useDialogA11y';

interface QuickPhotoCaptureSheetProps {
  ageDays: number;
  birthDate?: string;
  todayStr?: string;
  todayCount: number;
  existingEntries?: TimelineEntry[];
  onSave: (entry: TimelineEntry) => void;
  onClose: () => void;
}

const RAW_AUTO_THRESHOLD_BYTES = 15 * 1024 * 1024; // 15 MB

function isVideoFile(file: File): boolean {
  return file.type.startsWith('video/') || /\.(mp4|mov|webm)$/i.test(file.name);
}

export function QuickPhotoCaptureSheet({
  ageDays,
  birthDate,
  todayStr,
  todayCount,
  existingEntries = [],
  onSave,
  onClose,
}: QuickPhotoCaptureSheetProps) {
  useDialogA11y(onClose);
  const activeToday = todayStr || getTodayLocalStr();
  const cameraInputRef = useRef<HTMLInputElement>(null);
  const albumInputRef = useRef<HTMLInputElement>(null);
  const videoInputRef = useRef<HTMLInputElement>(null);

  const [selectedFile, setSelectedFile] = useState<File | null>(null);
  const [mediaKind, setMediaKind] = useState<'image' | 'video'>('image');
  const [keepOriginal, setKeepOriginal] = useState(true);
  const [previewUrl, setPreviewUrl] = useState<string>('');
  const [thumbBlob, setThumbBlob] = useState<Blob | null>(null);
  const [scrubbedDataUrl, setScrubbedDataUrl] = useState<string>('');
  const [origKB, setOrigKB] = useState<number>(0);
  const [cleanKB, setCleanKB] = useState<number>(0);
  const [computedHash, setComputedHash] = useState<string>('');
  const [fileHash, setFileHash] = useState<string>('');
  const [exactDuplicateMatch, setExactDuplicateMatch] = useState<{
    title: string;
    date: string;
  } | null>(null);
  const [duplicateMatch, setDuplicateMatch] = useState<{ title: string; similarity: number } | null>(
    null
  );
  const [captureDate, setCaptureDate] = useState<string>(activeToday);
  const [captureTime, setCaptureTime] = useState<string>(() => nowHHMM());
  const [timeSource, setTimeSource] = useState<TimestampSource>('today');
  const titleTouchedRef = useRef(false);
  const [title, setTitle] = useState<string>(`第 ${ageDays} 天日常`);
  const [note, setNote] = useState<string>('');
  const [processing, setProcessing] = useState(false);
  const [saving, setSaving] = useState(false);
  const [uploadProgress, setUploadProgress] = useState<number>(0);
  const [error, setError] = useState('');

  const resolvedAgeTag = birthDate
    ? computeBabyAgeTag(birthDate, captureDate)
    : `第 ${ageDays} 天`;

  useEffect(() => {
    return () => {
      if (previewUrl.startsWith('blob:')) URL.revokeObjectURL(previewUrl);
    };
  }, [previewUrl]);

  function clearSelection() {
    if (previewUrl.startsWith('blob:')) URL.revokeObjectURL(previewUrl);
    setSelectedFile(null);
    setPreviewUrl('');
    setThumbBlob(null);
    setScrubbedDataUrl('');
    setComputedHash('');
    setFileHash('');
    setExactDuplicateMatch(null);
    setDuplicateMatch(null);
    setCaptureDate(activeToday);
    setCaptureTime(nowHHMM());
    setTimeSource('today');
    if (!titleTouchedRef.current) {
      setTitle(`第 ${ageDays} 天日常`);
    }
    setUploadProgress(0);
    setError('');
  }

  async function processPhoto(file: File, rawMode: boolean) {
    setProcessing(true);
    setError('');
    setDuplicateMatch(null);
    try {
      const sizeKB = Math.max(1, Math.round(file.size / 1024));
      if (rawMode) {
        const prepped = await prepareImageInBackground(file, 720, 0.82, true);
        const displayUrl = prepped ? URL.createObjectURL(prepped.blob) : URL.createObjectURL(file);
        setThumbBlob(prepped?.blob ?? null);
        setPreviewUrl((prev) => {
          if (prev.startsWith('blob:')) URL.revokeObjectURL(prev);
          return displayUrl;
        });
        setScrubbedDataUrl('');
        setOrigKB(sizeKB);
        setCleanKB(sizeKB);
        const hash = prepped?.pHash || '';
        setComputedHash(hash);
        if (hash) {
          let best: { title: string; similarity: number } | null = null;
          for (const entry of existingEntries) {
            if (!entry.pHash) continue;
            const sim = dHashSimilarityPercent(hash, entry.pHash);
            if (sim >= 82 && (!best || sim > best.similarity)) {
              best = { title: entry.title, similarity: sim };
            }
          }
          setDuplicateMatch(best);
        } else {
          setDuplicateMatch(null);
        }
        return;
      }

      const cleaned = await stripImageExifLocally(file);
      const hash = await computeImageDHash(cleaned.dataUrl);
      setPreviewUrl((prev) => {
        if (prev.startsWith('blob:')) URL.revokeObjectURL(prev);
        return cleaned.dataUrl;
      });
      setScrubbedDataUrl(cleaned.dataUrl);
      setOrigKB(cleaned.originalSizeKB);
      setCleanKB(cleaned.cleanedSizeKB);
      setComputedHash(hash);

      let best: { title: string; similarity: number } | null = null;
      for (const entry of existingEntries) {
        if (!entry.pHash) continue;
        const sim = dHashSimilarityPercent(hash, entry.pHash);
        if (sim >= 82 && (!best || sim > best.similarity)) {
          best = { title: entry.title, similarity: sim };
        }
      }
      setDuplicateMatch(best);
    } catch {
      setError('照片处理失败，建议勾选「保留原图直传」重试或换一张图片');
    } finally {
      setProcessing(false);
    }
  }

  async function handleFile(file: File | undefined) {
    if (!file) return;
    setError('');
    setSelectedFile(file);

    const video = isVideoFile(file);
    const [meta, nextFileHash] = await Promise.all([
      extractMediaCaptureDateTime(file),
      computeFastFileHash(file).catch(() => ''),
    ]);
    setFileHash(nextFileHash);
    const exactMatch = nextFileHash
      ? existingEntries.find((entry) => entry.fileHash && entry.fileHash === nextFileHash)
      : undefined;
    setExactDuplicateMatch(
      exactMatch ? { title: exactMatch.title, date: exactMatch.date } : null
    );
    setCaptureDate(meta.date);
    setCaptureTime(meta.time);
    setTimeSource(meta.source);
    const autoAgeTag = birthDate ? computeBabyAgeTag(birthDate, meta.date) : `第 ${ageDays} 天`;
    if (!titleTouchedRef.current) {
      setTitle(video ? `${autoAgeTag}小视频` : `${autoAgeTag}日常`);
    }

    if (video) {
      setMediaKind('video');
      setKeepOriginal(true);
      setScrubbedDataUrl('');
      setComputedHash('');
      setDuplicateMatch(null);
      const objUrl = URL.createObjectURL(file);
      setPreviewUrl((prev) => {
        if (prev.startsWith('blob:')) URL.revokeObjectURL(prev);
        return objUrl;
      });
      const sizeKB = Math.max(1, Math.round(file.size / 1024));
      setOrigKB(sizeKB);
      setCleanKB(sizeKB);
      const poster = await createVideoPosterBlob(file, 720, 0.82);
      setThumbBlob(poster);
      return;
    }

    setMediaKind('image');
    const shouldRaw = keepOriginal || file.size >= RAW_AUTO_THRESHOLD_BYTES;
    if (shouldRaw !== keepOriginal) {
      setKeepOriginal(shouldRaw);
    }
    await processPhoto(file, shouldRaw);
  }

  async function handleToggleRawMode(nextRaw: boolean) {
    setKeepOriginal(nextRaw);
    if (selectedFile && mediaKind === 'image') {
      await processPhoto(selectedFile, nextRaw);
    }
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!previewUrl || !selectedFile) {
      setError('请先拍照、选择图片或录制视频');
      return;
    }
    if (exactDuplicateMatch) {
      setError(
        `相册中已存在完全相同的文件（${exactDuplicateMatch.date} · ${exactDuplicateMatch.title}），已阻止重复上传`
      );
      return;
    }
    setSaving(true);
    setError('');
    setUploadProgress(0);
    try {
      const id = `tl-${Date.now()}`;
      const finalDate = captureDate || activeToday;
      const finalTime = captureTime || nowHHMM();
      const finalAgeTag = birthDate ? computeBabyAgeTag(birthDate, finalDate) : `第 ${ageDays} 天`;
      if (mediaKind === 'video' || keepOriginal || !scrubbedDataUrl) {
        const saved = await saveMediaFile(id, selectedFile, setUploadProgress, thumbBlob);
        const entry: TimelineEntry = {
          id,
          date: finalDate,
          time: finalTime,
          monthLabel: formatMonthLabel(finalDate),
          ageTag: finalAgeTag,
          title: title.trim() || (mediaKind === 'video' ? `${finalAgeTag}小视频` : `${finalAgeTag}日常`),
          note:
            note.trim() ||
            (mediaKind === 'video'
              ? '记录宝宝成长的珍贵动态瞬间，直存在家里的小米主机。'
              : '原图无损直传保留完整画质，安放于小米家庭主机。'),
          imageUrl: saved.ref,
          thumbUrl: saved.thumbRef,
          imageAlt: title.trim() || `${finalAgeTag}宝宝记录`,
          mediaType: saved.mediaKind,
          mediaMime: saved.mime,
          exifStripped: false,
          originalSizeKB: origKB,
          encryptedSizeKB: cleanKB,
          tags: mediaKind === 'video' ? ['每日打卡', '视频'] : ['每日打卡', '原图'],
          pHash: computedHash || undefined,
          fileHash: fileHash || undefined,
          hearts: 0,
        };
        onSave(entry);
        onClose();
        return;
      }

      const mediaRef = await saveMediaDataUrl(id, scrubbedDataUrl);
      const entry: TimelineEntry = {
        id,
        date: finalDate,
        time: finalTime,
        monthLabel: formatMonthLabel(finalDate),
        ageTag: finalAgeTag,
        title: title.trim() || `${finalAgeTag}日常`,
        note: note.trim() || '已在本地抹除拍摄位置与设备信息，并按拍摄时间归入时间线。',
        imageUrl: mediaRef,
        imageAlt: title.trim() || `${finalAgeTag}宝宝照片`,
        mediaType: 'image',
        mediaMime: 'image/jpeg',
        exifStripped: true,
        originalSizeKB: origKB,
        encryptedSizeKB: cleanKB + 16,
        tags: ['每日打卡', '日常'],
        pHash: computedHash || undefined,
        fileHash: fileHash || undefined,
        hearts: 0,
      };
      onSave(entry);
      onClose();
    } catch (err) {
      const msg = err instanceof Error ? err.message : '保存失败，请检查小米主机连接或存储空间后重试';
      setError(msg);
    } finally {
      setSaving(false);
    }
  }

  const hostConnected = isLanConnectedAndUnlocked();

  return (
    <div
      className="fixed inset-0 z-50 flex items-end sm:items-stretch sm:justify-end bg-black/35 backdrop-blur-[2px]"
      onClick={onClose}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-label="记录今日照片或视频"
        onClick={(e) => e.stopPropagation()}
        className="w-full sm:max-w-[440px] max-h-[92dvh] sm:max-h-none sm:h-full rounded-t-2xl sm:rounded-none bg-[var(--canvas)] border-t sm:border-t-0 sm:border-l border-[var(--border)] flex flex-col shadow-2xl overflow-hidden pb-safe sm:pb-0"
      >
        <div className="sm:hidden flex justify-center pt-2.5">
          <span className="w-9 h-1 rounded-full bg-[var(--border-strong)]" />
        </div>
        <div className="px-5 sm:px-6 py-4 sm:py-5 border-b border-[var(--border)] flex items-center justify-between">
          <div>
            <h2 className="font-serif text-xl text-[var(--ink)]">
              {todayCount > 0 ? '再记一条今天的影像' : '拍下今天的第一条影像'}
            </h2>
            <p className="text-xs text-[var(--ink-muted)] mt-0.5 tabular-nums">
              {activeToday} · 今日已留存 {todayCount} 条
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

        <form onSubmit={handleSubmit} className="flex-1 overflow-y-auto px-5 sm:px-6 py-5 sm:py-6 space-y-5">
          {previewUrl ? (
            <div className="space-y-2.5">
              <div className="relative rounded-xl overflow-hidden bg-[var(--surface-muted)] aspect-[4/3]">
                {mediaKind === 'video' ? (
                  <video
                    src={previewUrl}
                    controls
                    playsInline
                    className="w-full h-full object-contain bg-black"
                  />
                ) : (
                  <img
                    src={previewUrl}
                    alt="今日影像预览"
                    className="w-full h-full object-cover"
                  />
                )}
                <button
                  type="button"
                  onClick={clearSelection}
                  aria-label="重选照片或视频"
                  className="absolute right-2.5 top-2.5 p-1.5 rounded-full bg-black/55 text-white hover:bg-black/75 cursor-pointer"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>

              {mediaKind === 'video' && selectedFile ? (
                <p className="inline-flex items-center gap-1.5 text-[11px] text-[var(--accent)]">
                  <Film className="w-3.5 h-3.5" />
                  <span>
                    已就绪视频（{formatFileSizeLabel(selectedFile.size)}）·{' '}
                    {hostConnected ? '将流式直存小米家庭主机硬盘' : '将暂存本机（超过 35MB 建议先连主机）'}
                  </span>
                </p>
              ) : keepOriginal && selectedFile ? (
                <p className="inline-flex items-center gap-1.5 text-[11px] text-[var(--accent)]">
                  <ShieldCheck className="w-3.5 h-3.5" />
                  <span>
                    原图无损直传（{formatFileSizeLabel(selectedFile.size)}，默认不压缩画质）
                  </span>
                </p>
              ) : (
                <p className="inline-flex items-center gap-1.5 text-[11px] text-[#2f7565] dark:text-[#5eb09c]">
                  <ShieldCheck className="w-3.5 h-3.5" />
                  <span>
                    已在本地抹除拍摄位置与设备信息（{origKB} KB → {cleanKB} KB）
                  </span>
                </p>
              )}

              {mediaKind === 'image' && (
                <label className="flex items-center gap-2 text-xs text-[var(--ink-secondary)] cursor-pointer select-none pt-1">
                  <input
                    type="checkbox"
                    checked={keepOriginal}
                    disabled={processing || saving}
                    onChange={(e) => void handleToggleRawMode(e.target.checked)}
                    className="w-4 h-4 accent-[var(--accent)]"
                  />
                  <span>保留原图直传（默认开启，不压缩画质；取消可抹除 EXIF 并压缩）</span>
                </label>
              )}

              {saving && uploadProgress > 0 && (
                <div className="space-y-1">
                  <div className="h-1.5 w-full rounded-full bg-[var(--surface-muted)] overflow-hidden">
                    <div
                      className="h-full bg-[var(--accent)] transition-all duration-150"
                      style={{ width: `${uploadProgress}%` }}
                    />
                  </div>
                  <p className="text-[11px] text-[var(--ink-muted)] tabular-nums">
                    正在上传至家庭主机… {uploadProgress}%
                  </p>
                </div>
              )}

              {exactDuplicateMatch && (
                <p className="flex items-start gap-1.5 p-2.5 rounded-lg bg-[var(--danger-soft)] text-[var(--danger)] text-xs">
                  <AlertTriangle className="w-3.5 h-3.5 shrink-0 mt-0.5" />
                  <span>
                    文件指纹完全一致：相册中已有「{exactDuplicateMatch.title}」（{exactDuplicateMatch.date}），无需重复上传
                  </span>
                </p>
              )}

              {!exactDuplicateMatch && duplicateMatch && (
                <p className="flex items-start gap-1.5 p-2.5 rounded-lg bg-[var(--warn-soft)] text-[var(--warn)] text-xs">
                  <AlertTriangle className="w-3.5 h-3.5 shrink-0 mt-0.5" />
                  <span>
                    与「{duplicateMatch.title}」高度相似（{duplicateMatch.similarity}%），可能是连拍重复图
                  </span>
                </p>
              )}
            </div>
          ) : (
            <div className="space-y-3">
              <div className="grid grid-cols-3 gap-2.5">
                <button
                  type="button"
                  disabled={processing}
                  onClick={() => cameraInputRef.current?.click()}
                  className="aspect-square rounded-xl bg-[var(--accent-soft)] text-[var(--accent)] flex flex-col items-center justify-center gap-2 cursor-pointer hover:opacity-90 transition-opacity"
                >
                  <Camera className="w-6 h-6" />
                  <span className="text-xs font-medium">{processing ? '处理中…' : '立即拍照'}</span>
                </button>
                <button
                  type="button"
                  disabled={processing}
                  onClick={() => albumInputRef.current?.click()}
                  className="aspect-square rounded-xl bg-[var(--surface-muted)] text-[var(--ink)] flex flex-col items-center justify-center gap-2 cursor-pointer hover:opacity-85 transition-opacity"
                >
                  <ImagePlus className="w-6 h-6 text-[var(--ink-secondary)]" />
                  <span className="text-xs font-medium text-center px-1">相册选图 / 原图</span>
                </button>
                <button
                  type="button"
                  disabled={processing}
                  onClick={() => videoInputRef.current?.click()}
                  className="aspect-square rounded-xl bg-[var(--surface-muted)] text-[var(--ink)] flex flex-col items-center justify-center gap-2 cursor-pointer hover:opacity-85 transition-opacity"
                >
                  <Film className="w-6 h-6 text-[var(--ink-secondary)]" />
                  <span className="text-xs font-medium">录 / 选视频</span>
                </button>
              </div>
              <label className="flex items-center gap-2 text-xs text-[var(--ink-muted)] cursor-pointer select-none">
                <input
                  type="checkbox"
                  checked={keepOriginal}
                  onChange={(e) => setKeepOriginal(e.target.checked)}
                  className="w-4 h-4 accent-[var(--accent)]"
                />
                <span>默认保留原图直传（不压缩画质，直接存入私人家庭主机）</span>
              </label>
            </div>
          )}

          {/* Hidden native inputs: camera capture, album picker (photo+video), video picker */}
          <input
            ref={cameraInputRef}
            type="file"
            accept="image/*"
            capture="environment"
            onChange={(e) => {
              void handleFile(e.target.files?.[0]);
              e.target.value = '';
            }}
            className="hidden"
          />
          <input
            ref={albumInputRef}
            type="file"
            accept="image/*,video/mp4,video/quicktime,video/webm"
            onChange={(e) => {
              void handleFile(e.target.files?.[0]);
              e.target.value = '';
            }}
            className="hidden"
          />
          <input
            ref={videoInputRef}
            type="file"
            accept="video/mp4,video/quicktime,video/webm"
            onChange={(e) => {
              void handleFile(e.target.files?.[0]);
              e.target.value = '';
            }}
            className="hidden"
          />

          {selectedFile && (
            <div className="rounded-xl bg-[var(--surface)] border border-[var(--border)] p-3 space-y-2">
              <div className="flex items-center justify-between gap-2 text-xs">
                <span className="text-[var(--ink-secondary)] font-medium">
                  拍摄时间（{resolvedAgeTag}）
                </span>
                <span className="text-[11px] text-[var(--accent)]">
                  {getTimestampSourceLabel(timeSource)}
                </span>
              </div>
              <div className="grid grid-cols-2 gap-2">
                <input
                  type="date"
                  value={captureDate}
                  onChange={(e) => {
                    const nextDate = e.target.value || activeToday;
                    setCaptureDate(nextDate);
                    setTimeSource('manual');
                    if (!titleTouchedRef.current) {
                      const nextAge = birthDate ? computeBabyAgeTag(birthDate, nextDate) : `第 ${ageDays} 天`;
                      setTitle(mediaKind === 'video' ? `${nextAge}小视频` : `${nextAge}日常`);
                    }
                  }}
                  aria-label="拍摄日期"
                  className="w-full px-2.5 py-1.5 rounded-lg bg-[var(--canvas)] border border-[var(--border)] text-base sm:text-xs text-[var(--ink)] focus:outline-none focus:border-[var(--accent)]"
                />
                <input
                  type="time"
                  value={captureTime}
                  onChange={(e) => {
                    setCaptureTime(e.target.value || nowHHMM());
                    setTimeSource('manual');
                  }}
                  aria-label="拍摄时刻"
                  className="w-full px-2.5 py-1.5 rounded-lg bg-[var(--canvas)] border border-[var(--border)] text-base sm:text-xs text-[var(--ink)] focus:outline-none focus:border-[var(--accent)]"
                />
              </div>
            </div>
          )}

          <label className="block space-y-1.5 text-xs">
            <span className="text-[var(--ink-secondary)]">标题</span>
            <input
              type="text"
              value={title}
              onChange={(e) => {
                titleTouchedRef.current = true;
                setTitle(e.target.value);
              }}
              className="w-full px-3 py-2 rounded-lg bg-[var(--surface)] border border-[var(--border)] text-base sm:text-sm text-[var(--ink)] focus:outline-none focus:border-[var(--accent)]"
            />
          </label>

          <label className="block space-y-1.5 text-xs">
            <span className="text-[var(--ink-secondary)]">配一句话（选填）</span>
            <textarea
              rows={3}
              value={note}
              onChange={(e) => setNote(e.target.value)}
              placeholder="比如：今天刚洗完澡笑得特别开心"
              className="w-full px-3 py-2 rounded-lg bg-[var(--surface)] border border-[var(--border)] text-base sm:text-sm text-[var(--ink)] placeholder:text-[var(--ink-muted)] focus:outline-none focus:border-[var(--accent)] resize-none"
            />
          </label>

          {error && <p className="text-xs text-[var(--danger)]">{error}</p>}

          <div className="pt-3 flex items-center justify-end gap-2.5">
            <button
              type="button"
              onClick={onClose}
              className="px-4 py-2 rounded-lg text-xs font-medium text-[var(--ink-secondary)] hover:bg-[var(--surface-muted)] cursor-pointer"
            >
              取消
            </button>
            <button
              type="submit"
              disabled={!previewUrl || processing || saving || Boolean(exactDuplicateMatch)}
              className="px-5 py-2 rounded-lg bg-[var(--ink)] text-[var(--canvas)] text-xs font-medium cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed hover:opacity-90"
            >
              {saving
                ? '上传保存中…'
                : captureDate === activeToday
                  ? '保存到今日时光'
                  : '归入成长时间线'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}

