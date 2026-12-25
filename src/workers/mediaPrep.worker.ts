/// <reference lib="webworker" />

interface PrepRequest {
  id: number;
  file: Blob;
  maxSide: number;
  quality: number;
  needDHash: boolean;
}

function fitWithin(w: number, h: number, maxSide: number): { width: number; height: number } {
  if (w <= 0 || h <= 0) return { width: maxSide, height: maxSide };
  const scale = w > maxSide || h > maxSide ? maxSide / Math.max(w, h) : 1;
  return {
    width: Math.max(1, Math.round(w * scale)),
    height: Math.max(1, Math.round(h * scale)),
  };
}

async function offscreenToBestBlob(canvas: OffscreenCanvas, quality: number): Promise<Blob | null> {
  try {
    const webp = await canvas.convertToBlob({ type: 'image/webp', quality });
    if (webp && webp.type === 'image/webp' && webp.size > 0) {
      return webp;
    }
  } catch {
    // WebP encoding unsupported in this OffscreenCanvas; fall back to JPEG
  }
  try {
    const jpg = await canvas.convertToBlob({ type: 'image/jpeg', quality });
    return jpg && jpg.size > 0 ? jpg : null;
  } catch {
    return null;
  }
}

function computeDHashFromBitmap(bitmap: ImageBitmap): string {
  const canvas = new OffscreenCanvas(9, 8);
  const ctx = canvas.getContext('2d');
  if (!ctx) return '';
  ctx.drawImage(bitmap, 0, 0, 9, 8);
  const { data } = ctx.getImageData(0, 0, 9, 8);

  const gray: number[] = [];
  for (let i = 0; i < data.length; i += 4) {
    gray.push(0.299 * data[i] + 0.587 * data[i + 1] + 0.114 * data[i + 2]);
  }

  let bits = '';
  for (let row = 0; row < 8; row++) {
    for (let col = 0; col < 8; col++) {
      const left = gray[row * 9 + col];
      const right = gray[row * 9 + col + 1];
      bits += left > right ? '1' : '0';
    }
  }

  let hex = '';
  for (let i = 0; i < 64; i += 4) {
    hex += parseInt(bits.slice(i, i + 4), 2).toString(16);
  }
  return hex.toUpperCase();
}

self.onmessage = async (event: MessageEvent<PrepRequest>) => {
  const { id, file, maxSide, quality, needDHash } = event.data;
  if (typeof createImageBitmap !== 'function' || typeof OffscreenCanvas === 'undefined') {
    self.postMessage({ id, ok: false });
    return;
  }

  let bitmap: ImageBitmap | null = null;
  try {
    bitmap = await createImageBitmap(file);
    const origW = bitmap.width;
    const origH = bitmap.height;
    const target = fitWithin(origW, origH, maxSide);
    const canvas = new OffscreenCanvas(target.width, target.height);
    const ctx = canvas.getContext('2d');
    if (!ctx) {
      self.postMessage({ id, ok: false });
      return;
    }
    ctx.drawImage(bitmap, 0, 0, target.width, target.height);
    const pHash = needDHash ? computeDHashFromBitmap(bitmap) : '';
    bitmap.close();
    bitmap = null;

    const blob = await offscreenToBestBlob(canvas, quality);
    if (!blob) {
      self.postMessage({ id, ok: false });
      return;
    }
    self.postMessage({ id, ok: true, blob, width: origW, height: origH, pHash });
  } catch {
    if (bitmap) {
      try {
        bitmap.close();
      } catch {
        // Ignore close error
      }
    }
    self.postMessage({ id, ok: false });
  }
};
