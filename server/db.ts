import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';

export const ALLOWED_COLLECTIONS = new Set<string>([
  'profile',
  'careLogs',
  'timeline',
  'supplements',
  'healthLogs',
  'growthRecords',
  'vaccines',
  'milestones',
  'solids',
  'trashItems',
  'auditLogs',
  'tombstones',
  'activeTimer',
]);

export const COLLECTION_KEYS = Array.from(ALLOWED_COLLECTIONS);

export type SessionRole = 'admin' | 'elder';
export type MediaKind = 'image' | 'video';

const ADMIN_PASSCODE_KEY = '__auth:adminPasscodeHash';
const ELDER_PASSCODE_KEY = '__auth:elderPasscodeHash';
const MEDIA_TICKET_SECRET_KEY = '__auth:mediaTicketSecret';

const MIGRATION_TIMELINE_KEY = '__migration:timeline_v1';
const MIGRATION_CARELOGS_KEY = '__migration:careLogs_v1';
const BACKUP_TIMELINE_KEY = '__backup:pre_v3_timeline';
const BACKUP_CARELOGS_KEY = '__backup:pre_v3_careLogs';

const SESSION_TTL_MS = 1000 * 60 * 60 * 24 * 30; // 30 days
const MEDIA_TICKET_TTL_MS = 1000 * 60 * 60 * 12; // 12 hours
const MAX_JSON_MEDIA_BYTES = 80 * 1024 * 1024; // 80 MB decoded base64 fallback
const DEFAULT_MAX_MEDIA_MB = 512; // Default 512 MB for 108MP originals & 4K family videos
const SAFE_MEDIA_ID_RE = /^[a-zA-Z0-9_-]{4,80}$/;

const MAX_LOGIN_ATTEMPTS = 5;
const LOGIN_LOCKOUT_MS = 60 * 1000;

interface MimeMeta {
  ext: string;
  kind: MediaKind;
}

const MIME_TO_META: Record<string, MimeMeta> = {
  'image/jpeg': { ext: 'jpg', kind: 'image' },
  'image/png': { ext: 'png', kind: 'image' },
  'image/webp': { ext: 'webp', kind: 'image' },
  'image/gif': { ext: 'gif', kind: 'image' },
  'image/heic': { ext: 'heic', kind: 'image' },
  'video/mp4': { ext: 'mp4', kind: 'video' },
  'video/quicktime': { ext: 'mov', kind: 'video' },
  'video/webm': { ext: 'webm', kind: 'video' },
};

export interface StateRecord {
  key: string;
  value: unknown;
  version: number;
  updatedAt: string;
}

export interface MediaRecord {
  id: string;
  filename: string;
  mime: string;
  mediaKind: MediaKind;
  sizeBytes: number;
  createdAt: string;
}

export function getMaxStreamMediaBytes(): number {
  const raw = Number(process.env.SHIGUANG_MAX_MEDIA_MB || DEFAULT_MAX_MEDIA_MB);
  const mb = Number.isFinite(raw) ? Math.min(4096, Math.max(16, Math.round(raw))) : DEFAULT_MAX_MEDIA_MB;
  return mb * 1024 * 1024;
}

export function detectMediaMimeFromHeader(buf: Buffer, mimeHint?: string): string | null {
  if (buf.length >= 3 && buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) {
    return 'image/jpeg';
  }
  if (
    buf.length >= 8 &&
    buf[0] === 0x89 &&
    buf[1] === 0x50 &&
    buf[2] === 0x4e &&
    buf[3] === 0x47 &&
    buf[4] === 0x0d &&
    buf[5] === 0x0a &&
    buf[6] === 0x1a &&
    buf[7] === 0x0a
  ) {
    return 'image/png';
  }
  if (
    buf.length >= 12 &&
    buf.subarray(0, 4).toString('ascii') === 'RIFF' &&
    buf.subarray(8, 12).toString('ascii') === 'WEBP'
  ) {
    return 'image/webp';
  }
  if (
    buf.length >= 6 &&
    (buf.subarray(0, 6).toString('ascii') === 'GIF87a' ||
      buf.subarray(0, 6).toString('ascii') === 'GIF89a')
  ) {
    return 'image/gif';
  }
  // EBML header -> WebM / Matroska video
  if (
    buf.length >= 4 &&
    buf[0] === 0x1a &&
    buf[1] === 0x45 &&
    buf[2] === 0xdf &&
    buf[3] === 0xa3
  ) {
    return 'video/webm';
  }
  // ISO BMFF box (MP4 / QuickTime MOV / HEIC)
  if (buf.length >= 12 && buf.subarray(4, 8).toString('ascii') === 'ftyp') {
    const brand = buf.subarray(8, 12).toString('ascii');
    if (brand === 'heic' || brand === 'heix' || brand === 'hevc' || brand === 'hevx' || brand === 'mif1' || brand === 'msf1') {
      return 'image/heic';
    }
    if (brand === 'qt  ' || mimeHint === 'video/quicktime') {
      return 'video/quicktime';
    }
    return 'video/mp4';
  }
  return null;
}

export class LocalVaultDb {
  readonly dataDir: string;
  readonly mediaDir: string;
  readonly thumbDir: string;
  readonly dbPath: string;
  private readonly db: DatabaseSync;
  private readonly loginAttempts = new Map<
    string,
    { failures: number; lockedUntil: number; lastAttempt: number }
  >();

  constructor(customDataDir?: string) {
    this.dataDir = path.resolve(
      customDataDir || process.env.SHIGUANG_DATA_DIR || path.resolve(process.cwd(), 'data')
    );
    this.mediaDir = path.resolve(this.dataDir, 'media');
    this.thumbDir = path.resolve(this.mediaDir, 'thumbs');
    this.dbPath = path.resolve(this.dataDir, 'shiguang.sqlite');

    fs.mkdirSync(this.mediaDir, { recursive: true });
    fs.mkdirSync(this.thumbDir, { recursive: true });

    this.db = new DatabaseSync(this.dbPath);
    this.db.exec('PRAGMA journal_mode = WAL;');
    this.db.exec('PRAGMA synchronous = NORMAL;');
    this.db.exec('PRAGMA foreign_keys = ON;');
    this.db.exec('PRAGMA busy_timeout = 5000;');

    this.db.exec(`
      CREATE TABLE IF NOT EXISTS kv_state (
        key TEXT PRIMARY KEY,
        value_json TEXT NOT NULL,
        version INTEGER NOT NULL DEFAULT 1,
        updated_at TEXT NOT NULL
      );

      CREATE TABLE IF NOT EXISTS timeline_entries (
        id TEXT PRIMARY KEY,
        date TEXT NOT NULL DEFAULT '',
        time TEXT NOT NULL DEFAULT '',
        seq INTEGER NOT NULL DEFAULT 0,
        data_json TEXT NOT NULL,
        updated_at TEXT NOT NULL
      );
      CREATE INDEX IF NOT EXISTS idx_timeline_order
        ON timeline_entries(date DESC, time DESC, seq ASC);

      CREATE TABLE IF NOT EXISTS care_logs (
        id TEXT PRIMARY KEY,
        date TEXT NOT NULL DEFAULT '',
        time TEXT NOT NULL DEFAULT '',
        category TEXT NOT NULL DEFAULT '',
        seq INTEGER NOT NULL DEFAULT 0,
        data_json TEXT NOT NULL,
        updated_at TEXT NOT NULL
      );
      CREATE INDEX IF NOT EXISTS idx_care_logs_order
        ON care_logs(date DESC, time DESC, seq ASC);

      CREATE TABLE IF NOT EXISTS media_files (
        id TEXT PRIMARY KEY,
        filename TEXT NOT NULL,
        mime TEXT NOT NULL,
        media_kind TEXT NOT NULL DEFAULT 'image',
        size_bytes INTEGER NOT NULL,
        created_at TEXT NOT NULL
      );

      CREATE TABLE IF NOT EXISTS sessions (
        token_hash TEXT PRIMARY KEY,
        role TEXT NOT NULL,
        created_at TEXT NOT NULL,
        expires_at INTEGER NOT NULL
      );
    `);

    // Backward-compatible schema migration for existing media_files tables
    const cols = this.db.prepare('PRAGMA table_info(media_files)').all() as Array<{ name: string }>;
    if (!cols.some((c) => c.name === 'media_kind')) {
      this.db.exec("ALTER TABLE media_files ADD COLUMN media_kind TEXT NOT NULL DEFAULT 'image';");
    }

    // Non-destructive, idempotent startup migration for legacy kv_state timeline & careLogs blobs
    this.migrateNormalizedCollection('timeline', 'timeline_entries', MIGRATION_TIMELINE_KEY, BACKUP_TIMELINE_KEY);
    this.migrateNormalizedCollection('careLogs', 'care_logs', MIGRATION_CARELOGS_KEY, BACKUP_CARELOGS_KEY);

    this.pruneExpiredSessions();
  }

