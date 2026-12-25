/**
 * Lightweight client bridge for the Xiaomi 10 Pro local Node + SQLite server.
 * Session bearer tokens and media tickets are kept strictly in JS memory (never written to localStorage).
 */

export type LanSessionRole = 'admin' | 'elder';

export interface ServerStats {
  collectionCount: number;
  mediaCount: number;
  videoCount?: number;
  mediaBytes: number;
  sqliteBytes: number;
  dataDir: string;
  maxMediaMB?: number;
}

export interface ServerHealthResponse {
  ok: boolean;
  engine: string;
  authEnabled: boolean;
  elderPasscodeEnabled?: boolean;
  needsSetup: boolean;
  envPasscode: boolean;
  stats: ServerStats;
}

export interface RemoteStateRecord {
  key: string;
  value: unknown;
  version: number;
  updatedAt: string;
}

let sessionToken = '';
let mediaTicket = '';
let sessionRole: LanSessionRole = 'admin';
let serverAvailable = false;
let serverAuthEnabled = false;
let serverElderPasscodeEnabled = false;
let serverAuthenticated = false;

export function getLanToken(): string {
  return sessionToken;
}

export function setLanToken(token: string): void {
  sessionToken = token;
}

export function getLanRole(): LanSessionRole {
  return sessionRole;
}

export function isLanConnectedAndUnlocked(): boolean {
  return serverAvailable && (!serverAuthEnabled || serverAuthenticated);
}

export function isLanAuthActive(): boolean {
  return serverAuthEnabled;
}

export function isLanElderPasscodeEnabled(): boolean {
  return serverElderPasscodeEnabled;
}

function buildAuthHeaders(extra?: Record<string, string>): Record<string, string> {
  const headers: Record<string, string> = {
    'X-Requested-With': 'XMLHttpRequest',
    ...(extra || {}),
  };
  if (sessionToken) {
    headers.Authorization = `Bearer ${sessionToken}`;
  }
  return headers;
}

async function fetchWithTimeout(url: string, init: RequestInit, timeoutMs = 2500): Promise<Response> {
  const controller = new AbortController();
  const timer = window.setTimeout(() => controller.abort(), timeoutMs);
  try {
    return await fetch(url, {
      cache: 'no-store',
      credentials: 'same-origin',
      ...init,
      signal: controller.signal,
    });
  } finally {
    window.clearTimeout(timer);
  }
}

export async function probeLanServer(): Promise<{
  available: boolean;
  authEnabled: boolean;
  elderPasscodeEnabled: boolean;
  needsSetup: boolean;
  envPasscode: boolean;
  authenticated: boolean;
  role: LanSessionRole | null;
  stats?: ServerStats;
}> {
  try {
    const res = await fetchWithTimeout(
      '/api/health',
      { method: 'GET', headers: buildAuthHeaders() },
      2500
    );
    if (!res.ok) {
      serverAvailable = false;
      return {
        available: false,
        authEnabled: false,
        elderPasscodeEnabled: false,
        needsSetup: false,
        envPasscode: false,
        authenticated: false,
        role: null,
      };
    }
    const health = (await res.json()) as ServerHealthResponse;
    if (!health?.ok) {
      serverAvailable = false;
      return {
        available: false,
        authEnabled: false,
        elderPasscodeEnabled: false,
        needsSetup: false,
        envPasscode: false,
        authenticated: false,
        role: null,
      };
    }

    let authenticated = !health.authEnabled;
    let role: LanSessionRole | null = health.authEnabled ? null : 'admin';

    if (health.authEnabled) {
      // Check both in-memory bearer and HttpOnly cookie session
      const authRes = await fetchWithTimeout(
        '/api/auth/status',
        { method: 'GET', headers: buildAuthHeaders() },
        2500
      );
      if (authRes.ok) {
        const authData = (await authRes.json()) as {
          authenticated?: boolean;
          role?: LanSessionRole | null;
          mediaTicket?: string;
        };
        authenticated = Boolean(authData.authenticated);
        if (authenticated) {
          role = authData.role === 'elder' ? 'elder' : 'admin';
          if (authData.mediaTicket) mediaTicket = authData.mediaTicket;
        }
      }
    } else {
      mediaTicket = '';
    }

    serverAvailable = true;
    serverAuthEnabled = Boolean(health.authEnabled);
    serverElderPasscodeEnabled = Boolean(health.elderPasscodeEnabled);
    serverAuthenticated = authenticated;
    if (role) sessionRole = role;

    return {
      available: true,
      authEnabled: Boolean(health.authEnabled),
      elderPasscodeEnabled: Boolean(health.elderPasscodeEnabled),
      needsSetup: Boolean(health.needsSetup),
      envPasscode: Boolean(health.envPasscode),
      authenticated,
      role,
      stats: health.stats,
    };
  } catch {
    serverAvailable = false;
    return {
      available: false,
      authEnabled: false,
      elderPasscodeEnabled: false,
      needsSetup: false,
      envPasscode: false,
      authenticated: false,
      role: null,
    };
  }
}

