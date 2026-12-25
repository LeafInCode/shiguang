import { useEffect, useState } from 'react';
import { Download, Film, ImageOff, Play } from 'lucide-react';
import {
  fetchMediaBlobUrl,
  isLanAuthActive,
  isServerMediaRef,
  resolveMediaDownloadUrl,
  resolveMediaPlayUrl,
} from '../utils/lanSync';
import { getCachedMediaUrl, isIdbMediaRef, loadMediaDataUrl } from '../utils/mediaStore';

interface SafeImageProps {
  src?: string;
  alt: string;
  className?: string;
  fallbackTitle?: string;
  mediaType?: 'image' | 'video';
  compact?: boolean;
}

export function isVideoMediaRef(src?: string, mediaType?: 'image' | 'video'): boolean {
  if (mediaType === 'video') return true;
  if (!src) return false;
  if (src.startsWith('data:video/')) return true;
  if (/\.(mp4|mov|webm)(\?|$)/i.test(src)) return true;
  if (src.startsWith('/api/media/vid_')) return true;
  return false;
}

export function SafeImage({
  src,
  alt,
  className = '',
  fallbackTitle,
  mediaType,
  compact = false,
}: SafeImageProps) {
  const isVideo = isVideoMediaRef(src, mediaType);
  const [resolvedSrc, setResolvedSrc] = useState<string | undefined>(() => {
    if (!src) return undefined;
    if (isVideo && isServerMediaRef(src)) {
      return resolveMediaPlayUrl(src);
    }
    return getCachedMediaUrl(src);
  });
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    setFailed(false);
    if (!src) {
      setResolvedSrc(undefined);
      return;
    }

    if (isIdbMediaRef(src)) {
      const cached = getCachedMediaUrl(src);
      if (cached) {
        setResolvedSrc(cached);
        return;
      }
      let active = true;
      loadMediaDataUrl(src).then((url) => {
        if (!active) return;
        if (url) setResolvedSrc(url);
        else setFailed(true);
      });
      return () => {
        active = false;
      };
    }

    if (isServerMediaRef(src)) {
      if (isVideo) {
        // Stream directly via native <video> + HTTP Range (206 Partial Content) + ?mt= media ticket
        setResolvedSrc(resolveMediaPlayUrl(src));
        return;
      }
      const cached = getCachedMediaUrl(src);
      if (cached && !isLanAuthActive()) {
        setResolvedSrc(cached);
        return;
      }
      if (cached && (cached.startsWith('blob:') || cached.startsWith('data:'))) {
        setResolvedSrc(cached);
        return;
      }
      let active = true;
      fetchMediaBlobUrl(src).then((blobUrl) => {
        if (!active) return;
        if (blobUrl) setResolvedSrc(blobUrl);
        else setFailed(true);
      });
      return () => {
        active = false;
      };
    }

    setResolvedSrc(src);
  }, [src, isVideo]);

  if (!src || failed) {
    const downloadUrl =
      failed && !compact && isServerMediaRef(src) ? resolveMediaDownloadUrl(src) : undefined;
    return (
      <div
        className={`flex flex-col items-center justify-center gap-2 bg-[var(--surface-muted)] text-[var(--ink-muted)] p-4 sm:p-6 text-center ${className}`}
        role="img"
        aria-label={alt}
      >
        {isVideo ? <Film className="w-5 h-5 opacity-60" /> : <ImageOff className="w-5 h-5 opacity-60" />}
        <span className="text-xs font-serif">{fallbackTitle || alt}</span>
        {failed && !compact && (
          <span className="text-[11px] opacity-75 max-w-[240px]">
            当前浏览器暂不支持预览此格式（如 HEIC/HEVC）
          </span>
        )}
        {downloadUrl && (
          <a
            href={downloadUrl}
            download
            onClick={(e) => e.stopPropagation()}
            className="mt-1 inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full bg-[var(--surface)] border border-[var(--border-strong)] text-[11px] font-medium text-[var(--ink)] hover:opacity-85 cursor-pointer"
          >
            <Download className="w-3.5 h-3.5" />
            <span>下载原件查看</span>
          </a>
        )}
      </div>
    );
  }

  if (!resolvedSrc) {
    return (
      <div
        className={`bg-[var(--surface-muted)] animate-pulse ${className}`}
        role="img"
        aria-label={alt}
      />
    );
  }

  if (isVideo) {
    if (compact) {
      return (
        <div className="relative w-full h-full bg-black/90">
          <video
            src={resolvedSrc}
            muted
            playsInline
            preload="metadata"
            onError={() => setFailed(true)}
            className={className}
          />
          <span
            aria-hidden="true"
            className="absolute top-1.5 right-1.5 w-6 h-6 rounded-full bg-black/60 text-white inline-flex items-center justify-center backdrop-blur-[1px]"
          >
            <Play className="w-3 h-3 fill-current ml-0.5" />
          </span>
        </div>
      );
    }

    return (
      <video
        src={resolvedSrc}
        controls
        playsInline
        preload="metadata"
        aria-label={alt}
        onClick={(e) => e.stopPropagation()}
        onError={() => setFailed(true)}
        className={`min-h-[200px] bg-black ${className}`}
      />
    );
  }

  return (
    <img
      src={resolvedSrc}
      alt={alt}
      loading="lazy"
      referrerPolicy="no-referrer"
      onError={() => setFailed(true)}
      className={className}
    />
  );
}

