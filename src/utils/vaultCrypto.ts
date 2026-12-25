/**
 * Production client-side utilities:
 * 1. Envelope Encryption for 3-2-1 .vault.json backups (PBKDF2-SHA256 + AES-256-GCM)
 * 2. Perceptual Hash (64-bit dHash via 9x8 grayscale canvas + Hamming distance deduplication)
 */

export function bytesToBase64(bytes: Uint8Array): string {
  let binary = '';
  const chunkSize = 0x8000;
  for (let i = 0; i < bytes.length; i += chunkSize) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunkSize));
  }
  return btoa(binary);
}

export function base64ToBytes(base64: string): Uint8Array {
  const binary = atob(base64.trim());
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes;
}

function bytesToHex(bytes: Uint8Array): string {
  return Array.from(bytes)
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
}

async function deriveKek(passphrase: string, salt: Uint8Array, iterations = 120000): Promise<CryptoKey> {
  const keyMaterial = await window.crypto.subtle.importKey(
    'raw',
    new TextEncoder().encode(passphrase),
    { name: 'PBKDF2' },
    false,
    ['deriveKey']
  );
  return window.crypto.subtle.deriveKey(
    {
      name: 'PBKDF2',
      salt: salt as BufferSource,
      iterations,
      hash: 'SHA-256',
    },
    keyMaterial,
    { name: 'AES-GCM', length: 256 },
    false,
    ['encrypt', 'decrypt']
  );
}

export interface EnvelopeKeyBundle {
  version: number;
  kdf: 'PBKDF2-HMAC-SHA256';
  iterations: number;
  kekSaltBase64: string;
  wrapIvBase64: string;
  wrappedDekBase64: string;
  dekFingerprint: string;
  rotatedAt: string;
}

async function computeDekFingerprint(rawDek: Uint8Array): Promise<string> {
  const digest = await window.crypto.subtle.digest('SHA-256', rawDek as BufferSource);
  return bytesToHex(new Uint8Array(digest)).slice(0, 12).toUpperCase();
}

export async function wrapDekWithPassphrase(
  rawDek: Uint8Array,
  passphrase: string,
  iterations = 120000
): Promise<EnvelopeKeyBundle> {
  const kekSalt = window.crypto.getRandomValues(new Uint8Array(16));
  const wrapIv = window.crypto.getRandomValues(new Uint8Array(12));
  const kek = await deriveKek(passphrase, kekSalt, iterations);

  const wrappedBuf = await window.crypto.subtle.encrypt(
    { name: 'AES-GCM', iv: wrapIv as BufferSource, tagLength: 128 },
    kek,
    rawDek as BufferSource
  );

  return {
    version: 1,
    kdf: 'PBKDF2-HMAC-SHA256',
    iterations,
    kekSaltBase64: bytesToBase64(kekSalt),
    wrapIvBase64: bytesToBase64(wrapIv),
    wrappedDekBase64: bytesToBase64(new Uint8Array(wrappedBuf)),
    dekFingerprint: await computeDekFingerprint(rawDek),
    rotatedAt: new Date().toISOString(),
  };
}

export async function unwrapDekWithPassphrase(
  bundle: EnvelopeKeyBundle,
  passphrase: string
): Promise<Uint8Array> {
  const kek = await deriveKek(
    passphrase,
    base64ToBytes(bundle.kekSaltBase64),
    bundle.iterations
  );
  const unwrapped = await window.crypto.subtle.decrypt(
    { name: 'AES-GCM', iv: base64ToBytes(bundle.wrapIvBase64) as BufferSource, tagLength: 128 },
    kek,
    base64ToBytes(bundle.wrappedDekBase64) as BufferSource
  );
  return new Uint8Array(unwrapped);
}

export interface EncryptedVaultBackup {
  format: 'shiguang-vault';
  version: 2;
  createdAt: string;
  envelope: EnvelopeKeyBundle;
  payloadIvBase64: string;
  payloadCipherBase64: string;
}

export async function exportEncryptedVault(
  payloadObj: unknown,
  passphrase: string,
  existingRawDek?: Uint8Array
): Promise<EncryptedVaultBackup> {
  const rawDek = existingRawDek ?? window.crypto.getRandomValues(new Uint8Array(32));
  const envelope = await wrapDekWithPassphrase(rawDek, passphrase);
  const dekKey = await window.crypto.subtle.importKey(
    'raw',
    rawDek as BufferSource,
    { name: 'AES-GCM', length: 256 },
    false,
    ['encrypt']
  );
  const iv = window.crypto.getRandomValues(new Uint8Array(12));
  const plainBytes = new TextEncoder().encode(JSON.stringify(payloadObj));
  const cipherBuf = await window.crypto.subtle.encrypt(
    { name: 'AES-GCM', iv: iv as BufferSource, tagLength: 128 },
    dekKey,
    plainBytes as BufferSource
  );

  return {
    format: 'shiguang-vault',
    version: 2,
    createdAt: new Date().toISOString(),
    envelope,
    payloadIvBase64: bytesToBase64(iv),
    payloadCipherBase64: bytesToBase64(new Uint8Array(cipherBuf)),
  };
}

