import 'dotenv/config';
import express from 'express';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import zlib from 'node:zlib';
import { ALLOWED_COLLECTIONS, LocalVaultDb } from './server/db.ts';
import type { SessionRole } from './server/db.ts';

const PORT = Number(process.env.PORT || 3000);
const isProduction = process.env.NODE_ENV === 'production';
const SESSION_COOKIE_NAME = 'shiguang_sid';

interface AuthedRequest extends express.Request {
  sessionRole?: SessionRole;
  sessionToken?: string;
}

function parseCookies(req: express.Request): Record<string, string> {
  const raw = req.headers.cookie;
  if (!raw) return {};
  const result: Record<string, string> = {};
  for (const part of raw.split(';')) {
    const idx = part.indexOf('=');
    if (idx <= 0) continue;
    const key = part.slice(0, idx).trim();
    const val = part.slice(idx + 1).trim();
    if (key) {
      try {
        result[key] = decodeURIComponent(val);
      } catch {
        result[key] = val;
      }
    }
  }
  return result;
}

function extractSessionToken(req: express.Request): string | undefined {
  const header = req.headers.authorization;
  if (header && header.startsWith('Bearer ')) {
    const token = header.slice('Bearer '.length).trim();
    if (token) return token;
  }
  const cookies = parseCookies(req);
  return cookies[SESSION_COOKIE_NAME] || undefined;
}

function setSessionCookie(req: express.Request, res: express.Response, token: string): void {
  if (!token) return;
  const isHttps =
    req.secure ||
    String(req.headers['x-forwarded-proto'] || '')
      .toLowerCase()
      .includes('https');
  const attrs = [
    `${SESSION_COOKIE_NAME}=${encodeURIComponent(token)}`,
    'Path=/',
    'HttpOnly',
    'Max-Age=2592000',
    isHttps ? 'SameSite=None; Secure; Partitioned' : 'SameSite=Lax',
  ];
  res.setHeader('Set-Cookie', attrs.join('; '));
}

function clearSessionCookie(req: express.Request, res: express.Response): void {
  const isHttps =
    req.secure ||
    String(req.headers['x-forwarded-proto'] || '')
      .toLowerCase()
      .includes('https');
  const attrs = [
    `${SESSION_COOKIE_NAME}=`,
    'Path=/',
    'HttpOnly',
    'Max-Age=0',
    isHttps ? 'SameSite=None; Secure; Partitioned' : 'SameSite=Lax',
  ];
  res.setHeader('Set-Cookie', attrs.join('; '));
}

function getClientKey(req: express.Request): string {
  return String(req.ip || req.socket?.remoteAddress || 'local');
}

function isSameOriginMutationAllowed(req: express.Request): boolean {
  // Always permit requests authenticated explicitly via Authorization: Bearer or explicit XHR/fetch header
  if (req.headers.authorization?.startsWith('Bearer ')) return true;
  if (req.headers['x-requested-with']) return true;
  const origin = req.headers.origin;
  if (!origin) return true; // Non-browser clients / same-origin direct
  try {
    const parsedOrigin = new URL(origin);
    const forwardedHost = String(req.headers['x-forwarded-host'] || '')
      .split(',')[0]
      ?.trim();
    const rawHost = String(req.headers.host || '').trim();
    return parsedOrigin.host === forwardedHost || parsedOrigin.host === rawHost;
  } catch {
    return false;
  }
}