export async function setupFamilyPasscode(
  passcode: string
): Promise<{ ok: true; role: LanSessionRole } | { ok: false; error: string }> {
  try {
    const res = await fetchWithTimeout(
      '/api/auth/setup',
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ passcode }),
      },
      4000
    );
    const data = (await res.json()) as {
      token?: string;
      role?: LanSessionRole;
      mediaTicket?: string;
      error?: string;
    };
    if (!res.ok) {
      return { ok: false, error: data.error || '设置口令失败' };
    }
    sessionToken = data.token || '';
    mediaTicket = data.mediaTicket || '';
    sessionRole = data.role === 'elder' ? 'elder' : 'admin';
    serverAuthEnabled = true;
    serverAuthenticated = true;
    return { ok: true, role: sessionRole };
  } catch {
    return { ok: false, error: '无法连接本地服务' };
  }
}

export async function loginWithPasscode(
  passcode: string
): Promise<{ ok: true; role: LanSessionRole } | { ok: false; error: string }> {
  try {
    const res = await fetchWithTimeout(
      '/api/auth/login',
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ passcode }),
      },
      4000
    );
    const data = (await res.json()) as {
      token?: string;
      role?: LanSessionRole;
      mediaTicket?: string;
      error?: string;
    };
    if (!res.ok) {
      return { ok: false, error: data.error || '口令不正确' };
    }
    sessionToken = data.token || '';
    mediaTicket = data.mediaTicket || '';
    sessionRole = data.role === 'elder' ? 'elder' : 'admin';
    serverAuthenticated = true;
    return { ok: true, role: sessionRole };
  } catch {
    return { ok: false, error: '无法连接本地服务' };
  }
}

export async function updateElderPasscodeOnServer(
  passcode: string
): Promise<{ ok: true; enabled: boolean } | { ok: false; error: string }> {
  try {
    const res = await fetchWithTimeout(
      '/api/auth/elder-passcode',
      {
        method: 'POST',
        headers: buildAuthHeaders({ 'Content-Type': 'application/json' }),
        body: JSON.stringify({ passcode }),
      },
      4000
    );
    const data = (await res.json()) as { elderPasscodeEnabled?: boolean; error?: string };
    if (!res.ok) {
      return { ok: false, error: data.error || '设置长辈口令失败' };
    }
    serverElderPasscodeEnabled = Boolean(data.elderPasscodeEnabled);
    return { ok: true, enabled: serverElderPasscodeEnabled };
  } catch {
    return { ok: false, error: '无法连接本地服务' };
  }
}

const MAX_BLOB_CACHE_ENTRIES = 40;
const blobUrlCache = new Map<string, string>();

function setBoundedBlobCache(key: string, objUrl: string): void {
  if (blobUrlCache.has(key)) {
    const prev = blobUrlCache.get(key);
    if (prev && prev !== objUrl) URL.revokeObjectURL(prev);
    blobUrlCache.delete(key);
  }
  blobUrlCache.set(key, objUrl);
  while (blobUrlCache.size > MAX_BLOB_CACHE_ENTRIES) {
    const oldestKey = blobUrlCache.keys().next().value;
    if (!oldestKey) break;
    const oldestUrl = blobUrlCache.get(oldestKey);
    if (oldestUrl) URL.revokeObjectURL(oldestUrl);
    blobUrlCache.delete(oldestKey);
  }
}

export function clearLanBlobCache(): void {
  for (const objUrl of blobUrlCache.values()) {
    URL.revokeObjectURL(objUrl);
  }
  blobUrlCache.clear();
}

export async function logoutLanSession(): Promise<void> {
  try {
    await fetchWithTimeout(
      '/api/auth/logout',
      { method: 'POST', headers: buildAuthHeaders() },
      2500
    );
  } catch {
    // Ignore network error on logout
  } finally {
    sessionToken = '';
    mediaTicket = '';
    sessionRole = 'admin';
    serverAuthenticated = !serverAuthEnabled;
    clearLanBlobCache();
  }
}

