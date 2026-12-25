/**
 * Hybrid media vault for offline LAN/PWA usage and Xiaomi 10 Pro disk sync.
 * - When connected to the Xiaomi 10 Pro server, raw Files/Blobs (15MB+ photos & 500MB+ videos)
 *   stream straight to `/api/media/upload` without base64 inflation.
 * - When offline, scrubbed photos and compact clips fallback to IndexedDB (`idb:<key>`).
 */

import {
  deleteMediaFromServer,
  getCachedServerBlobUrl,
  isLanAuthActive,
  isLanConnectedAndUnlocked,
  isServerMediaRef,
  uploadMediaFileToServer,
  uploadMediaThumbToServer,
  uploadMediaToServer,
} from './lanSync';

const DB_NAME = 'shiguang-media-v1';
const STORE_NAME = 'photos';
const DB_VERSION = 1;
export const IDB_PREFIX = 'idb:';
const OFFLINE_IDB_MAX_BYTES = 35 * 1024 * 1024;

let dbPromise: Promise<IDBDatabase> | null = null;
const MAX_MEMORY_CACHE_ITEMS = 120;
const memoryCache = new Map<string, string>();

function setMemoryCache(key: string, value: string): void {
  if (memoryCache.has(key)) {
    const prev = memoryCache.get(key);
    if (prev && prev !== value && prev.startsWith('blob:')) {
      URL.revokeObjectURL(prev);
    }
    memoryCache.delete(key);
  }
  memoryCache.set(key, value);
  while (memoryCache.size > MAX_MEMORY_CACHE_ITEMS) {
    const oldestKey = memoryCache.keys().next().value;
    if (!oldestKey) break;
    const oldestVal = memoryCache.get(oldestKey);
    if (oldestVal && oldestVal.startsWith('blob:')) {
      URL.revokeObjectURL(oldestVal);
    }
    memoryCache.delete(oldestKey);
  }
}

function openMediaDb(): Promise<IDBDatabase> {
  if (dbPromise) return dbPromise;
  dbPromise = new Promise((resolve, reject) => {
    if (typeof window === 'undefined' || !window.indexedDB) {
      reject(new Error('IndexedDB unavailable'));
      return;
    }
    const req = window.indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(STORE_NAME)) {
        db.createObjectStore(STORE_NAME);
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => {
      dbPromise = null;
      reject(req.error || new Error('IndexedDB open failed'));
    };
  });
  return dbPromise;
}

export function isIdbMediaRef(url?: string): boolean {
  return Boolean(url && url.startsWith(IDB_PREFIX));
}

export function getCachedMediaUrl(url?: string): string | undefined {
  if (!url) return undefined;
  if (isIdbMediaRef(url)) {
    return memoryCache.get(url.slice(IDB_PREFIX.length));
  }
  if (isServerMediaRef(url)) {
    return memoryCache.get(url) || getCachedServerBlobUrl(url) || (isLanAuthActive() ? undefined : url);
  }
  return url;
}

export async function saveMediaDataUrl(id: string, dataUrl: string): Promise<string> {
  const safeKey = id.replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 64) || `img_${Date.now()}`;
  setMemoryCache(safeKey, dataUrl);

  // Keep local IndexedDB copy for instant offline preview
  let localRef = `${IDB_PREFIX}${safeKey}`;
  try {
    const db = await openMediaDb();
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, 'readwrite');
      tx.objectStore(STORE_NAME).put(dataUrl, safeKey);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error || new Error('IndexedDB write failed'));
    });
  } catch {
    localRef = dataUrl;
  }

  // When connected to the Xiaomi 10 Pro local server, persist real bytes on disk
  if (isLanConnectedAndUnlocked()) {
    const uploaded = await uploadMediaToServer(dataUrl, safeKey);
    if (uploaded.ok) {
      setMemoryCache(uploaded.url, dataUrl);
      return uploaded.url;
    }
  }

  return localRef;
}

/**
 * Saves an arbitrary original File / Blob (15MB+ high-res JPEG/HEIC/PNG or MP4/MOV/WebM video).
 * Streams straight to Xiaomi 10 Pro disk when connected; falls back to IndexedDB Blob offline (up to 35MB).
 */