  // ---------- Internal KV Helpers ----------

  private getInternalString(key: string): string | null {
    const stmt = this.db.prepare('SELECT value_json FROM kv_state WHERE key = ?');
    const row = stmt.get(key) as { value_json: string } | undefined;
    if (!row) return null;
    try {
      const parsed = JSON.parse(row.value_json);
      return typeof parsed === 'string' && parsed.length > 0 ? parsed : null;
    } catch {
      return null;
    }
  }

  private setInternalString(key: string, val: string): void {
    const now = new Date().toISOString();
    const stmt = this.db.prepare(
      `INSERT INTO kv_state (key, value_json, version, updated_at)
       VALUES (?, ?, 1, ?)
       ON CONFLICT(key) DO UPDATE SET value_json = excluded.value_json, updated_at = excluded.updated_at`
    );
    stmt.run(key, JSON.stringify(val), now);
  }

  private deleteInternalKey(key: string): void {
    this.db.prepare('DELETE FROM kv_state WHERE key = ?').run(key);
  }

  private getMediaTicketSecret(): string {
    const envSecret = (process.env.SHIGUANG_SESSION_SECRET || '').trim();
    if (envSecret) return envSecret;
    const existing = this.getInternalString(MEDIA_TICKET_SECRET_KEY);
    if (existing) return existing;
    const fresh = crypto.randomBytes(32).toString('hex');
    this.setInternalString(MEDIA_TICKET_SECRET_KEY, fresh);
    return fresh;
  }

  // ---------- Auth, Elder RBAC & Brute-Force Protection ----------

  hasEnvPasscode(): boolean {
    return Boolean((process.env.SHIGUANG_PASSCODE || '').trim());
  }

  hasEnvElderPasscode(): boolean {
    return Boolean((process.env.SHIGUANG_ELDER_PASSCODE || '').trim());
  }

  getStoredPasscodeHash(): string | null {
    const val = this.getInternalString(ADMIN_PASSCODE_KEY);
    return val && val.includes(':') ? val : null;
  }

  getStoredElderPasscodeHash(): string | null {
    const val = this.getInternalString(ELDER_PASSCODE_KEY);
    return val && val.includes(':') ? val : null;
  }

  isAuthEnabled(): boolean {
    return this.hasEnvPasscode() || Boolean(this.getStoredPasscodeHash());
  }

  isElderPasscodeEnabled(): boolean {
    return this.hasEnvElderPasscode() || Boolean(this.getStoredElderPasscodeHash());
  }

  needsFirstRunSetup(): boolean {
    return !this.hasEnvPasscode() && !this.getStoredPasscodeHash();
  }

  hashPasscode(passcode: string): string {
    const salt = crypto.randomBytes(16);
    const derived = crypto.scryptSync(passcode, salt, 64);
    return `${salt.toString('hex')}:${derived.toString('hex')}`;
  }

  private hashPasscodeAsync(passcode: string): Promise<string> {
    const salt = crypto.randomBytes(16);
    return new Promise((resolve, reject) => {
      crypto.scrypt(passcode, salt, 64, (err, derived) => {
        if (err) {
          reject(err);
          return;
        }
        resolve(`${salt.toString('hex')}:${derived.toString('hex')}`);
      });
    });
  }

  verifyScryptHash(passcode: string, stored: string): boolean {
    const parts = stored.split(':');
    if (parts.length !== 2) return false;
    const saltHex = parts[0];
    const hashHex = parts[1];
    if (!saltHex || !hashHex) return false;
    try {
      const salt = Buffer.from(saltHex, 'hex');
      const expected = Buffer.from(hashHex, 'hex');
      const actual = crypto.scryptSync(passcode, salt, expected.length);
      return expected.length === actual.length && crypto.timingSafeEqual(expected, actual);
    } catch {
      return false;
    }
  }

  private verifyScryptHashAsync(passcode: string, stored: string): Promise<boolean> {
    const parts = stored.split(':');
    if (parts.length !== 2) return Promise.resolve(false);
    const saltHex = parts[0];
    const hashHex = parts[1];
    if (!saltHex || !hashHex) return Promise.resolve(false);
    let salt: Buffer;
    let expected: Buffer;
    try {
      salt = Buffer.from(saltHex, 'hex');
      expected = Buffer.from(hashHex, 'hex');
      if (expected.length === 0) return Promise.resolve(false);
    } catch {
      return Promise.resolve(false);
    }
    return new Promise((resolve) => {
      crypto.scrypt(passcode, salt, expected.length, (err, actual) => {
        if (err) {
          resolve(false);
          return;
        }
        resolve(expected.length === actual.length && crypto.timingSafeEqual(expected, actual));
      });
    });
  }

  private constantTimeEquals(aStr: string, bStr: string): boolean {
    const a = crypto.createHash('sha256').update(aStr).digest();
    const b = crypto.createHash('sha256').update(bStr).digest();
    return crypto.timingSafeEqual(a, b);
  }

  setupPasscode(passcode: string): { ok: boolean; error?: string } {
    if (this.hasEnvPasscode()) {
      return { ok: false, error: '已通过环境变量 SHIGUANG_PASSCODE 配置口令' };
    }
    if (this.getStoredPasscodeHash()) {
      return { ok: false, error: '家庭访问口令已设置，如需重置请先使用当前口令登录' };
    }
    const clean = passcode.trim();
    if (clean.length < 4 || clean.length > 64) {
      return { ok: false, error: '口令长度需在 4 到 64 个字符之间' };
    }
    this.setInternalString(ADMIN_PASSCODE_KEY, this.hashPasscode(clean));
    return { ok: true };
  }

  async setupPasscodeAsync(passcode: string): Promise<{ ok: boolean; error?: string }> {
    if (this.hasEnvPasscode()) {
      return { ok: false, error: '已通过环境变量 SHIGUANG_PASSCODE 配置口令' };
    }
    if (this.getStoredPasscodeHash()) {
      return { ok: false, error: '家庭访问口令已设置，如需重置请先使用当前口令登录' };
    }
    const clean = passcode.trim();
    if (clean.length < 4 || clean.length > 64) {
      return { ok: false, error: '口令长度需在 4 到 64 个字符之间' };
    }
    const hashed = await this.hashPasscodeAsync(clean);
    if (this.getStoredPasscodeHash()) {
      return { ok: false, error: '家庭访问口令已设置，如需重置请先使用当前口令登录' };
    }
    this.setInternalString(ADMIN_PASSCODE_KEY, hashed);
    return { ok: true };
  }

  setElderPasscode(passcode: string): { ok: boolean; enabled: boolean; error?: string } {
    if (!this.isAuthEnabled()) {
      return { ok: false, enabled: false, error: '请先启用家庭管理员主口令，再设置长辈只读口令' };
    }
    if (this.hasEnvElderPasscode()) {
      return { ok: false, enabled: true, error: '已通过环境变量 SHIGUANG_ELDER_PASSCODE 固定配置' };
    }
    const clean = passcode.trim();
    if (!clean) {
      this.deleteInternalKey(ELDER_PASSCODE_KEY);
      // Revoke existing elder sessions immediately
      this.db.prepare("DELETE FROM sessions WHERE role = 'elder'").run();
      return { ok: true, enabled: false };
    }
    if (clean.length < 4 || clean.length > 64) {
      return { ok: false, enabled: this.isElderPasscodeEnabled(), error: '长辈口令长度需在 4 到 64 位之间' };
    }
    if (this.verifyAdminPasscode(clean)) {
      return {
        ok: false,
        enabled: this.isElderPasscodeEnabled(),
        error: '长辈只读口令不能与父母管理员口令相同',
      };
    }
    this.setInternalString(ELDER_PASSCODE_KEY, this.hashPasscode(clean));
    return { ok: true, enabled: true };
  }

