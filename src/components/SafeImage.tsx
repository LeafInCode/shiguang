import { useEffect, useState } from 'react';
import { Download, Film, ImageOff, Play } from 'lucide-react';
import {
  isServerMediaRef,
  resolveMediaDownloadUrl,
  resolveMediaPlayUrl,
} from '../utils/lanSync';
import { getCachedMediaUrl, isIdbMediaRef, loadMediaDataUrl } from '../utils/mediaStore';

interface SafeImageProps {
  src?: string;
  thumbSrc?: string;
  alt: string;
  className?: string;
  fallbackTitle?: string;
  mediaType?: 'image' | 'video';
  compact?: boolean;
  priority?: boolean;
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
  thumbSrc,
  alt,
  className = '',
  fallbackTitle,
  mediaType,
  compact = false,
  priority = false,
}: SafeImageProps) {
  const isVideo = isVideoMediaRef(src, mediaType);
  // In grid/card feeds (or when a video poster exists for compact cards), prefer lightweight thumbSrc first!
  const effectiveThumb = thumbSrc ? resolveMediaPlayUrl(thumbSrc) : undefined;
  const effectivePrimary = src
    ? isServerMediaRef(src)
      ? resolveMediaPlayUrl(src)
      : src
    : undefined;

  // Compact video cards with a thumbSrc render as fast <img> + Play icon (0 <video> decoders in grid!)
  const renderVideoAsPosterImg = isVideo && compact && Boolean(effectiveThumb);

  const [resolvedIdbSrc, setResolvedIdbSrc] = useState<string | undefined>(() => {
    if (!src || !isIdbMediaRef(src)) return undefined;
    return getCachedMediaUrl(src);
  });
  const [thumbFailed, setThumbFailed] = useState(false);
  const [primaryFailed, setPrimaryFailed] = useState(false);
  const [fullLoaded, setFullLoaded] = useState(false);

  useEffect(() => {
    setThumbFailed(false);
    setPrimaryFailed(false);
    setFullLoaded(false);

    if (!src || !isIdbMediaRef(src)) {
      setResolvedIdbSrc(undefined);
      return;
    }

    const cached = getCachedMediaUrl(src);
    if (cached) {
      setResolvedIdbSrc(cached);
      return;
    }
    let active = true;
    loadMediaDataUrl(src).then((url) => {
      if (!active) return;
      if (url) setResolvedIdbSrc(url);
      else setPrimaryFailed(true);
    });
    return () => {
      active = false;
    };
  }, [src, thumbSrc]);

  const activePrimaryUrl = isIdbMediaRef(src) ? resolvedIdbSrc : effectivePrimary;

  if (!src || primaryFailed) {
    const downloadUrl =
      primaryFailed && !compact && isServerMediaRef(src) ? resolveMediaDownloadUrl(src) : undefined;
    return (
      <div
        className={`flex flex-col items-center justify-center gap-2 bg-[var(--surface-muted)] text-[var(--ink-muted)] p-4 sm:p-6 text-center ${className}`}
        role="img"
        aria-label={alt}
      >
        {isVideo ? <Film className="w-5 h-5 opacity-60" /> : <ImageOff className="w-5 h-5 opacity-60" />}
        <span className="text-xs font-serif">{fallbackTitle || alt}</span>
        {primaryFailed && !compact && (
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

  // Video poster thumbnail inside compact grid (zero <video> decoder overhead)
  if (renderVideoAsPosterImg && !thumbFailed && effectiveThumb) {
    return (
      <div className="relative w-full h-full bg-black/90">
        <img
          src={effectiveThumb}
          alt={alt}
          loading={priority ? 'eager' : 'lazy'}
          fetchPriority={priority ? 'high' : 'auto'}
          decoding="async"
          referrerPolicy="no-referrer"
          onError={() => setThumbFailed(true)}
          className={className}
        />
        <span
          aria-hidden="true"
          className="absolute top-1.5 right-1.5 w-6 h-6 rounded-full bg-black/60 text-white inline-flex items-center justify-center"
        >
          <Play className="w-3 h-3 fill-current ml-0.5" />
        </span>
      </div>
    );
  }

  // Waiting on IndexedDB read
  if (isIdbMediaRef(src) && !activePrimaryUrl) {
    return (
      <div
        className={`bg-[var(--surface-muted)] ${className}`}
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
            src={activePrimaryUrl}
            muted
            playsInline
            preload="metadata"
            onError={() => setPrimaryFailed(true)}
            className={className}
          />
          <span
            aria-hidden="true"
            className="absolute top-1.5 right-1.5 w-6 h-6 rounded-full bg-black/60 text-white inline-flex items-center justify-center"
          >
            <Play className="w-3 h-3 fill-current ml-0.5" />
          </span>
        </div>
      );
    }

    return (
      <video
        src={activePrimaryUrl}
        poster={!thumbFailed ? effectiveThumb : undefined}
        controls
        playsInline
        preload="metadata"
        aria-label={alt}
        onClick={(e) => e.stopPropagation()}
        onError={() => setPrimaryFailed(true)}
        className={`min-h-[200px] bg-black ${className}`}
      />
    );
  }

  // Progressive Lightbox / full-size view ONLY (!compact): show crisp cached thumb immediately, layer original on top.
  // Compact photo-wall grid tiles MUST NEVER eagerly download 10-30MB originals over the thumbnail!
  if (
    !compact &&
    priority &&
    effectiveThumb &&
    !thumbFailed &&
    activePrimaryUrl &&
    activePrimaryUrl !== effectiveThumb
  ) {
    return (
      <div className="relative w-full h-full flex items-center justify-center">
        {!fullLoaded && (
          <img
            src={effectiveThumb}
            alt={alt}
            fetchPriority="high"
            decoding="async"
            referrerPolicy="no-referrer"
            onError={() => setThumbFailed(true)}
            className={`${className} opacity-95`}
          />
        )}
        <img
          src={activePrimaryUrl}
          alt={alt}
          loading="eager"
          decoding="async"
          referrerPolicy="no-referrer"
          onLoad={() => setFullLoaded(true)}
          onError={() => {
            // If full-res format (e.g. HEIC) fails on desktop, keep showing WebP/JPG thumb cleanly!
            if (thumbFailed) setPrimaryFailed(true);
            else setFullLoaded(false);
          }}
          className={`${className} ${fullLoaded ? '' : 'absolute inset-0 opacity-0 pointer-events-none'}`}
        />
      </div>
    );
  }

  // Standard grid / card image: native <img> with loading="lazy" + decoding="async" + immutable HTTP cache
  const displayImgUrl = !thumbFailed && effectiveThumb ? effectiveThumb : activePrimaryUrl;

  return (
    <img
      src={displayImgUrl}
      alt={alt}
      loading={priority ? 'eager' : 'lazy'}
      fetchPriority={priority ? 'high' : 'auto'}
      decoding="async"
      referrerPolicy="no-referrer"
      onError={() => {
        if (!thumbFailed && effectiveThumb && displayImgUrl === effectiveThumb) {
          setThumbFailed(true);
        } else {
          setPrimaryFailed(true);
        }
      }}
      className={className}
    />
  );
}