export async function saveMediaFile(
  id: string,
  file: Blob,
  onProgress?: (percent: number) => void,
  thumbBlob?: Blob | null
): Promise<{ ref: string; thumbRef?: string; mediaKind: 'image' | 'video'; mime: string }> {
  const safeKey = id.replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 64) || `med_${Date.now()}`;
  const isVideo = file.type.startsWith('video/');

  if (isLanConnectedAndUnlocked()) {
    const uploaded = await uploadMediaFileToServer(file, safeKey, onProgress);
    if (uploaded.ok) {
      let thumbRef: string | undefined;
      if (thumbBlob && thumbBlob.size > 0) {
        const thumbRes = await uploadMediaThumbToServer(uploaded.id, thumbBlob);
        if (thumbRes.ok) {
          thumbRef = thumbRes.url;
        }
      }
      if (!isVideo && file.size <= 8 * 1024 * 1024) {
        const objUrl = URL.createObjectURL(file);
        setMemoryCache(uploaded.url, objUrl);
      }
      return {
        ref: uploaded.url,
        thumbRef,
        mediaKind: uploaded.mediaKind,
        mime: uploaded.mime,
      };
    }
    throw new Error(uploaded.error || '上传至家庭主机失败，请重试');
  }

  // Offline fallback via IndexedDB Blob
  if (file.size > OFFLINE_IDB_MAX_BYTES) {
    throw new Error(
      `当前未连上家庭主机，超大文件（${(file.size / (1024 * 1024)).toFixed(1)} MB）请连接小米家庭主机后直接上传`
    );
  }

  try {
    const db = await openMediaDb();
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, 'readwrite');
      tx.objectStore(STORE_NAME).put(file, safeKey);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error || new Error('IndexedDB write failed'));
    });
    const objUrl = URL.createObjectURL(file);
    setMemoryCache(safeKey, objUrl);
    onProgress?.(100);
    return {
      ref: `${IDB_PREFIX}${safeKey}`,
      mediaKind: isVideo ? 'video' : 'image',
      mime: file.type || (isVideo ? 'video/mp4' : 'image/jpeg'),
    };
  } catch {
    throw new Error('离线存储空间不足，请先连接小米家庭主机后再上传大文件');
  }
}

export async function loadMediaDataUrl(ref?: string): Promise<string | undefined> {
  if (!ref) return undefined;
  if (!isIdbMediaRef(ref)) return ref;
  const key = ref.slice(IDB_PREFIX.length);
  const cached = memoryCache.get(key);
  if (cached) return cached;

  try {
    const db = await openMediaDb();
    const val = await new Promise<string | Blob | undefined>((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, 'readonly');
      const req = tx.objectStore(STORE_NAME).get(key);
      req.onsuccess = () => resolve(req.result as string | Blob | undefined);
      req.onerror = () => reject(req.error || new Error('IndexedDB read failed'));
    });
    if (typeof val === 'string') {
      setMemoryCache(key, val);
      return val;
    }
    if (val instanceof Blob) {
      const objUrl = URL.createObjectURL(val);
      setMemoryCache(key, objUrl);
      return objUrl;
    }
    return undefined;
  } catch {
    return undefined;
  }
}

export async function loadMediaBlobForUpload(ref?: string): Promise<Blob | string | undefined> {
  if (!ref) return undefined;
  if (!isIdbMediaRef(ref)) return ref;
  const key = ref.slice(IDB_PREFIX.length);
  try {
    const db = await openMediaDb();
    return await new Promise<string | Blob | undefined>((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, 'readonly');
      const req = tx.objectStore(STORE_NAME).get(key);
      req.onsuccess = () => resolve(req.result as string | Blob | undefined);
      req.onerror = () => reject(req.error || new Error('IndexedDB read failed'));
    });
  } catch {
    return undefined;
  }
}

export async function deleteMediaRef(ref?: string): Promise<void> {
  if (!ref) return;
  if (isServerMediaRef(ref)) {
    memoryCache.delete(ref);
    await deleteMediaFromServer(ref);
    return;
  }
  if (!isIdbMediaRef(ref)) return;
  const key = ref.slice(IDB_PREFIX.length);
  const existingUrl = memoryCache.get(key);
  if (existingUrl && existingUrl.startsWith('blob:')) {
    URL.revokeObjectURL(existingUrl);
  }
  memoryCache.delete(key);
  try {
    const db = await openMediaDb();
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, 'readwrite');
      tx.objectStore(STORE_NAME).delete(key);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
  } catch {
    // Ignore cleanup errors
  }
}

export async function getMediaStorageInfo(): Promise<{
  photoCount: number;
  usedMB: number | null;
  quotaMB: number | null;
}> {
  let photoCount = 0;
  try {
    const db = await openMediaDb();
    photoCount = await new Promise<number>((resolve) => {
      const tx = db.transaction(STORE_NAME, 'readonly');
      const req = tx.objectStore(STORE_NAME).count();
      req.onsuccess = () => resolve(req.result || 0);
      req.onerror = () => resolve(0);
    });
  } catch {
    photoCount = 0;
  }

  let usedMB: number | null = null;
  let quotaMB: number | null = null;
  try {
    if (navigator.storage && navigator.storage.estimate) {
      const est = await navigator.storage.estimate();
      if (typeof est.usage === 'number') usedMB = Number((est.usage / (1024 * 1024)).toFixed(1));
      if (typeof est.quota === 'number') quotaMB = Number((est.quota / (1024 * 1024)).toFixed(0));
    }
  } catch {
    // Ignore browsers without storage.estimate
  }

  return { photoCount, usedMB, quotaMB };
}