  async setElderPasscodeAsync(
    passcode: string
  ): Promise<{ ok: boolean; enabled: boolean; error?: string }> {
    if (!this.isAuthEnabled()) {
      return { ok: false, enabled: false, error: '请先启用家庭管理员主口令，再设置长辈只读口令' };
    }
    if (this.hasEnvElderPasscode()) {
      return { ok: false, enabled: true, error: '已通过环境变量 SHIGUANG_ELDER_PASSCODE 固定配置' };
    }
    const clean = passcode.trim();
    if (!clean) {
      this.deleteInternalKey(ELDER_PASSCODE_KEY);
      this.db.prepare("DELETE FROM sessions WHERE role = 'elder'").run();
      return { ok: true, enabled: false };
    }
    if (clean.length < 4 || clean.length > 64) {
      return {
        ok: false,
        enabled: this.isElderPasscodeEnabled(),
        error: '长辈口令长度需在 4 到 64 位之间',
      };
    }
    if (await this.verifyAdminPasscodeAsync(clean)) {
      return {
        ok: false,
        enabled: this.isElderPasscodeEnabled(),
        error: '长辈只读口令不能与父母管理员口令相同',
      };
    }
    const hashed = await this.hashPasscodeAsync(clean);
    this.setInternalString(ELDER_PASSCODE_KEY, hashed);
    return { ok: true, enabled: true };
  }

  private verifyAdminPasscode(clean: string): boolean {
    const envPass = (process.env.SHIGUANG_PASSCODE || '').trim();
    if (envPass) {
      return this.constantTimeEquals(clean, envPass);
    }
    const stored = this.getStoredPasscodeHash();
    return stored ? this.verifyScryptHash(clean, stored) : false;
  }

  private async verifyAdminPasscodeAsync(clean: string): Promise<boolean> {
    const envPass = (process.env.SHIGUANG_PASSCODE || '').trim();
    if (envPass) {
      return this.constantTimeEquals(clean, envPass);
    }
    const stored = this.getStoredPasscodeHash();
    return stored ? this.verifyScryptHashAsync(clean, stored) : false;
  }

  private verifyElderPasscode(clean: string): boolean {
    const envElder = (process.env.SHIGUANG_ELDER_PASSCODE || '').trim();
    if (envElder) {
      return this.constantTimeEquals(clean, envElder);
    }
    const stored = this.getStoredElderPasscodeHash();
    return stored ? this.verifyScryptHash(clean, stored) : false;
  }

  private async verifyElderPasscodeAsync(clean: string): Promise<boolean> {
    const envElder = (process.env.SHIGUANG_ELDER_PASSCODE || '').trim();
    if (envElder) {
      return this.constantTimeEquals(clean, envElder);
    }
    const stored = this.getStoredElderPasscodeHash();
    return stored ? this.verifyScryptHashAsync(clean, stored) : false;
  }

  verifyPasscodeWithRole(passcode: string): SessionRole | null {
    const clean = passcode.trim();
    if (!clean) return null;
    if (this.verifyAdminPasscode(clean)) return 'admin';
    if (this.verifyElderPasscode(clean)) return 'elder';
    return null;
  }

  async verifyPasscodeWithRoleAsync(passcode: string): Promise<SessionRole | null> {
    const clean = passcode.trim();
    if (!clean) return null;
    if (await this.verifyAdminPasscodeAsync(clean)) return 'admin';
    if (await this.verifyElderPasscodeAsync(clean)) return 'elder';
    return null;
  }

  verifyPasscode(passcode: string): boolean {
    return this.verifyPasscodeWithRole(passcode) !== null;
  }

  checkLoginRateLimit(clientKey: string, now = Date.now()): {
    allowed: boolean;
    retryAfterSec?: number;
  } {
    const key = clientKey || 'unknown';
    const entry = this.loginAttempts.get(key);
    if (!entry) return { allowed: true };
    if (entry.lockedUntil > now) {
      const retryAfterSec = Math.max(1, Math.ceil((entry.lockedUntil - now) / 1000));
      return { allowed: false, retryAfterSec };
    }
    if (now - entry.lastAttempt > LOGIN_LOCKOUT_MS * 5) {
      this.loginAttempts.delete(key);
    }
    return { allowed: true };
  }

  recordLoginFailure(clientKey: string, now = Date.now()): {
    locked: boolean;
    remainingAttempts: number;
    retryAfterSec: number;
  } {
    const key = clientKey || 'unknown';
    const prev = this.loginAttempts.get(key);
    const active = prev && now - prev.lastAttempt <= LOGIN_LOCKOUT_MS * 5 ? prev : null;
    const failures = (active && active.lockedUntil <= now ? active.failures : 0) + 1;
    const locked = failures >= MAX_LOGIN_ATTEMPTS;
    const lockedUntil = locked ? now + LOGIN_LOCKOUT_MS : 0;
    this.loginAttempts.set(key, { failures, lockedUntil, lastAttempt: now });
    return {
      locked,
      remainingAttempts: Math.max(0, MAX_LOGIN_ATTEMPTS - failures),
      retryAfterSec: locked ? Math.ceil(LOGIN_LOCKOUT_MS / 1000) : 0,
    };
  }

  clearLoginFailures(clientKey: string): void {
    this.loginAttempts.delete(clientKey || 'unknown');
  }

  createSession(role: SessionRole | 'parent' = 'admin'): string {
    const normalizedRole: SessionRole = role === 'elder' ? 'elder' : 'admin';
    const rawToken = crypto.randomBytes(32).toString('base64url');
    const tokenHash = crypto.createHash('sha256').update(rawToken).digest('hex');
    const now = new Date().toISOString();
    const expiresAt = Date.now() + SESSION_TTL_MS;
    const stmt = this.db.prepare(
      'INSERT INTO sessions (token_hash, role, created_at, expires_at) VALUES (?, ?, ?, ?)'
    );
    stmt.run(tokenHash, normalizedRole, now, expiresAt);
    return rawToken;
  }

  validateSessionInfo(
    rawToken: string | undefined
  ): { role: SessionRole; tokenHash: string } | null {
    if (!rawToken) return null;
    const tokenHash = crypto.createHash('sha256').update(rawToken).digest('hex');
    const stmt = this.db.prepare('SELECT role, expires_at FROM sessions WHERE token_hash = ?');
    const row = stmt.get(tokenHash) as { role: string; expires_at: number } | undefined;
    if (!row) return null;
    if (row.expires_at < Date.now()) {
      this.revokeSession(rawToken);
      return null;
    }
    return {
      role: row.role === 'elder' ? 'elder' : 'admin',
      tokenHash,
    };
  }

  validateSession(rawToken: string | undefined): boolean {
    return this.validateSessionInfo(rawToken) !== null;
  }

  createMediaTicket(rawToken: string, now = Date.now()): string {
    if (!rawToken) return '';
    const tokenHash = crypto.createHash('sha256').update(rawToken).digest('hex');
    // Bucket expiry to 12-hour windows so ?mt= stays identical across reloads & version polls,
    // allowing browser Cache-Control: immutable to cache thumbnails instead of re-downloading every reload.
    const exp =
      Math.floor(now / MEDIA_TICKET_TTL_MS) * MEDIA_TICKET_TTL_MS + MEDIA_TICKET_TTL_MS * 2;
    const payload = `${tokenHash}.${exp}`;
    const sig = crypto
      .createHmac('sha256', this.getMediaTicketSecret())
      .update(payload)
      .digest('base64url');
    return `${payload}.${sig}`;
  }

  verifyMediaTicket(ticket: string | undefined, now = Date.now()): boolean {
    if (!ticket) return false;
    const parts = ticket.split('.');
    if (parts.length !== 3) return false;
    const [tokenHash, expStr, sig] = parts;
    const exp = Number(expStr);
    if (!tokenHash || !Number.isFinite(exp) || exp < now || !sig) return false;

    const payload = `${tokenHash}.${expStr}`;
    const expectedSig = crypto
      .createHmac('sha256', this.getMediaTicketSecret())
      .update(payload)
      .digest('base64url');

    const a = Buffer.from(sig);
    const b = Buffer.from(expectedSig);
    if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) return false;

