/**
 * Fast client-side thumbnail & video poster generation.
 * Keeps grid/timeline payloads at ~20-35 KB instead of 10-30 MB originals,
 * while preserving lossless originals on the family server.
 */

import { computeImageDHash } from './vaultCrypto';

interface WorkerPrepResult {
  id: number;
  ok: boolean;
  blob?: Blob;
  width?: number;
  height?: number;
  pHash?: string;
}

let sharedWorker: Worker | null = null;
let workerDisabled = false;
let workerSeq = 0;
const workerPending = new Map<number, (res: WorkerPrepResult) => void>();

function getMediaPrepWorker(): Worker | null {
  if (
    workerDisabled ||
    typeof window === 'undefined' ||
    typeof Worker === 'undefined' ||
    typeof OffscreenCanvas === 'undefined'
  ) {
    return null;
  }
  if (sharedWorker) return sharedWorker;
  try {
    const w = new Worker(new URL('../workers/mediaPrep.worker.ts', import.meta.url), {
      type: 'module',
    });
    w.onmessage = (e: MessageEvent<WorkerPrepResult>) => {
      const resolver = workerPending.get(e.data?.id);
      if (resolver) {
        workerPending.delete(e.data.id);
        resolver(e.data);
      }
    };
    w.onerror = () => {
      workerDisabled = true;
      for (const resolver of workerPending.values()) {
        resolver({ id: -1, ok: false });
      }
      workerPending.clear();
      try {
        w.terminate();
      } catch {
        // Ignore termination failure
      }
      sharedWorker = null;
    };
    sharedWorker = w;
    return w;
  } catch {
    workerDisabled = true;
    return null;
  }
}

function canvasToBestBlob(canvas: HTMLCanvasElement, quality = 0.82): Promise<Blob | null> {
  return new Promise((resolve) => {
    canvas.toBlob(
      (webpBlob) => {
        if (webpBlob && webpBlob.type === 'image/webp' && webpBlob.size > 0) {
          resolve(webpBlob);
          return;
        }
        canvas.toBlob(
          (jpgBlob) => resolve(jpgBlob && jpgBlob.size > 0 ? jpgBlob : null),
          'image/jpeg',
          quality
        );
      },
      'image/webp',
      quality
    );
  });
}

function fitWithin(w: number, h: number, maxSide: number): { width: number; height: number } {
  if (w <= 0 || h <= 0) return { width: maxSide, height: maxSide };
  const scale = w > maxSide || h > maxSide ? maxSide / Math.max(w, h) : 1;
  return {
    width: Math.max(1, Math.round(w * scale)),
    height: Math.max(1, Math.round(h * scale)),
  };
}

export async function createImageThumbnailBlob(
  source: Blob | string,
  maxSide = 720,
  quality = 0.82
): Promise<{ blob: Blob; width: number; height: number } | null> {
  if (typeof document === 'undefined') return null;

  // Fast path: createImageBitmap offloads decode from main thread
  if (typeof createImageBitmap === 'function' && source instanceof Blob) {
    try {
      const fullBitmap = await createImageBitmap(source);
      const origW = fullBitmap.width;
      const origH = fullBitmap.height;
      const target = fitWithin(origW, origH, maxSide);
      const canvas = document.createElement('canvas');
      canvas.width = target.width;
      canvas.height = target.height;
      const ctx = canvas.getContext('2d');
      if (!ctx) {
        fullBitmap.close();
        return null;
      }
      ctx.drawImage(fullBitmap, 0, 0, target.width, target.height);
      fullBitmap.close();
      const blob = await canvasToBestBlob(canvas, quality);
      if (!blob) return null;
      return { blob, width: origW, height: origH };
    } catch {
      // Fallback to <img> element decode below
    }
  }

  let tempObjUrl: string | null = null;
  const imgSrc =
    typeof source === 'string'
      ? source
      : ((tempObjUrl = URL.createObjectURL(source)), tempObjUrl);

  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const el = new Image();
      el.crossOrigin = 'anonymous';
      el.decoding = 'async';
      el.onload = () => resolve(el);
      el.onerror = () => reject(new Error('image decode failed'));
      el.src = imgSrc;
    });
    const origW = img.naturalWidth || 0;
    const origH = img.naturalHeight || 0;
    if (!origW || !origH) return null;
    const target = fitWithin(origW, origH, maxSide);
    const canvas = document.createElement('canvas');
    canvas.width = target.width;
    canvas.height = target.height;
    const ctx = canvas.getContext('2d');
    if (!ctx) return null;
    ctx.drawImage(img, 0, 0, target.width, target.height);
    const blob = await canvasToBestBlob(canvas, quality);
    if (!blob) return null;
    return { blob, width: origW, height: origH };
  } catch {
    return null;
  } finally {
    if (tempObjUrl) URL.revokeObjectURL(tempObjUrl);
  }
}