export function createApiApp(db: LocalVaultDb): express.Express {
  const app = express();
  app.disable('x-powered-by');
  app.set('trust proxy', 1);

  // Lightweight zero-dependency gzip compression for JSON sync & static JS/CSS bundles (skips /api/media/* & SSE)
  app.use((req, res, next) => {
    const acceptEnc = String(req.headers['accept-encoding'] || '');
    if (
      req.method === 'HEAD' ||
      req.path === '/api/events' ||
      req.path.startsWith('/api/media/') ||
      !/\bgzip\b/i.test(acceptEnc)
    ) {
      next();
      return;
    }

    const origJson = res.json.bind(res);
    res.json = ((body: unknown) => {
      if (res.headersSent || res.writableEnded) {
        return origJson(body);
      }
      const jsonStr = JSON.stringify(body);
      const rawBuf = Buffer.from(jsonStr, 'utf8');
      if (rawBuf.length < 1024) {
        return origJson(body);
      }
      zlib.gzip(rawBuf, { level: 6 }, (err, gz) => {
        if (res.headersSent || res.writableEnded) return;
        if (err) {
          res.setHeader('Content-Type', 'application/json; charset=utf-8');
          res.setHeader('Content-Length', String(rawBuf.length));
          res.end(rawBuf);
          return;
        }
        res.setHeader('Vary', 'Accept-Encoding');
        res.setHeader('Content-Encoding', 'gzip');
        res.setHeader('Content-Type', 'application/json; charset=utf-8');
        res.setHeader('Content-Length', String(gz.length));
        res.end(gz);
      });
      return res;
    }) as typeof res.json;

    const origSendFile = res.sendFile.bind(res);
    res.sendFile = ((filePath: string, ...args: unknown[]) => {
      if (/\.(html|js|css|json|svg|webmanifest)$/i.test(filePath)) {
        fs.promises
          .stat(filePath)
          .then((stat) => {
            if (!stat.isFile() || stat.size < 1024 || stat.size > 8 * 1024 * 1024) {
              (origSendFile as (...a: unknown[]) => unknown)(filePath, ...args);
              return;
            }
            return fs.promises.readFile(filePath).then((raw) => {
              zlib.gzip(raw, { level: 6 }, (err, gz) => {
                if (res.headersSent || res.writableEnded) return;
                if (err) {
                  (origSendFile as (...a: unknown[]) => unknown)(filePath, ...args);
                  return;
                }
                res.type(path.extname(filePath));
                res.setHeader('Vary', 'Accept-Encoding');
                res.setHeader('Content-Encoding', 'gzip');
                res.setHeader('Content-Length', String(gz.length));
                res.end(gz);
              });
            });
          })
          .catch(() => {
            if (!res.headersSent && !res.writableEnded) {
              (origSendFile as (...a: unknown[]) => unknown)(filePath, ...args);
            }
          });
        return;
      }
      return (origSendFile as (...a: unknown[]) => unknown)(filePath, ...args);
    }) as typeof res.sendFile;

    next();
  });

  // Security & no-store headers on API routes (prevents Cloudflare/browser stale JSON cache on refresh)
  app.use((req, res, next) => {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Referrer-Policy', 'no-referrer');
    if (
      req.path.startsWith('/api/') &&
      req.path !== '/api/events' &&
      !req.path.startsWith('/api/media/')
    ) {
      res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate, private');
      res.setHeader('Pragma', 'no-cache');
    }
    next();
  });

  const sseClients = new Set<express.Response>();
  let sseHeartbeatTimer: ReturnType<typeof setInterval> | null = null;

  function ensureSseHeartbeat() {
    if (sseHeartbeatTimer || sseClients.size === 0) return;
    sseHeartbeatTimer = setInterval(() => {
      for (const client of sseClients) {
        if (client.writableEnded || client.destroyed) {
          sseClients.delete(client);
          continue;
        }
        try {
          client.write(': keepalive\n\n');
        } catch {
          sseClients.delete(client);
        }
      }
      if (sseClients.size === 0 && sseHeartbeatTimer) {
        clearInterval(sseHeartbeatTimer);
        sseHeartbeatTimer = null;
      }
    }, 25000);
    if (typeof sseHeartbeatTimer.unref === 'function') {
      sseHeartbeatTimer.unref();
    }
  }

  function closeAllSseClients() {
    if (sseHeartbeatTimer) {
      clearInterval(sseHeartbeatTimer);
      sseHeartbeatTimer = null;
    }
    for (const client of sseClients) {
      try {
        if (!client.writableEnded && !client.destroyed) {
          client.end();
        }
      } catch {
        // Ignore stream close errors during shutdown
      }
    }
    sseClients.clear();
  }
  app.locals.closeAllSseClients = closeAllSseClients;

  function broadcastStateEvent(
    key: string,
    version: number,
    delta?: { op: 'upsert' | 'delete'; item?: Record<string, unknown>; itemId?: string }
  ) {
    if (sseClients.size === 0) return;
    let safeDelta = delta;
    if (safeDelta?.op === 'upsert' && safeDelta.item) {
      try {
        if (JSON.stringify(safeDelta.item).length > 16384) {
          safeDelta = undefined;
        }
      } catch {
        safeDelta = undefined;
      }
    }
    const payloadObj = safeDelta ? { key, version, ...safeDelta } : { key, version };
    const payload = `event: state\ndata: ${JSON.stringify(payloadObj)}\n\n`;
    for (const client of sseClients) {
      if (client.writableEnded || client.destroyed) {
        sseClients.delete(client);
        continue;
      }
      try {
        client.write(payload);
      } catch {
        sseClients.delete(client);
      }
    }
  }

  function requireAuth(
    req: AuthedRequest,
    res: express.Response,
    next: express.NextFunction
  ): void {
    if (!db.isAuthEnabled()) {
      req.sessionRole = 'admin';
      next();
      return;
    }
    const token = extractSessionToken(req);
    const info = db.validateSessionInfo(token);
    if (!info) {
      res.status(401).json({ error: '需要输入家庭访问口令解锁' });
      return;
    }
    if (req.method !== 'GET' && req.method !== 'HEAD' && !isSameOriginMutationAllowed(req)) {
      res.status(403).json({ error: '跨域请求被拒绝' });
      return;
    }
    req.sessionRole = info.role;
    req.sessionToken = token;
    next();
  }

  function requireAdmin(
    req: AuthedRequest,
    res: express.Response,
    next: express.NextFunction
  ): void {
    if (req.sessionRole !== 'admin') {
      res.status(403).json({ error: '当前为长辈只读访问模式，仅父母可编辑或上传' });
      return;
    }
    next();
  }

  function requireMediaRead(
    req: express.Request,
    res: express.Response,
    next: express.NextFunction
  ): void {
    if (!db.isAuthEnabled()) {
      next();
      return;
    }
    const token = extractSessionToken(req);
    if (db.validateSessionInfo(token)) {
      next();
      return;
    }
    const ticket = typeof req.query.mt === 'string' ? req.query.mt : undefined;
    if (db.verifyMediaTicket(ticket)) {
      next();
      return;
    }
    res.status(401).json({ error: '需要登录家庭会话后查看照片与视频' });
  }

  // Raw binary streaming upload route MUST be mounted BEFORE express.json so 15MB–512MB+ files stream cleanly to disk
  app.post('/api/media/upload', requireAuth, requireAdmin, async (req: AuthedRequest, res) => {
    const requestedId =
      typeof req.headers['x-media-id'] === 'string'
        ? req.headers['x-media-id']
        : typeof req.query.id === 'string'
          ? req.query.id
          : undefined;
    const mimeHint =
      typeof req.headers['x-media-mime'] === 'string' ? req.headers['x-media-mime'] : undefined;
    try {
      const record = await db.saveMediaFromStream(req, { requestedId, mimeHint });
      res.status(201).json({
        id: record.id,
        url: `/api/media/${encodeURIComponent(record.id)}`,
        mime: record.mime,
        mediaKind: record.mediaKind,
        sizeBytes: record.sizeBytes,
        createdAt: record.createdAt,
      });
    } catch (err) {
      const message = err instanceof Error ? err.message : '媒体文件写入失败';
      const status = message.includes('超过上限') ? 413 : 400;
      res.status(status).json({ error: message });
    }
  });

  app.put('/api/media/:id/thumb', requireAuth, requireAdmin, async (req: AuthedRequest, res) => {
    const id = String(req.params.id || '');
    const maxThumbBytes = 2 * 1024 * 1024;
    const chunks: Buffer[] = [];
    let total = 0;
    try {
      for await (const rawChunk of req) {
        const chunk = Buffer.isBuffer(rawChunk) ? rawChunk : Buffer.from(rawChunk);
        total += chunk.length;
        if (total > maxThumbBytes) {
          res.status(413).json({ error: '缩略图超过 2MB 上限' });
          return;
        }
        chunks.push(chunk);
      }
      const saved = db.saveMediaThumbFromBuffer(id, Buffer.concat(chunks));
      res.status(200).json(saved);
    } catch (err) {
      const message = err instanceof Error ? err.message : '缩略图保存失败';
      res.status(400).json({ error: message });
    }
  });

  app.use(express.json({ limit: '80mb' }));

  // -------- Public Health & Auth Status --------
  app.get('/api/health', (_req, res) => {
    res.json({
      ok: true,
      engine: 'node:sqlite',
      authEnabled: db.isAuthEnabled(),
      elderPasscodeEnabled: db.isElderPasscodeEnabled(),
      needsSetup: db.needsFirstRunSetup(),
      envPasscode: db.hasEnvPasscode(),
      stats: db.getStats(),
    });
  });

  app.get('/api/auth/status', (req, res) => {
    const authEnabled = db.isAuthEnabled();
    const token = extractSessionToken(req);
    const info = authEnabled ? db.validateSessionInfo(token) : { role: 'admin' as SessionRole };
    const authenticated = Boolean(info);
    const mediaTicket = authEnabled && token && info ? db.createMediaTicket(token) : '';
    res.json({
      authEnabled,
      elderPasscodeEnabled: db.isElderPasscodeEnabled(),
      needsSetup: db.needsFirstRunSetup(),
      envPasscode: db.hasEnvPasscode(),
      authenticated,
      role: info?.role || null,
      mediaTicket,
    });
  });

  app.post('/api/auth/setup', async (req, res) => {
    const passcode = typeof req.body?.passcode === 'string' ? req.body.passcode : '';
    const result = await db.setupPasscodeAsync(passcode);
    if (!result.ok) {
      res.status(409).json({ error: result.error });
      return;
    }
    const token = db.createSession('admin');
    const mediaTicket = db.createMediaTicket(token);
    setSessionCookie(req, res, token);
    res.status(201).json({ ok: true, token, role: 'admin', mediaTicket });
  });

  app.post('/api/auth/login', async (req, res) => {
    if (!db.isAuthEnabled()) {
      res.json({ ok: true, token: '', role: 'admin', mediaTicket: '' });
      return;
    }
    const clientKey = getClientKey(req);
    const limitCheck = db.checkLoginRateLimit(clientKey);
    if (!limitCheck.allowed) {
      res.status(429).json({
        error: `尝试次数过多，请 ${limitCheck.retryAfterSec} 秒后再试`,
        retryAfterSec: limitCheck.retryAfterSec,
      });
      return;
    }

    const passcode = typeof req.body?.passcode === 'string' ? req.body.passcode : '';
    const role = await db.verifyPasscodeWithRoleAsync(passcode);
    if (!role) {
      const fail = db.recordLoginFailure(clientKey);
      if (fail.locked) {
        res.status(429).json({
          error: `口令连续错误多次，请 ${fail.retryAfterSec} 秒后再试`,
          retryAfterSec: fail.retryAfterSec,
        });
        return;
      }
      res.status(401).json({
        error: `访问口令不正确（还可尝试 ${fail.remainingAttempts} 次）`,
      });
      return;
    }

    db.clearLoginFailures(clientKey);
    const token = db.createSession(role);
    const mediaTicket = db.createMediaTicket(token);
    setSessionCookie(req, res, token);
    res.json({ ok: true, token, role, mediaTicket });
  });

  app.post('/api/auth/elder-passcode', requireAuth, requireAdmin, async (req, res) => {
    const passcode = typeof req.body?.passcode === 'string' ? req.body.passcode : '';
    const result = await db.setElderPasscodeAsync(passcode);
    if (!result.ok) {
      res.status(400).json({ error: result.error });
      return;
    }
    res.json({ ok: true, elderPasscodeEnabled: result.enabled });
  });

  app.post('/api/auth/logout', (req, res) => {
    db.revokeSession(extractSessionToken(req));
    clearSessionCookie(req, res);
    res.json({ ok: true });
  });

  // -------- Protected Data Sync & SSE Event Push API --------
  app.get('/api/events', requireAuth, (req, res) => {
    res.setHeader('Content-Type', 'text/event-stream; charset=utf-8');
    res.setHeader('Cache-Control', 'no-cache, no-transform');
    res.setHeader('Connection', 'keep-alive');
    res.setHeader('X-Accel-Buffering', 'no');
    res.flushHeaders?.();
    res.write('event: ready\ndata: {"ok":true}\n\n');

    sseClients.add(res);
    ensureSseHeartbeat();

    req.on('close', () => {
      sseClients.delete(res);
      if (sseClients.size === 0 && sseHeartbeatTimer) {
        clearInterval(sseHeartbeatTimer);
        sseHeartbeatTimer = null;
      }
    });
  });

  app.get('/api/state/versions', requireAuth, (req: AuthedRequest, res) => {
    const mediaTicket =
      db.isAuthEnabled() && req.sessionToken ? db.createMediaTicket(req.sessionToken) : '';
    res.json({
      versions: db.getCollectionVersions(),
      stats: db.getStats(),
      role: req.sessionRole || 'admin',
      mediaTicket,
    });
  });

  app.get('/api/state', requireAuth, (req: AuthedRequest, res) => {
    const rawKeys = typeof req.query.keys === 'string' ? req.query.keys.trim() : '';
    const requestedKeys = rawKeys
      ? rawKeys
          .split(',')
          .map((k) => k.trim())
          .filter(Boolean)
      : null;
    const collections = requestedKeys
      ? db.getCollectionsByKeys(requestedKeys)
      : db.getAllCollections();
    const mediaTicket =
      db.isAuthEnabled() && req.sessionToken ? db.createMediaTicket(req.sessionToken) : '';
    res.json({
      collections,
      stats: db.getStats(),
      role: req.sessionRole || 'admin',
      mediaTicket,
    });
  });

  app.put('/api/state/:key', requireAuth, requireAdmin, (req, res) => {
    const key = String(req.params.key || '');
    if (!ALLOWED_COLLECTIONS.has(key)) {
      res.status(400).json({ error: '不支持的数据集合' });
      return;
    }
    if (!req.body || !Object.prototype.hasOwnProperty.call(req.body, 'value')) {
      res.status(400).json({ error: '缺少 value 字段' });
      return;
    }
    const baseVersion =
      typeof req.body.baseVersion === 'number' ? req.body.baseVersion : undefined;
    const force = Boolean(req.body.force);
    const result = db.putCollection(key, req.body.value, baseVersion, force);
    if (result.conflict) {
      res.status(409).json({ error: '版本冲突', latest: result.latest });
      return;
    }
    broadcastStateEvent(key, result.record.version);
    res.json(result.record);
  });

  app.get('/api/timeline/page', requireAuth, (req, res) => {
    const rawLimit = Number(req.query.limit);
    const rawOffset = Number(req.query.offset);
    const monthKey = typeof req.query.month === 'string' ? req.query.month.trim() : '';
    const includeMonths = req.query.includeMonths === '1' || req.query.includeMonths === 'true';
    const beforeDate = typeof req.query.beforeDate === 'string' ? req.query.beforeDate : undefined;
    const beforeTime = typeof req.query.beforeTime === 'string' ? req.query.beforeTime : undefined;
    const rawBeforeSeq = req.query.beforeSeq !== undefined ? Number(req.query.beforeSeq) : NaN;
    const beforeId = typeof req.query.beforeId === 'string' ? req.query.beforeId : undefined;
    const before =
      beforeDate !== undefined &&
      beforeTime !== undefined &&
      Number.isFinite(rawBeforeSeq) &&
      beforeId
        ? { date: beforeDate, time: beforeTime, seq: rawBeforeSeq, id: beforeId }
        : undefined;
    const page = db.queryTimelinePage({
      limit: Number.isFinite(rawLimit) ? rawLimit : 60,
      offset: Number.isFinite(rawOffset) ? rawOffset : 0,
      monthKey: monthKey || undefined,
      includeMonths,
      before,
    });
    res.json(page);
  });

  app.put('/api/items/:collection/:id', requireAuth, requireAdmin, (req, res) => {
    const collection = String(req.params.collection || '');
    const id = String(req.params.id || '').trim();
    if (collection !== 'timeline' && collection !== 'careLogs') {
      res.status(400).json({ error: '不支持单条增量同步的数据集合' });
      return;
    }
    if (!id) {
      res.status(400).json({ error: '缺少条目 id' });
      return;
    }
    const rawItem = req.body?.item;
    if (!rawItem || typeof rawItem !== 'object' || Array.isArray(rawItem)) {
      res.status(400).json({ error: '缺少有效的 item 对象' });
      return;
    }
    const baseVersion =
      typeof req.body.baseVersion === 'number' ? req.body.baseVersion : undefined;
    const force = Boolean(req.body.force);
    const item = { ...(rawItem as Record<string, unknown>), id };
    const result = db.upsertCollectionItem(collection, item, baseVersion, force);
    if (result.conflict) {
      res.status(409).json({ error: '版本冲突', latest: result.latest });
      return;
    }
    broadcastStateEvent(collection, result.version, { op: 'upsert', item: result.item });
    res.json({
      ok: true,
      key: collection,
      id,
      version: result.version,
      updatedAt: result.updatedAt,
      item: result.item,
    });
  });

  app.delete('/api/items/:collection/:id', requireAuth, requireAdmin, (req, res) => {
    const collection = String(req.params.collection || '');
    const id = String(req.params.id || '').trim();
    if (collection !== 'timeline' && collection !== 'careLogs') {
      res.status(400).json({ error: '不支持单条增量删除的数据集合' });
      return;
    }
    if (!id) {
      res.status(400).json({ error: '缺少条目 id' });
      return;
    }
    const baseVersion =
      typeof req.body?.baseVersion === 'number' ? req.body.baseVersion : undefined;
    const force = Boolean(req.body?.force);
    const result = db.deleteCollectionItem(collection, id, baseVersion, force);
    if (result.conflict) {
      res.status(409).json({ error: '版本冲突', latest: result.latest });
      return;
    }
    if (result.deleted) {
      broadcastStateEvent(collection, result.version, { op: 'delete', itemId: id });
    }
    res.json({
      ok: true,
      key: collection,
      id,
      deleted: result.deleted,
      version: result.version,
      updatedAt: result.updatedAt,
    });
  });

  // Restricted interaction endpoint for Elder read-only sessions (heart & family notes only)
  app.post('/api/elder/interact', requireAuth, (req, res) => {
    const entryId = typeof req.body?.entryId === 'string' ? req.body.entryId : '';
    const action = req.body?.action === 'note' ? 'note' : req.body?.action === 'heart' ? 'heart' : null;
    if (!entryId || !action) {
      res.status(400).json({ error: '无效的互动参数' });
      return;
    }
    const author = typeof req.body?.author === 'string' ? req.body.author : undefined;
    const text = typeof req.body?.text === 'string' ? req.body.text : undefined;
    const result = db.applyElderInteraction({
      entryId,
      action,
      author,
      text,
      includeFullTimeline: false,
    });
    if (!result.ok) {
      res.status(result.status).json({ error: result.error });
      return;
    }
    broadcastStateEvent('timeline', result.version, {
      op: 'upsert',
      item: result.item,
    });
    if (result.auditLogs) {
      broadcastStateEvent('auditLogs', result.auditLogs.version);
    }
    res.json({
      ok: true,
      item: result.item,
      version: result.version,
      updatedAt: result.updatedAt,
      auditLogs: result.auditLogs,
    });
  });

  // -------- Protected Media Disk Vault API --------
  app.post('/api/media', requireAuth, requireAdmin, (req, res) => {
    const dataUrl = typeof req.body?.dataUrl === 'string' ? req.body.dataUrl : '';
    const requestedId = typeof req.body?.id === 'string' ? req.body.id : undefined;
    if (!dataUrl) {
      res.status(400).json({ error: '缺少图片数据' });
      return;
    }
    try {
      const record = db.saveMediaFromDataUrl(dataUrl, requestedId);
      res.status(201).json({
        id: record.id,
        url: `/api/media/${encodeURIComponent(record.id)}`,
        mime: record.mime,
        mediaKind: record.mediaKind,
        sizeBytes: record.sizeBytes,
        createdAt: record.createdAt,
      });
    } catch (err) {
      const message = err instanceof Error ? err.message : '图片保存失败';
      res.status(400).json({ error: message });
    }
  });

  app.get('/api/media/:id/thumb', requireMediaRead, async (req, res) => {
    const id = String(req.params.id || '');
    const found = await db.getMediaThumbAsync(id);
    if (!found) {
      res.status(404).json({ error: '缩略图暂未生成' });
      return;
    }
    const etag = `"thumb-${id}-${found.sizeBytes}"`;
    res.setHeader('Content-Type', found.mime);
    res.setHeader('ETag', etag);
    res.setHeader('Cache-Control', 'private, max-age=31536000, immutable');
    res.setHeader('X-Content-Type-Options', 'nosniff');
    if (req.headers['if-none-match'] === etag) {
      res.status(304).end();
      return;
    }
    res.setHeader('Content-Length', String(found.sizeBytes));
    if (req.method === 'HEAD') {
      res.status(200).end();
      return;
    }
    try {
      const buf = await fs.promises.readFile(found.filePath);
      res.end(buf);
    } catch {
      res.status(404).json({ error: '缩略图文件已移除' });
    }
  });

  app.get('/api/media/:id', requireMediaRead, (req, res) => {
    const id = String(req.params.id || '');
    const found = db.getMedia(id);
    if (!found) {
      res.status(404).json({ error: '媒体文件不存在' });
      return;
    }

    const totalSize = found.record.sizeBytes;
    const rangeHeader = req.headers.range;

    res.setHeader('Content-Type', found.record.mime);
    res.setHeader('Accept-Ranges', 'bytes');
    res.setHeader('Cache-Control', 'private, max-age=31536000, immutable');
    res.setHeader('X-Content-Type-Options', 'nosniff');
    if (req.query.download === '1') {
      const safeName = found.record.filename.replace(/[^a-zA-Z0-9._-]/g, '_');
      res.setHeader('Content-Disposition', `attachment; filename="${safeName}"`);
    }

    if (rangeHeader && /^bytes=/.test(rangeHeader)) {
      const spec = rangeHeader.replace(/^bytes=/, '').split(',')[0]?.trim() || '';
      const [startStr, endStr] = spec.split('-');
      let start = startStr ? Number(startStr) : 0;
      let end = endStr ? Number(endStr) : totalSize - 1;

      if (!startStr && endStr) {
        // Suffix range bytes=-N
        const suffixLen = Number(endStr);
        if (Number.isFinite(suffixLen) && suffixLen > 0) {
          start = Math.max(0, totalSize - suffixLen);
          end = totalSize - 1;
        }
      }

      if (
        !Number.isFinite(start) ||
        !Number.isFinite(end) ||
        start < 0 ||
        end < start ||
        start >= totalSize
      ) {
        res.status(416);
        res.setHeader('Content-Range', `bytes */${totalSize}`);
        res.end();
        return;
      }

      end = Math.min(end, totalSize - 1);
      const chunkSize = end - start + 1;
      res.status(206);
      res.setHeader('Content-Range', `bytes ${start}-${end}/${totalSize}`);
      res.setHeader('Content-Length', String(chunkSize));
      fs.createReadStream(found.filePath, { start, end }).pipe(res);
      return;
    }

    res.setHeader('Content-Length', String(totalSize));
    fs.createReadStream(found.filePath).pipe(res);
  });

  app.delete('/api/media/:id', requireAuth, requireAdmin, (req, res) => {
    const id = String(req.params.id || '');
    const deleted = db.deleteMedia(id);
    if (!deleted) {
      res.status(404).json({ error: '媒体文件不存在' });
      return;
    }
    res.json({ ok: true });
  });

  // Return JSON 404 for unknown API routes before falling through to SPA
  app.use('/api', (_req, res) => {
    res.status(404).json({ error: 'API 接口不存在' });
  });

  return app;
}