    const row = this.db
      .prepare('SELECT expires_at FROM sessions WHERE token_hash = ?')
      .get(tokenHash) as { expires_at: number } | undefined;
    return Boolean(row && row.expires_at >= now);
  }

  revokeSession(rawToken: string | undefined): void {
    if (!rawToken) return;
    const tokenHash = crypto.createHash('sha256').update(rawToken).digest('hex');
    this.db.prepare('DELETE FROM sessions WHERE token_hash = ?').run(tokenHash);
  }

  pruneExpiredSessions(): void {
    this.db.prepare('DELETE FROM sessions WHERE expires_at < ?').run(Date.now());
  }

  // ---------- Collections (Normalized SQLite Tables + Optimistic Versioned KV) ----------

  private withTransaction<T>(fn: () => T): T {
    this.db.exec('BEGIN IMMEDIATE');
    try {
      const result = fn();
      this.db.exec('COMMIT');
      return result;
    } catch (err) {
      try {
        this.db.exec('ROLLBACK');
      } catch {
        // Ignore rollback errors if transaction already closed
      }
      throw err;
    }
  }

  private getTableName(key: 'timeline' | 'careLogs'): 'timeline_entries' | 'care_logs' {
    return key === 'timeline' ? 'timeline_entries' : 'care_logs';
  }

  private isNormalizedKey(key: string): key is 'timeline' | 'careLogs' {
    return key === 'timeline' || key === 'careLogs';
  }

  private migrateNormalizedCollection(
    kvKey: 'timeline' | 'careLogs',
    tableName: 'timeline_entries' | 'care_logs',
    migrationFlagKey: string,
    backupKey: string
  ): void {
    if (this.getInternalString(migrationFlagKey) === '1') {
      return;
    }

    this.withTransaction(() => {
      if (this.getInternalString(migrationFlagKey) === '1') {
        return;
      }

      const row = this.db
        .prepare('SELECT value_json, version, updated_at FROM kv_state WHERE key = ?')
        .get(kvKey) as
        | { value_json: string; version: number; updated_at: string }
        | undefined;

      const countRow = this.db
        .prepare(`SELECT COUNT(*) AS cnt FROM ${tableName}`)
        .get() as { cnt: number };
      const existingCount = Number(countRow?.cnt || 0);

      if (row) {
        let parsed: unknown = null;
        try {
          parsed = JSON.parse(row.value_json);
        } catch {
          parsed = null;
        }

        if (Array.isArray(parsed)) {
          // Preserve an untouched pre-upgrade snapshot inside SQLite before transitioning storage layout
          const existingBackup = this.db
            .prepare('SELECT key FROM kv_state WHERE key = ?')
            .get(backupKey) as { key: string } | undefined;
          if (!existingBackup) {
            this.db
              .prepare(
                'INSERT INTO kv_state (key, value_json, version, updated_at) VALUES (?, ?, ?, ?)'
              )
              .run(backupKey, row.value_json, row.version, row.updated_at);
          }

          if (existingCount === 0) {
            const now = row.updated_at || new Date().toISOString();
            if (tableName === 'timeline_entries') {
              const ins = this.db.prepare(
                `INSERT OR IGNORE INTO timeline_entries (id, date, time, seq, data_json, updated_at)
                 VALUES (?, ?, ?, ?, ?, ?)`
              );
              parsed.forEach((entry, idx) => {
                if (!entry || typeof entry !== 'object') return;
                const obj = entry as Record<string, unknown>;
                const id =
                  typeof obj.id === 'string' && obj.id.trim()
                    ? obj.id
                    : `migrated-tl-${idx}-${Date.now()}`;
                const normalized = obj.id === id ? obj : { ...obj, id };
                const date = typeof obj.date === 'string' ? obj.date : '';
                const time = typeof obj.time === 'string' ? obj.time : '';
                ins.run(id, date, time, idx, JSON.stringify(normalized), now);
              });
            } else {
              const ins = this.db.prepare(
                `INSERT OR IGNORE INTO care_logs (id, date, time, category, seq, data_json, updated_at)
                 VALUES (?, ?, ?, ?, ?, ?, ?)`
              );
              parsed.forEach((entry, idx) => {
                if (!entry || typeof entry !== 'object') return;
                const obj = entry as Record<string, unknown>;
                const id =
                  typeof obj.id === 'string' && obj.id.trim()
                    ? obj.id
                    : `migrated-care-${idx}-${Date.now()}`;
                const normalized = obj.id === id ? obj : { ...obj, id };
                const date = typeof obj.date === 'string' ? obj.date : '';
                const time = typeof obj.time === 'string' ? obj.time : '';
                const category = typeof obj.category === 'string' ? obj.category : '';
                ins.run(id, date, time, category, idx, JSON.stringify(normalized), now);
              });
            }
          }
        }
      }

      this.setInternalString(migrationFlagKey, '1');
    });
  }

  private readNormalizedItems(key: 'timeline' | 'careLogs'): unknown[] {
    const tableName = this.getTableName(key);
    const rows = this.db
      .prepare(`SELECT data_json FROM ${tableName} ORDER BY seq ASC`)
      .all() as Array<{ data_json: string }>;
    const items: unknown[] = [];
    for (const row of rows) {
      try {
        items.push(JSON.parse(row.data_json));
      } catch {
        // Skip corrupted row safely
      }
    }
    return items;
  }

  private bumpCollectionMetaVersion(key: 'timeline' | 'careLogs', now: string): number {
    const row = this.db
      .prepare('SELECT version FROM kv_state WHERE key = ?')
      .get(key) as { version: number } | undefined;
    const nextVersion = row ? row.version + 1 : 1;
    if (row) {
      this.db
        .prepare('UPDATE kv_state SET value_json = ?, version = ?, updated_at = ? WHERE key = ?')
        .run('"__normalized__"', nextVersion, now, key);
    } else {
      this.db
        .prepare('INSERT INTO kv_state (key, value_json, version, updated_at) VALUES (?, ?, ?, ?)')
        .run(key, '"__normalized__"', nextVersion, now);
    }
    return nextVersion;
  }

  getCollectionVersions(): Record<string, number> {
    const rows = this.db
      .prepare("SELECT key, version FROM kv_state WHERE substr(key, 1, 2) != '__'")
      .all() as Array<{ key: string; version: number }>;
    const versions: Record<string, number> = {};
    for (const row of rows) {
      if (ALLOWED_COLLECTIONS.has(row.key)) {
        versions[row.key] = row.version;
      }
    }
    return versions;
  }

  getCollectionsByKeys(keys: string[]): Record<string, StateRecord> {
    const validKeys = Array.from(new Set(keys.filter((k) => ALLOWED_COLLECTIONS.has(k))));
    if (validKeys.length === 0) return {};
    const placeholders = validKeys.map(() => '?').join(', ');
    const rows = this.db
      .prepare(`SELECT key, value_json, version, updated_at FROM kv_state WHERE key IN (${placeholders})`)
      .all(...validKeys) as Array<{
      key: string;
      value_json: string;
      version: number;
      updated_at: string;
    }>;
    const result: Record<string, StateRecord> = {};
    for (const row of rows) {
      try {
        if (this.isNormalizedKey(row.key)) {
          result[row.key] = {
            key: row.key,
            value: this.readNormalizedItems(row.key),
            version: row.version,
            updatedAt: row.updated_at,
          };
        } else {
          result[row.key] = {
            key: row.key,
            value: JSON.parse(row.value_json),
            version: row.version,
            updatedAt: row.updated_at,
          };
        }
      } catch {
        // Skip corrupted JSON row safely
      }
    }
    return result;
  }

  getAllCollections(): Record<string, StateRecord> {
    const stmt = this.db.prepare(
      "SELECT key, value_json, version, updated_at FROM kv_state WHERE substr(key, 1, 2) != '__'"
    );
    const rows = stmt.all() as Array<{
      key: string;
      value_json: string;
      version: number;
      updated_at: string;
    }>;
    const result: Record<string, StateRecord> = {};
    for (const row of rows) {
      if (!ALLOWED_COLLECTIONS.has(row.key)) continue;
      try {
        if (this.isNormalizedKey(row.key)) {
          result[row.key] = {
            key: row.key,
            value: this.readNormalizedItems(row.key),
            version: row.version,
            updatedAt: row.updated_at,
          };
        } else {
          result[row.key] = {
            key: row.key,
            value: JSON.parse(row.value_json),
            version: row.version,
            updatedAt: row.updated_at,
          };
        }
      } catch {
        // Skip corrupted JSON row safely
      }
    }
    return result;
  }

  getCollection(key: string): StateRecord | null {
    if (!ALLOWED_COLLECTIONS.has(key)) return null;
    const stmt = this.db.prepare(
      'SELECT key, value_json, version, updated_at FROM kv_state WHERE key = ?'
    );
    const row = stmt.get(key) as
      | { key: string; value_json: string; version: number; updated_at: string }
      | undefined;
    if (!row) return null;
    if (this.isNormalizedKey(row.key)) {
      return {
        key: row.key,
        value: this.readNormalizedItems(row.key),
        version: row.version,
        updatedAt: row.updated_at,
      };
    }
    return {
      key: row.key,
      value: JSON.parse(row.value_json),
      version: row.version,
      updatedAt: row.updated_at,
    };
  }

  putCollection(
    key: string,
    value: unknown,
    baseVersion?: number,
    force = false
  ): { conflict: false; record: StateRecord } | { conflict: true; latest: StateRecord } {
    if (!ALLOWED_COLLECTIONS.has(key)) {
      throw new Error('Unsupported collection key');
    }

    if (this.isNormalizedKey(key)) {
      if (!Array.isArray(value)) {
        throw new Error(`Normalized collection ${key} requires an array value`);
      }
      const tableName = this.getTableName(key);
      return this.withTransaction(() => {
        const metaRow = this.db
          .prepare('SELECT version, updated_at FROM kv_state WHERE key = ?')
          .get(key) as { version: number; updated_at: string } | undefined;

        if (!force && metaRow && typeof baseVersion === 'number' && baseVersion < metaRow.version) {
          return {
            conflict: true as const,
            latest: {
              key,
              value: this.readNormalizedItems(key),
              version: metaRow.version,
              updatedAt: metaRow.updated_at,
            },
          };
        }

        const now = new Date().toISOString();
        this.db.prepare(`DELETE FROM ${tableName}`).run();

        if (tableName === 'timeline_entries') {
          const ins = this.db.prepare(
            `INSERT INTO timeline_entries (id, date, time, seq, data_json, updated_at)
             VALUES (?, ?, ?, ?, ?, ?)
             ON CONFLICT(id) DO UPDATE SET
               date = excluded.date,
               time = excluded.time,
               seq = excluded.seq,
               data_json = excluded.data_json,
               updated_at = excluded.updated_at`
          );
          value.forEach((entry, idx) => {
            if (!entry || typeof entry !== 'object') return;
            const obj = entry as Record<string, unknown>;
            const id =
              typeof obj.id === 'string' && obj.id.trim()
                ? obj.id
                : `tl-auto-${idx}-${Date.now()}`;
            const normalized = obj.id === id ? obj : { ...obj, id };
            const date = typeof obj.date === 'string' ? obj.date : '';
            const time = typeof obj.time === 'string' ? obj.time : '';
            ins.run(id, date, time, idx, JSON.stringify(normalized), now);
          });
        } else {
          const ins = this.db.prepare(
            `INSERT INTO care_logs (id, date, time, category, seq, data_json, updated_at)
             VALUES (?, ?, ?, ?, ?, ?, ?)
             ON CONFLICT(id) DO UPDATE SET
               date = excluded.date,
               time = excluded.time,
               category = excluded.category,
               seq = excluded.seq,
               data_json = excluded.data_json,
               updated_at = excluded.updated_at`
          );
          value.forEach((entry, idx) => {
            if (!entry || typeof entry !== 'object') return;
            const obj = entry as Record<string, unknown>;
            const id =
              typeof obj.id === 'string' && obj.id.trim()
                ? obj.id
                : `care-auto-${idx}-${Date.now()}`;
            const normalized = obj.id === id ? obj : { ...obj, id };
            const date = typeof obj.date === 'string' ? obj.date : '';
            const time = typeof obj.time === 'string' ? obj.time : '';
            const category = typeof obj.category === 'string' ? obj.category : '';
            ins.run(id, date, time, category, idx, JSON.stringify(normalized), now);
          });
        }

        const nextVersion = this.bumpCollectionMetaVersion(key, now);
        return {
          conflict: false as const,
          record: { key, value, version: nextVersion, updatedAt: now },
        };
      });
    }

    const existing = this.getCollection(key);
    if (!force && existing && typeof baseVersion === 'number' && baseVersion < existing.version) {
      return { conflict: true, latest: existing };
    }
    const nextVersion = existing ? existing.version + 1 : 1;
    const now = new Date().toISOString();
    const json = JSON.stringify(value);
    if (existing) {
      const stmt = this.db.prepare(
        'UPDATE kv_state SET value_json = ?, version = ?, updated_at = ? WHERE key = ?'
      );
      stmt.run(json, nextVersion, now, key);
    } else {
      const stmt = this.db.prepare(
        'INSERT INTO kv_state (key, value_json, version, updated_at) VALUES (?, ?, ?, ?)'
      );
      stmt.run(key, json, nextVersion, now);
    }
    return {
      conflict: false,
      record: { key, value, version: nextVersion, updatedAt: now },
    };
  }

  upsertCollectionItem(
    key: 'timeline' | 'careLogs',
    rawItem: Record<string, unknown>,
    baseVersion?: number,
    force = false
  ):
    | { conflict: false; version: number; updatedAt: string; item: Record<string, unknown> }
    | { conflict: true; latest: StateRecord } {
    if (!rawItem || typeof rawItem !== 'object' || typeof rawItem.id !== 'string' || !rawItem.id.trim()) {
      throw new Error('Item must include a valid string id');
    }
    const tableName = this.getTableName(key);
    const id = rawItem.id.trim();
    const item = rawItem.id === id ? rawItem : { ...rawItem, id };
    const date = typeof item.date === 'string' ? item.date : '';
    const time = typeof item.time === 'string' ? item.time : '';
    const category = typeof item.category === 'string' ? item.category : '';

    return this.withTransaction(() => {
      const metaRow = this.db
        .prepare('SELECT version, updated_at FROM kv_state WHERE key = ?')
        .get(key) as { version: number; updated_at: string } | undefined;

      if (!force && metaRow && typeof baseVersion === 'number' && baseVersion < metaRow.version) {
        return {
          conflict: true as const,
          latest: {
            key,
            value: this.readNormalizedItems(key),
            version: metaRow.version,
            updatedAt: metaRow.updated_at,
          },
        };
      }

      const now = new Date().toISOString();
      const json = JSON.stringify(item);
      const existingRow = this.db
        .prepare(`SELECT seq FROM ${tableName} WHERE id = ?`)
        .get(id) as { seq: number } | undefined;

      if (existingRow) {
        if (tableName === 'timeline_entries') {
          this.db
            .prepare(
              'UPDATE timeline_entries SET date = ?, time = ?, data_json = ?, updated_at = ? WHERE id = ?'
            )
            .run(date, time, json, now, id);
        } else {
          this.db
            .prepare(
              'UPDATE care_logs SET date = ?, time = ?, category = ?, data_json = ?, updated_at = ? WHERE id = ?'
            )
            .run(date, time, category, json, now, id);
        }
      } else {
        const minRow = this.db
          .prepare(`SELECT MIN(seq) AS min_seq FROM ${tableName}`)
          .get() as { min_seq: number | null };
        const nextSeq = typeof minRow?.min_seq === 'number' ? minRow.min_seq - 1 : 0;
        if (tableName === 'timeline_entries') {
          this.db
            .prepare(
              'INSERT INTO timeline_entries (id, date, time, seq, data_json, updated_at) VALUES (?, ?, ?, ?, ?, ?)'
            )
            .run(id, date, time, nextSeq, json, now);
        } else {
          this.db
            .prepare(
              'INSERT INTO care_logs (id, date, time, category, seq, data_json, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?)'
            )
            .run(id, date, time, category, nextSeq, json, now);
        }
      }

      const nextVersion = this.bumpCollectionMetaVersion(key, now);
      return {
        conflict: false as const,
        version: nextVersion,
        updatedAt: now,
        item,
      };
    });
  }

  deleteCollectionItem(
    key: 'timeline' | 'careLogs',
    id: string,
    baseVersion?: number,
    force = false
  ):
    | { conflict: false; deleted: boolean; version: number; updatedAt: string }
    | { conflict: true; latest: StateRecord } {
    const cleanId = id.trim();
    if (!cleanId) {
      throw new Error('Item id is required');
    }
    const tableName = this.getTableName(key);

    return this.withTransaction(() => {
      const metaRow = this.db
        .prepare('SELECT version, updated_at FROM kv_state WHERE key = ?')
        .get(key) as { version: number; updated_at: string } | undefined;

      if (!force && metaRow && typeof baseVersion === 'number' && baseVersion < metaRow.version) {
        return {
          conflict: true as const,
          latest: {
            key,
            value: this.readNormalizedItems(key),
            version: metaRow.version,
            updatedAt: metaRow.updated_at,
          },
        };
      }

      const res = this.db.prepare(`DELETE FROM ${tableName} WHERE id = ?`).run(cleanId);
      const deleted = Number(res.changes || 0) > 0;
      const now = new Date().toISOString();
      const nextVersion = deleted
        ? this.bumpCollectionMetaVersion(key, now)
        : (metaRow?.version ?? 0);

      return {
        conflict: false as const,
        deleted,
        version: nextVersion,
        updatedAt: now,
      };
    });
  }

  queryTimelinePage(opts?: {
    limit?: number;
    offset?: number;
    monthKey?: string;
    includeMonths?: boolean;
    before?: {
      date: string;
      time: string;
      seq: number;
      id: string;
    };
  }): {
    items: unknown[];
    total: number;
    hasMore: boolean;
    nextOffset: number;
    nextCursor: { date: string; time: string; seq: number; id: string } | null;
    version: number;
    exists: boolean;
    months?: Array<{ key: string; count: number }>;
  } {
    const limit = Math.min(200, Math.max(1, Math.floor(opts?.limit ?? 60)));
    const offset = Math.max(0, Math.floor(opts?.offset ?? 0));
    const monthKey =
      typeof opts?.monthKey === 'string' && /^\d{4}-\d{2}$/.test(opts.monthKey)
        ? opts.monthKey
        : '';

    const whereParts: string[] = [];
    const whereParams: Array<string | number> = [];

    if (monthKey) {
      whereParts.push('substr(date, 1, 7) = ?');
      whereParams.push(monthKey);
    }

    const countWhere = whereParts.length > 0 ? `WHERE ${whereParts.join(' AND ')}` : '';
    const countRow = this.db
      .prepare(`SELECT COUNT(*) AS cnt FROM timeline_entries ${countWhere}`)
      .get(...whereParams) as { cnt: number };
    const total = Number(countRow?.cnt || 0);

    const rowWhereParts = [...whereParts];
    const rowParams: Array<string | number> = [...whereParams];
    const useCursor =
      opts?.before &&
      typeof opts.before.date === 'string' &&
      typeof opts.before.time === 'string' &&
      typeof opts.before.seq === 'number' &&
      Number.isFinite(opts.before.seq) &&
      typeof opts.before.id === 'string';

    if (useCursor && opts.before) {
      rowWhereParts.push(
        '((date < ?) OR (date = ? AND time < ?) OR (date = ? AND time = ? AND seq > ?) OR (date = ? AND time = ? AND seq = ? AND id > ?))'
      );
      rowParams.push(
        opts.before.date,
        opts.before.date,
        opts.before.time,
        opts.before.date,
        opts.before.time,
        opts.before.seq,
        opts.before.date,
        opts.before.time,
        opts.before.seq,
        opts.before.id
      );
    }

    const rowWhere = rowWhereParts.length > 0 ? `WHERE ${rowWhereParts.join(' AND ')}` : '';
    const fetchLimit = limit + 1;
    const rows = (useCursor
      ? this.db
          .prepare(
            `SELECT id, date, time, seq, data_json FROM timeline_entries ${rowWhere}
             ORDER BY date DESC, time DESC, seq ASC, id ASC
             LIMIT ?`
          )
          .all(...rowParams, fetchLimit)
      : this.db
          .prepare(
            `SELECT id, date, time, seq, data_json FROM timeline_entries ${rowWhere}
             ORDER BY date DESC, time DESC, seq ASC, id ASC
             LIMIT ? OFFSET ?`
          )
          .all(...rowParams, fetchLimit, offset)) as Array<{
      id: string;
      date: string;
      time: string;
      seq: number;
      data_json: string;
    }>;

    const hasMore = rows.length > limit;
    const pageRows = hasMore ? rows.slice(0, limit) : rows;
    const items: unknown[] = [];
    for (const r of pageRows) {
      try {
        items.push(JSON.parse(r.data_json));
      } catch {
        // Ignore malformed row
      }
    }

    const lastRow = pageRows.length > 0 ? pageRows[pageRows.length - 1] : null;
    const nextCursor =
      hasMore && lastRow
        ? {
            date: lastRow.date,
            time: lastRow.time,
            seq: Number(lastRow.seq),
            id: lastRow.id,
          }
        : null;

    const metaRow = this.db
      .prepare('SELECT version FROM kv_state WHERE key = ?')
      .get('timeline') as { version: number } | undefined;

    let months: Array<{ key: string; count: number }> | undefined;
    if (opts?.includeMonths) {
      const monthRows = this.db
        .prepare(
          `SELECT substr(date, 1, 7) AS month_key, COUNT(*) AS cnt
           FROM timeline_entries
           WHERE length(date) >= 7
           GROUP BY month_key
           ORDER BY month_key DESC`
        )
        .all() as Array<{ month_key: string; cnt: number }>;
      months = monthRows
        .filter((m) => /^\d{4}-\d{2}$/.test(m.month_key))
        .map((m) => ({ key: m.month_key, count: Number(m.cnt || 0) }));
    }

    return {
      items,
      total,
      hasMore,
      nextOffset: useCursor ? offset + pageRows.length : offset + pageRows.length,
      nextCursor,
      version: Number(metaRow?.version || 0),
      exists: Boolean(metaRow) || total > 0,
      ...(months ? { months } : {}),
    };
  }

  applyElderInteraction(params: {
    entryId: string;
    action: 'heart' | 'note';
    author?: string;
    text?: string;
    includeFullTimeline?: boolean;
  }):
    | {
        ok: true;
        timeline: StateRecord;
        version: number;
        updatedAt: string;
        item: Record<string, unknown>;
        auditLogs?: StateRecord;
      }
    | { ok: false; status: number; error: string } {
    const row = this.db
      .prepare('SELECT data_json FROM timeline_entries WHERE id = ?')
      .get(params.entryId) as { data_json: string } | undefined;
    if (!row) {
      const countRow = this.db
        .prepare('SELECT COUNT(*) AS cnt FROM timeline_entries')
        .get() as { cnt: number };
      if (Number(countRow?.cnt || 0) === 0) {
        return { ok: false, status: 404, error: '相册暂无记录' };
      }
      return { ok: false, status: 404, error: '未找到对应的成长瞬影' };
    }

    let target: Record<string, unknown>;
    try {
      target = { ...(JSON.parse(row.data_json) as Record<string, unknown>) };
    } catch {
      return { ok: false, status: 500, error: '成长记录数据异常' };
    }

    const hhmm = new Date().toTimeString().slice(0, 5);
    let auditDetail = '';

    if (params.action === 'heart') {
      const already = Boolean(target.heartedByElder);
      const prevHearts = typeof target.hearts === 'number' ? target.hearts : 0;
      target.heartedByElder = !already;
      target.hearts = Math.max(0, prevHearts + (already ? -1 : 1));
      auditDetail = `${String(target.title || '照片')}（红心 ${target.hearts}）`;
    } else {
      const cleanText = (params.text || '').trim().slice(0, 240);
      if (!cleanText) {
        return { ok: false, status: 400, error: '请输入留言内容' };
      }
      const cleanAuthor = (params.author || '长辈').trim().slice(0, 16) || '长辈';
      const existingNotes = Array.isArray(target.familyNotes) ? target.familyNotes : [];
      target.familyNotes = [
        ...existingNotes,
        {
          id: `fn-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`,
          author: cleanAuthor,
          text: cleanText,
          time: hhmm,
        },
      ];
      auditDetail = `${cleanAuthor}：${cleanText}`;
    }

    const now = new Date().toISOString();
    const nextVersion = this.withTransaction(() => {
      this.db
        .prepare('UPDATE timeline_entries SET data_json = ?, updated_at = ? WHERE id = ?')
        .run(JSON.stringify(target), now, params.entryId);
      return this.bumpCollectionMetaVersion('timeline', now);
    });

    const timelineRecord: StateRecord = {
      key: 'timeline',
      value: params.includeFullTimeline === false ? [] : this.readNormalizedItems('timeline'),
      version: nextVersion,
      updatedAt: now,
    };

    let auditRecord: StateRecord | undefined;
    const existingAudit = this.getCollection('auditLogs');
    const prevLogs = Array.isArray(existingAudit?.value) ? (existingAudit.value as unknown[]) : [];
    const nextLogs = [
      {
        id: `audit-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`,
        timestamp: hhmm,
        role: 'grandparent',
        action: params.action === 'heart' ? '长辈送出红心' : '亲友暖心留言',
        detail: auditDetail,
      },
      ...prevLogs.slice(0, 49),
    ];
    const savedAudit = this.putCollection('auditLogs', nextLogs, undefined, true);
    if (!savedAudit.conflict) {
      auditRecord = savedAudit.record;
    }

    return {
      ok: true,
      timeline: timelineRecord,
      version: nextVersion,
      updatedAt: now,
      item: target,
      auditLogs: auditRecord,
    };
  }

  // ---------- Media Disk Vault (Large Originals + Video Streaming) ----------

  private resolveSafeMediaPath(filename: string): string {
    const resolved = path.resolve(this.mediaDir, filename);
    if (!resolved.startsWith(this.mediaDir + path.sep)) {
      throw new Error('Invalid media path');
    }
    return resolved;
  }

  private finalizeMediaRecord(
    safeId: string,
    filename: string,
    mime: string,
    mediaKind: MediaKind,
    sizeBytes: number
  ): MediaRecord {
    const now = new Date().toISOString();
    const stmt = this.db.prepare(
      `INSERT INTO media_files (id, filename, mime, media_kind, size_bytes, created_at)
       VALUES (?, ?, ?, ?, ?, ?)
       ON CONFLICT(id) DO UPDATE SET
         filename = excluded.filename,
         mime = excluded.mime,
         media_kind = excluded.media_kind,
         size_bytes = excluded.size_bytes`
    );
    stmt.run(safeId, filename, mime, mediaKind, sizeBytes, now);

    return {
      id: safeId,
      filename,
      mime,
      mediaKind,
      sizeBytes,
      createdAt: now,
    };
  }

  saveMediaFromDataUrl(dataUrl: string, requestedId?: string): MediaRecord {
    const match = /^data:(image\/(?:jpeg|jpg|png|webp|gif));base64,([A-Za-z0-9+/=\s]+)$/.exec(
      dataUrl.trim()
    );
    if (!match) {
      throw new Error('仅支持 JPEG / PNG / WebP / GIF 图片');
    }
    const base64Body = match[2].replace(/\s+/g, '');
    const buf = Buffer.from(base64Body, 'base64');
    if (buf.length === 0 || buf.length > MAX_JSON_MEDIA_BYTES) {
      throw new Error('图片大小超出 JSON 传输限制，请使用原图直传通道');
    }
    const detectedMime = detectMediaMimeFromHeader(buf);
    const meta = detectedMime ? MIME_TO_META[detectedMime] : undefined;
    if (!detectedMime || !meta || meta.kind !== 'image') {
      throw new Error('图片文件头校验失败');
    }

    const safeId =
      requestedId && SAFE_MEDIA_ID_RE.test(requestedId)
        ? requestedId
        : `img_${crypto.randomUUID().replace(/-/g, '')}`;
    const filename = `${safeId}.${meta.ext}`;
    const targetPath = this.resolveSafeMediaPath(filename);

    fs.writeFileSync(targetPath, buf);
    return this.finalizeMediaRecord(safeId, filename, detectedMime, meta.kind, buf.length);
  }

  async saveMediaFromStream(
    readable: AsyncIterable<Buffer | Uint8Array>,
    opts?: { requestedId?: string; mimeHint?: string; maxBytes?: number }
  ): Promise<MediaRecord> {
    const maxBytes = opts?.maxBytes ?? getMaxStreamMediaBytes();
    const tmpName = `.upload_${crypto.randomUUID().replace(/-/g, '')}.tmp`;
    const tmpPath = this.resolveSafeMediaPath(tmpName);
    const ws = fs.createWriteStream(tmpPath);

    let totalBytes = 0;
    const headParts: Buffer[] = [];
    let headLen = 0;
    let aborted = false;

    const cleanupTmp = () => {
      try {
        if (fs.existsSync(tmpPath)) fs.unlinkSync(tmpPath);
      } catch {
        // Ignore cleanup failure
      }
    };

    try {
      for await (const rawChunk of readable) {
        const chunk = Buffer.isBuffer(rawChunk) ? rawChunk : Buffer.from(rawChunk);
        if (chunk.length === 0) continue;

        totalBytes += chunk.length;
        if (totalBytes > maxBytes) {
          aborted = true;
          throw new Error(`文件体积超过上限（最大支持 ${Math.round(maxBytes / (1024 * 1024))} MB）`);
        }

        if (headLen < 64) {
          const take = chunk.subarray(0, 64 - headLen);
          headParts.push(take);
          headLen += take.length;
        }

        if (!ws.write(chunk)) {
          await new Promise<void>((resolve, reject) => {
            const onDrain = () => {
              ws.off('error', onError);
              resolve();
            };
            const onError = (err: Error) => {
              ws.off('drain', onDrain);
              reject(err);
            };
            ws.once('drain', onDrain);
            ws.once('error', onError);
          });
        }
      }

      await new Promise<void>((resolve, reject) => {
        const onFinish = () => {
          ws.off('error', onError);
          resolve();
        };
        const onError = (err: Error) => {
          ws.off('finish', onFinish);
          reject(err);
        };
        ws.once('finish', onFinish);
        ws.once('error', onError);
        ws.end();
      });

      if (totalBytes === 0) {
        throw new Error('上传文件不能为空');
      }

      const headBuf = Buffer.concat(headParts);
      const detectedMime = detectMediaMimeFromHeader(headBuf, opts?.mimeHint);
      const meta = detectedMime ? MIME_TO_META[detectedMime] : undefined;
      if (!detectedMime || !meta) {
        throw new Error('不支持的文件格式，请上传 JPG/PNG/WebP/HEIC 照片或 MP4/MOV/WebM 视频');
      }

      const prefix = meta.kind === 'video' ? 'vid_' : 'img_';
      const safeId =
        opts?.requestedId && SAFE_MEDIA_ID_RE.test(opts.requestedId)
          ? opts.requestedId
          : `${prefix}${crypto.randomUUID().replace(/-/g, '')}`;
      const filename = `${safeId}.${meta.ext}`;
      const targetPath = this.resolveSafeMediaPath(filename);

      // Remove old file with another extension if overwriting same id
      const existing = this.getMedia(safeId);
      if (existing && existing.filePath !== targetPath) {
        try {
          fs.unlinkSync(existing.filePath);
        } catch {
          // Ignore old file removal errors
        }
      }

      fs.renameSync(tmpPath, targetPath);
      return this.finalizeMediaRecord(safeId, filename, detectedMime, meta.kind, totalBytes);
    } catch (err) {
      if (!aborted) {
        try {
          ws.destroy();
        } catch {
          // Ignore stream destroy errors
        }
      } else {
        try {
          ws.destroy();
        } catch {
          // Ignore
        }
      }
      cleanupTmp();
      throw err;
    }
  }

  getMedia(id: string): { record: MediaRecord; filePath: string } | null {
    if (!SAFE_MEDIA_ID_RE.test(id)) return null;
    const stmt = this.db.prepare(
      'SELECT id, filename, mime, media_kind, size_bytes, created_at FROM media_files WHERE id = ?'
    );
    const row = stmt.get(id) as
      | {
          id: string;
          filename: string;
          mime: string;
          media_kind?: string;
          size_bytes: number;
          created_at: string;
        }
      | undefined;
    if (!row) return null;
    const filePath = this.resolveSafeMediaPath(row.filename);
    if (!fs.existsSync(filePath)) return null;
    const kind: MediaKind =
      row.media_kind === 'video' || row.mime.startsWith('video/') ? 'video' : 'image';
    return {
      record: {
        id: row.id,
        filename: row.filename,
        mime: row.mime,
        mediaKind: kind,
        sizeBytes: row.size_bytes,
        createdAt: row.created_at,
      },
      filePath,
    };
  }

  private resolveSafeThumbPath(filename: string): string {
    const resolved = path.resolve(this.thumbDir, filename);
    if (!resolved.startsWith(this.thumbDir + path.sep)) {
      throw new Error('Invalid thumb path');
    }
    return resolved;
  }

  private thumbMetaCache = new Map<
    string,
    { filePath: string; mime: string; sizeBytes: number; filename: string }
  >();

  private setThumbMetaCache(
    id: string,
    meta: { filePath: string; mime: string; sizeBytes: number; filename: string }
  ): void {
    if (this.thumbMetaCache.has(id)) this.thumbMetaCache.delete(id);
    this.thumbMetaCache.set(id, meta);
    if (this.thumbMetaCache.size > 2000) {
      const oldest = this.thumbMetaCache.keys().next().value;
      if (oldest) this.thumbMetaCache.delete(oldest);
    }
  }

  private removeThumbsForId(id: string): void {
    this.thumbMetaCache.delete(id);
    if (!SAFE_MEDIA_ID_RE.test(id)) return;
    for (const ext of ['webp', 'jpg', 'png']) {
      try {
        const p = this.resolveSafeThumbPath(`${id}.${ext}`);
        if (fs.existsSync(p)) fs.unlinkSync(p);
      } catch {
        // Ignore thumb removal errors
      }
    }
  }

  saveMediaThumbFromBuffer(
    id: string,
    buf: Buffer
  ): { id: string; mime: string; sizeBytes: number; url: string } {
    if (!SAFE_MEDIA_ID_RE.test(id)) {
      throw new Error('无效的媒体 ID');
    }
    if (buf.length === 0 || buf.length > 2 * 1024 * 1024) {
      throw new Error('缩略图大小需在 1B 到 2MB 之间');
    }
    const detectedMime = detectMediaMimeFromHeader(buf);
    if (
      detectedMime !== 'image/jpeg' &&
      detectedMime !== 'image/webp' &&
      detectedMime !== 'image/png'
    ) {
      throw new Error('缩略图仅支持 JPEG / WebP / PNG');
    }
    const ext = MIME_TO_META[detectedMime].ext;
    const filename = `${id}.${ext}`;
    const targetPath = this.resolveSafeThumbPath(filename);
    const tmpPath = this.resolveSafeThumbPath(`.thumb_${crypto.randomUUID().replace(/-/g, '')}.tmp`);
    this.removeThumbsForId(id);
    try {
      fs.writeFileSync(tmpPath, buf);
      fs.renameSync(tmpPath, targetPath);
    } catch (err) {
      try {
        if (fs.existsSync(tmpPath)) fs.unlinkSync(tmpPath);
      } catch {
        // Ignore
      }
      throw err;
    }
    this.setThumbMetaCache(id, {
      filePath: targetPath,
      mime: detectedMime,
      sizeBytes: buf.length,
      filename,
    });
    return {
      id,
      mime: detectedMime,
      sizeBytes: buf.length,
      url: `/api/media/${encodeURIComponent(id)}/thumb`,
    };
  }

  getMediaThumb(
    id: string
  ): { filePath: string; mime: string; sizeBytes: number; filename: string } | null {
    if (!SAFE_MEDIA_ID_RE.test(id)) return null;
    const cached = this.thumbMetaCache.get(id);
    if (cached) {
      this.thumbMetaCache.delete(id);
      this.thumbMetaCache.set(id, cached);
      return cached;
    }
    const candidates: Array<{ ext: string; mime: string }> = [
      { ext: 'webp', mime: 'image/webp' },
      { ext: 'jpg', mime: 'image/jpeg' },
      { ext: 'png', mime: 'image/png' },
    ];
    for (const c of candidates) {
      const filename = `${id}.${c.ext}`;
      const filePath = this.resolveSafeThumbPath(filename);
      if (fs.existsSync(filePath)) {
        try {
          const stat = fs.statSync(filePath);
          const meta = { filePath, mime: c.mime, sizeBytes: stat.size, filename };
          this.setThumbMetaCache(id, meta);
          return meta;
        } catch {
          return null;
        }
      }
    }
    return null;
  }

  async getMediaThumbAsync(
    id: string
  ): Promise<{ filePath: string; mime: string; sizeBytes: number; filename: string } | null> {
    if (!SAFE_MEDIA_ID_RE.test(id)) return null;
    const cached = this.thumbMetaCache.get(id);
    if (cached) {
      this.thumbMetaCache.delete(id);
      this.thumbMetaCache.set(id, cached);
      return cached;
    }
    const candidates: Array<{ ext: string; mime: string }> = [
      { ext: 'webp', mime: 'image/webp' },
      { ext: 'jpg', mime: 'image/jpeg' },
      { ext: 'png', mime: 'image/png' },
    ];
    for (const c of candidates) {
      const filename = `${id}.${c.ext}`;
      const filePath = this.resolveSafeThumbPath(filename);
      try {
        const stat = await fs.promises.stat(filePath);
        if (stat.isFile()) {
          const meta = { filePath, mime: c.mime, sizeBytes: stat.size, filename };
          this.setThumbMetaCache(id, meta);
          return meta;
        }
      } catch {
        // Not found for this extension; try next candidate
      }
    }
    return null;
  }

  deleteMedia(id: string): boolean {
    if (!SAFE_MEDIA_ID_RE.test(id)) return false;
    const existing = this.getMedia(id);
    if (existing) {
      try {
        fs.unlinkSync(existing.filePath);
      } catch {
        // Ignore missing file on disk
      }
    }
    this.removeThumbsForId(id);
    const stmt = this.db.prepare('DELETE FROM media_files WHERE id = ?');
    const res = stmt.run(id);
    return Number(res.changes || 0) > 0;
  }

  getStats(): {
    collectionCount: number;
    mediaCount: number;
    videoCount: number;
    mediaBytes: number;
    sqliteBytes: number;
    dataDir: string;
    maxMediaMB: number;
  } {
    const cStmt = this.db.prepare(
      "SELECT COUNT(*) AS cnt FROM kv_state WHERE substr(key, 1, 2) != '__'"
    );
    const cRow = cStmt.get() as { cnt: number };

    const mStmt = this.db.prepare(
      `SELECT COUNT(*) AS cnt,
              SUM(CASE WHEN media_kind = 'video' THEN 1 ELSE 0 END) AS vid_cnt,
              COALESCE(SUM(size_bytes), 0) AS total
       FROM media_files`
    );
    const mRow = mStmt.get() as { cnt: number; vid_cnt: number | null; total: number };

    let sqliteBytes = 0;
    try {
      sqliteBytes = fs.statSync(this.dbPath).size;
    } catch {
      sqliteBytes = 0;
    }

    return {
      collectionCount: Number(cRow.cnt || 0),
      mediaCount: Number(mRow.cnt || 0),
      videoCount: Number(mRow.vid_cnt || 0),
      mediaBytes: Number(mRow.total || 0),
      sqliteBytes,
      dataDir: this.dataDir,
      maxMediaMB: Math.round(getMaxStreamMediaBytes() / (1024 * 1024)),
    };
  }

  close(): void {
    this.db.close();
  }
}