/**
 * Single-decode image prep: runs createImageBitmap + OffscreenCanvas 720px thumbnail + 64-bit dHash
 * inside a background Web Worker when available, with seamless main-thread fallback.
 */
export async function prepareImageInBackground(
  file: Blob,
  maxSide = 720,
  quality = 0.82,
  needDHash = true
): Promise<{ blob: Blob; width: number; height: number; pHash: string } | null> {
  const worker = getMediaPrepWorker();
  if (worker) {
    const id = ++workerSeq;
    const workerRes = await new Promise<WorkerPrepResult>((resolve) => {
      const timer = window.setTimeout(() => {
        if (workerPending.delete(id)) {
          resolve({ id, ok: false });
        }
      }, 15000);
      workerPending.set(id, (res) => {
        window.clearTimeout(timer);
        resolve(res);
      });
      worker.postMessage({ id, file, maxSide, quality, needDHash });
    });
    if (workerRes.ok && workerRes.blob) {
      return {
        blob: workerRes.blob,
        width: workerRes.width || 0,
        height: workerRes.height || 0,
        pHash: workerRes.pHash || '',
      };
    }
  }

  // Fallback to main thread when OffscreenCanvas/Worker cannot decode (e.g. older browsers or exotic format)
  const thumb = await createImageThumbnailBlob(file, maxSide, quality);
  if (!thumb) return null;
  let pHash = '';
  if (needDHash) {
    const objUrl = URL.createObjectURL(thumb.blob);
    try {
      pHash = await computeImageDHash(objUrl);
    } catch {
      pHash = '';
    } finally {
      URL.revokeObjectURL(objUrl);
    }
  }
  return { blob: thumb.blob, width: thumb.width, height: thumb.height, pHash };
}

export async function createVideoPosterBlob(
  source: Blob | string,
  maxSide = 720,
  quality = 0.82
): Promise<Blob | null> {
  if (typeof document === 'undefined') return null;

  let tempObjUrl: string | null = null;
  const videoSrc =
    typeof source === 'string'
      ? source
      : ((tempObjUrl = URL.createObjectURL(source)), tempObjUrl);

  const video = document.createElement('video');
  video.muted = true;
  video.playsInline = true;
  video.preload = 'metadata';
  video.crossOrigin = 'anonymous';

  try {
    await new Promise<void>((resolve, reject) => {
      let settled = false;
      let seekAttempted = false;
      const timer = window.setTimeout(() => {
        if (!settled) {
          settled = true;
          reject(new Error('video poster timeout'));
        }
      }, 6000);

      const finish = () => {
        if (!settled) {
          settled = true;
          window.clearTimeout(timer);
          resolve();
        }
      };

      const fail = () => {
        if (!settled) {
          settled = true;
          window.clearTimeout(timer);
          reject(new Error('video load failed'));
        }
      };

      const trySeek = () => {
        if (seekAttempted) return;
        if (video.duration && Number.isFinite(video.duration) && video.duration > 0.35) {
          seekAttempted = true;
          try {
            video.currentTime = Math.min(0.4, video.duration * 0.15);
            return;
          } catch {
            // Fall back to current decoded frame
          }
        }
      };

      video.onloadedmetadata = trySeek;
      video.onloadeddata = () => {
        if (!seekAttempted && video.duration && Number.isFinite(video.duration) && video.duration > 0.35) {
          trySeek();
          return;
        }
        finish();
      };
      video.onseeked = finish;
      video.onerror = fail;
      video.src = videoSrc;
      video.load();
    });

    const w = video.videoWidth || 0;
    const h = video.videoHeight || 0;
    if (!w || !h) return null;

    const target = fitWithin(w, h, maxSide);
    const canvas = document.createElement('canvas');
    canvas.width = target.width;
    canvas.height = target.height;
    const ctx = canvas.getContext('2d');
    if (!ctx) return null;
    ctx.drawImage(video, 0, 0, target.width, target.height);
    return await canvasToBestBlob(canvas, quality);
  } catch {
    return null;
  } finally {
    video.removeAttribute('src');
    video.load();
    if (tempObjUrl) URL.revokeObjectURL(tempObjUrl);
  }
}