export async function fetchServerState(): Promise<
  | {
      ok: true;
      collections: Record<string, RemoteStateRecord>;
      stats: ServerStats;
      role: LanSessionRole;
    }
  | { ok: false; authRequired?: boolean; offline?: boolean }
> {
  try {
    const res = await fetchWithTimeout(
      '/api/state',
      { method: 'GET', headers: buildAuthHeaders() },
      5000
    );
    if (res.status === 401) {
      serverAuthenticated = false;
      return { ok: false, authRequired: true };
    }
    if (!res.ok) {
      return { ok: false, offline: true };
    }
    const data = (await res.json()) as {
      collections: Record<string, RemoteStateRecord>;
      stats: ServerStats;
      role?: LanSessionRole;
      mediaTicket?: string;
    };
    const role: LanSessionRole = data.role === 'elder' ? 'elder' : 'admin';
    sessionRole = role;
    if (data.mediaTicket) {
      mediaTicket = data.mediaTicket;
    }
    return { ok: true, collections: data.collections || {}, stats: data.stats, role };
  } catch {
    return { ok: false, offline: true };
  }
}

export async function pushCollection(
  key: string,
  value: unknown,
  baseVersion?: number,
  force = false,
  keepalive = false
): Promise<
  | { status: 'ok'; record: RemoteStateRecord }
  | { status: 'conflict'; latest: RemoteStateRecord }
  | { status: 'forbidden' }
  | { status: 'auth-required' }
  | { status: 'offline' }
> {
  try {
    const res = await fetchWithTimeout(
      `/api/state/${encodeURIComponent(key)}`,
      {
        method: 'PUT',
        keepalive,
        headers: buildAuthHeaders({ 'Content-Type': 'application/json' }),
        body: JSON.stringify({ value, baseVersion, force }),
      },
      6000
    );
    if (res.status === 401) {
      serverAuthenticated = false;
      return { status: 'auth-required' };
    }
    if (res.status === 403) {
      return { status: 'forbidden' };
    }
    if (res.status === 409) {
      const data = (await res.json()) as { latest: RemoteStateRecord };
      return { status: 'conflict', latest: data.latest };
    }
    if (!res.ok) {
      return { status: 'offline' };
    }
    const record = (await res.json()) as RemoteStateRecord;
    return { status: 'ok', record };
  } catch {
    return { status: 'offline' };
  }
}

export async function sendElderInteractOnServer(params: {
  entryId: string;
  action: 'heart' | 'note';
  author?: string;
  text?: string;
}): Promise<{
  ok: boolean;
  timeline?: RemoteStateRecord;
  auditLogs?: RemoteStateRecord;
  error?: string;
}> {
  try {
    const res = await fetchWithTimeout(
      '/api/elder/interact',
      {
        method: 'POST',
        headers: buildAuthHeaders({ 'Content-Type': 'application/json' }),
        body: JSON.stringify(params),
      },
      5000
    );
    const data = (await res.json()) as {
      ok?: boolean;
      timeline?: RemoteStateRecord;
      auditLogs?: RemoteStateRecord;
      error?: string;
    };
    if (!res.ok) return { ok: false, error: data.error || '发送失败' };
    return { ok: true, timeline: data.timeline, auditLogs: data.auditLogs };
  } catch {
    return { ok: false, error: '无法连接家庭主机' };
  }
}

export async function uploadMediaToServer(
  dataUrl: string,
  requestedId?: string
): Promise<
  | { ok: true; url: string; id: string; mediaKind?: 'image' | 'video'; mime?: string }
  | { ok: false; error?: string }
> {
  if (!isLanConnectedAndUnlocked()) return { ok: false, error: '未连接家庭主机' };
  try {
    const res = await fetchWithTimeout(
      '/api/media',
      {
        method: 'POST',
        headers: buildAuthHeaders({ 'Content-Type': 'application/json' }),
        body: JSON.stringify({ dataUrl, id: requestedId }),
      },
      30000
    );
    const data = (await res.json()) as {
      url?: string;
      id?: string;
      mediaKind?: 'image' | 'video';
      mime?: string;
      error?: string;
    };
    if (!res.ok) return { ok: false, error: data.error || '上传失败' };
    if (data.url && data.id) {
      return { ok: true, url: data.url, id: data.id, mediaKind: data.mediaKind, mime: data.mime };
    }
    return { ok: false };
  } catch {
    return { ok: false, error: '网络超时或文件过大' };
  }
}

/**
 * Streams any raw File/Blob (15MB+ 108MP original photos or 500MB+ MP4/MOV/WebM videos)
 * straight to disk via POST /api/media/upload without base64 JSON inflation.
 */