async function startServer() {
  const db = new LocalVaultDb();
  const app = createApiApp(db);

  // -------- Vite Dev Middleware or Static Production Build --------
  if (!isProduction) {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(process.cwd(), 'dist');
    const gzipCache = new Map<string, { mtimeMs: number; gz: Buffer; mimeExt: string }>();
    app.use((req, res, next) => {
      if (req.method !== 'GET' && req.method !== 'HEAD') {
        next();
        return;
      }
      if (!/\bgzip\b/i.test(String(req.headers['accept-encoding'] || ''))) {
        next();
        return;
      }
      if (!/\.(js|css|svg|json|webmanifest)$/i.test(req.path)) {
        next();
        return;
      }
      const rel = req.path.replace(/^\/+/, '');
      const absPath = path.resolve(distDir, rel);
      if (!absPath.startsWith(distDir + path.sep)) {
        next();
        return;
      }
      fs.promises
        .stat(absPath)
        .then(async (stat) => {
          if (!stat.isFile() || stat.size < 1024 || stat.size > 8 * 1024 * 1024) {
            next();
            return;
          }
          let cached = gzipCache.get(absPath);
          if (!cached || cached.mtimeMs !== stat.mtimeMs) {
            const raw = await fs.promises.readFile(absPath);
            const gz = await new Promise<Buffer>((resolve, reject) => {
              zlib.gzip(raw, { level: 6 }, (err, out) => (err ? reject(err) : resolve(out)));
            });
            cached = { mtimeMs: stat.mtimeMs, gz, mimeExt: path.extname(absPath) };
            gzipCache.set(absPath, cached);
          }
          if (res.headersSent || res.writableEnded) return;
          res.type(cached.mimeExt);
          res.setHeader('Vary', 'Accept-Encoding');
          res.setHeader('Content-Encoding', 'gzip');
          res.setHeader('Content-Length', String(cached.gz.length));
          if (req.path.startsWith('/assets/')) {
            res.setHeader('Cache-Control', 'public, max-age=31536000, immutable');
          }
          res.end(req.method === 'HEAD' ? undefined : cached.gz);
        })
        .catch(() => {
          if (!res.headersSent && !res.writableEnded) next();
        });
    });
    app.use(
      express.static(distDir, {
        index: false,
        setHeaders: (res, filePath) => {
          const normalized = filePath.replace(/\\/g, '/');
          if (normalized.includes('/assets/')) {
            res.setHeader('Cache-Control', 'public, max-age=31536000, immutable');
          }
        },
      })
    );
    app.get('*', (_req, res) => {
      const indexHtml = path.join(distDir, 'index.html');
      if (fs.existsSync(indexHtml)) {
        res.sendFile(indexHtml);
      } else {
        res.status(503).send('Please run npm run build first.');
      }
    });
  }

  const server = app.listen(PORT, '0.0.0.0', () => {
    console.log(`[shiguang] Local server running on http://0.0.0.0:${PORT}`);
    console.log(`[shiguang] SQLite DB: ${db.dbPath}`);
    console.log(`[shiguang] Media dir: ${db.mediaDir}`);
  });

  let shuttingDown = false;
  const shutdown = (signal: string) => {
    if (shuttingDown) return;
    shuttingDown = true;
    console.log(`[shiguang] Received ${signal}, shutting down cleanly...`);
    if (typeof app.locals.closeAllSseClients === 'function') {
      (app.locals.closeAllSseClients as () => void)();
    }
    const forceTimer = setTimeout(() => {
      try {
        db.close();
      } catch {
        // Ignore close error on forced shutdown
      }
      process.exit(0);
    }, 5000);
    if (typeof forceTimer.unref === 'function') forceTimer.unref();

    server.close(() => {
      try {
        db.close();
      } catch {
        // Ignore already-closed error
      }
      process.exit(0);
    });
  };

  process.once('SIGINT', () => shutdown('SIGINT'));
  process.once('SIGTERM', () => shutdown('SIGTERM'));
}

const isEntryPoint =
  typeof process !== 'undefined' &&
  Array.isArray(process.argv) &&
  process.argv[1] &&
  path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);

if (isEntryPoint) {
  startServer().catch((err) => {
    console.error('[shiguang] Failed to start server:', err);
    process.exit(1);
  });
}