export async function importEncryptedVault<T>(
  backup: EncryptedVaultBackup,
  passphrase: string
): Promise<T> {
  const rawDek = await unwrapDekWithPassphrase(backup.envelope, passphrase);
  const dekKey = await window.crypto.subtle.importKey(
    'raw',
    rawDek as BufferSource,
    { name: 'AES-GCM', length: 256 },
    false,
    ['decrypt']
  );
  const plainBuf = await window.crypto.subtle.decrypt(
    {
      name: 'AES-GCM',
      iv: base64ToBytes(backup.payloadIvBase64) as BufferSource,
      tagLength: 128,
    },
    dekKey,
    base64ToBytes(backup.payloadCipherBase64) as BufferSource
  );
  return JSON.parse(new TextDecoder().decode(plainBuf)) as T;
}

/**
 * Computes a real 64-bit Perceptual Difference Hash (dHash) from any image URL or Data URL.
 * Works entirely offline in memory using a 9x8 grayscale canvas.
 */
export async function computeImageDHash(src: string): Promise<string> {
  const img = await new Promise<HTMLImageElement>((resolve, reject) => {
    const el = new Image();
    el.crossOrigin = 'anonymous';
    el.onload = () => resolve(el);
    el.onerror = () => reject(new Error('无法加载图片计算感知哈希'));
    el.src = src;
  });

  const canvas = document.createElement('canvas');
  canvas.width = 9;
  canvas.height = 8;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('浏览器不支持 Canvas');
  ctx.drawImage(img, 0, 0, 9, 8);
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

export function hammingDistanceHex(hashA: string, hashB: string): number {
  if (!hashA || !hashB || hashA.length !== hashB.length) return 64;
  let dist = 0;
  for (let i = 0; i < hashA.length; i++) {
    const x = parseInt(hashA[i], 16) ^ parseInt(hashB[i], 16);
    dist += x.toString(2).split('1').length - 1;
  }
  return dist;
}

export function dHashSimilarityPercent(hashA: string, hashB: string): number {
  const dist = hammingDistanceHex(hashA, hashB);
  return Math.max(0, Math.round(((64 - dist) / 64) * 100));
}

function fnv1aHex64(bytes: Uint8Array, seedHi = 0xcbf29ce4, seedLo = 0x84222325): string {
  // Dual 32-bit FNV-1a accumulators -> fast deterministic 16-hex fingerprint even on non-HTTPS LAN
  let h1 = seedHi >>> 0;
  let h2 = seedLo >>> 0;
  for (let i = 0; i < bytes.length; i++) {
    const b = bytes[i];
    h1 ^= b;
    h1 = Math.imul(h1, 0x01000193) >>> 0;
    h2 ^= b ^ ((i & 0xff) * 31);
    h2 = Math.imul(h2, 0x85ebca6b) >>> 0;
  }
  return `${h1.toString(16).padStart(8, '0')}${h2.toString(16).padStart(8, '0')}`.toUpperCase();
}

export function computeFastFileHashFromParts(totalSize: number, parts: Uint8Array[]): string {
  let mergedLen = 8;
  for (const p of parts) mergedLen += p.length;
  const combined = new Uint8Array(mergedLen);
  const view = new DataView(combined.buffer);
  view.setUint32(0, Math.floor(totalSize / 4294967296), false);
  view.setUint32(4, totalSize >>> 0, false);
  let offset = 8;
  for (const p of parts) {
    combined.set(p, offset);
    offset += p.length;
  }
  return `S${totalSize.toString(36).toUpperCase()}-${fnv1aHex64(combined)}`;
}

/**
 * Computes a deterministic <2ms file fingerprint from size + head/mid/tail 64KB slices.
 * Works offline and on plain HTTP LAN without reading entire multi-hundred-MB videos into RAM.
 */
export async function computeFastFileHash(file: Blob): Promise<string> {
  const chunk = 65536;
  const size = file.size;
  if (size <= chunk * 3) {
    const buf = new Uint8Array(await file.arrayBuffer());
    return computeFastFileHashFromParts(size, [buf]);
  }
  const midStart = Math.max(0, Math.floor(size / 2) - Math.floor(chunk / 2));
  const tailStart = Math.max(0, size - chunk);
  const [head, mid, tail] = await Promise.all([
    file.slice(0, chunk).arrayBuffer(),
    file.slice(midStart, midStart + chunk).arrayBuffer(),
    file.slice(tailStart, size).arrayBuffer(),
  ]);
  return computeFastFileHashFromParts(size, [
    new Uint8Array(head),
    new Uint8Array(mid),
    new Uint8Array(tail),
  ]);
}