export function uploadMediaFileToServer(
  file: Blob,
  requestedId?: string,
  onProgress?: (percent: number) => void
): Promise<
  | {
      ok: true;
      url: string;
      id: string;
      mediaKind: 'image' | 'video';
      mime: string;
      sizeBytes: number;
    }
  | { ok: false; error: string }
> {
  if (!isLanConnectedAndUnlocked()) {
    return Promise.resolve({ ok: false, error: '未连接家庭主机' });
  }
  return new Promise((resolve) => {
    const xhr = new XMLHttpRequest();
    xhr.open('POST', '/api/media/upload', true);
    xhr.setRequestHeader('X-Requested-With', 'XMLHttpRequest');
    if (sessionToken) {
      xhr.setRequestHeader('Authorization', `Bearer ${sessionToken}`);
    }
    if (requestedId) {
      xhr.setRequestHeader('X-Media-Id', requestedId);
    }
    if (file.type) {
      xhr.setRequestHeader('X-Media-Mime', file.type);
    }
    xhr.setRequestHeader('Content-Type', 'application/octet-stream');

    xhr.upload.onprogress = (ev) => {
      if (ev.lengthComputable && ev.total > 0 && onProgress) {
        onProgress(Math.min(99, Math.round((ev.loaded / ev.total) * 100)));
      }
    };

    xhr.onload = () => {
      try {
        const data = JSON.parse(xhr.responseText || '{}') as {
          url?: string;
          id?: string;
          mediaKind?: 'image' | 'video';
          mime?: string;
          sizeBytes?: number;
          error?: string;
        };
        if (xhr.status >= 200 && xhr.status < 300 && data.url && data.id) {
          onProgress?.(100);
          resolve({
            ok: true,
            url: data.url,
            id: data.id,
            mediaKind: data.mediaKind === 'video' ? 'video' : 'image',
            mime: data.mime || file.type || 'application/octet-stream',
            sizeBytes: data.sizeBytes || file.size,
          });
          return;
        }
        resolve({ ok: false, error: data.error || `上传失败 (${xhr.status})` });
      } catch {
        resolve({ ok: false, error: `上传失败 (${xhr.status})` });
      }
    };

    xhr.onerror = () => resolve({ ok: false, error: '网络连接中断' });
    xhr.onabort = () => resolve({ ok: false, error: '上传已取消' });
    xhr.send(file);
  });
}

export async function deleteMediaFromServer(url?: string): Promise<void> {
  if (!url || !url.startsWith('/api/media/') || !isLanConnectedAndUnlocked()) return;
  const id = url.slice('/api/media/'.length).split('?')[0];
  if (!id) return;
  try {
    await fetchWithTimeout(
      `/api/media/${encodeURIComponent(id)}`,
      { method: 'DELETE', headers: buildAuthHeaders() },
      4000
    );
  } catch {
    // Ignore cleanup errors
  }
}

export function isServerMediaRef(url?: string): boolean {
  return Boolean(url && url.startsWith('/api/media/'));
}

export function resolveMediaPlayUrl(url?: string): string | undefined {
  if (!url) return undefined;
  if (!isServerMediaRef(url)) return url;
  if (serverAuthEnabled && mediaTicket) {
    const sep = url.includes('?') ? '&' : '?';
    return `${url}${sep}mt=${encodeURIComponent(mediaTicket)}`;
  }
  return url;
}

export function resolveMediaDownloadUrl(url?: string): string | undefined {
  const playUrl = resolveMediaPlayUrl(url);
  if (!playUrl || !isServerMediaRef(url)) return playUrl;
  const sep = playUrl.includes('?') ? '&' : '?';
  return `${playUrl}${sep}download=1`;
}

export function getCachedServerBlobUrl(url?: string): string | undefined {
  if (!url) return undefined;
  const hit = blobUrlCache.get(url);
  if (hit) {
    blobUrlCache.delete(url);
    blobUrlCache.set(url, hit);
  }
  return hit;
}

export async function fetchMediaBlobUrl(url: string): Promise<string | undefined> {
  if (!isServerMediaRef(url)) return url;
  const cached = getCachedServerBlobUrl(url);
  if (cached) return cached;
  try {
    const res = await fetchWithTimeout(
      url,
      { method: 'GET', headers: buildAuthHeaders() },
      15000
    );
    if (!res.ok) return undefined;
    const blob = await res.blob();
    const objectUrl = URL.createObjectURL(blob);
    setBoundedBlobCache(url, objectUrl);
    return objectUrl;
  } catch {
    return undefined;
  }
}

