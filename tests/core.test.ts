import assert from 'node:assert/strict';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { Readable } from 'node:stream';
import { after, before, describe, it } from 'node:test';
import { createApiApp } from '../server.ts';
import { LocalVaultDb } from '../server/db.ts';
import { calculateAgeInfo, DEFAULT_BABY_PROFILE } from '../src/data/domainTypes.ts';
import { estimateZScoreAndPercentile, WHO_STANDARDS } from '../src/data/whoGrowthData.ts';
import {
  addMinutesToDateTime,
  compareTimelineEntriesDesc,
  computeBabyAgeTag,
  computeSessionSpan,
  formatLocalYmd,
} from '../src/utils/dateLocal.ts';
import {
  parseJpegExifTimestamp,
  parseMp4CreationTimestamp,
  parseMp4CreationTimestampFromReader,
} from '../src/utils/mediaMetadata.ts';
import {
  computeFastFileHash,
  computeFastFileHashFromParts,
} from '../src/utils/vaultCrypto.ts';

function localDateDaysAgo(days: number): string {
  const d = new Date(Date.now() - days * 86400000);
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

function makeFakeJpeg(sizeBytes: number): Buffer {
  const buf = Buffer.alloc(sizeBytes, 0xaa);
  buf[0] = 0xff;
  buf[1] = 0xd8;
  buf[2] = 0xff;
  buf[3] = 0xe0;
  return buf;
}

function makeFakeMp4(sizeBytes: number): Buffer {
  const buf = Buffer.alloc(sizeBytes, 0x11);
  // ISO BMFF header: 4-byte box size + "ftyp" + "isom"
  buf.writeUInt32BE(24, 0);
  buf.write('ftypisom', 4, 'ascii');
  // Seed recognizable pattern inside slices for Range validation
  for (let i = 32; i < sizeBytes; i++) {
    buf[i] = i % 251;
  }
  return buf;
}

describe('Core Growth & Premature Correction Calculations', () => {
  it('computes actual age and premature corrected age accurately', () => {
    const birthDate = localDateDaysAgo(100);
    const term = calculateAgeInfo({
      ...DEFAULT_BABY_PROFILE,
      birthDate,
      isPremature: false,
      gestationalWeeks: 40,
    });
    assert.equal(term.actualDays, 100);
    assert.equal(term.correctionDays, 0);
    assert.equal(term.correctedDays, 100);

    const premie = calculateAgeInfo({
      ...DEFAULT_BABY_PROFILE,
      birthDate,
      isPremature: true,
      gestationalWeeks: 34,
    });
    assert.equal(premie.actualDays, 100);
    assert.equal(premie.correctionDays, 42);
    assert.equal(premie.correctedDays, 58);
  });

  it('estimates WHO Z-score and percentile monotonically around P50', () => {
    const points = WHO_STANDARDS.boy.weight;
    const median = estimateZScoreAndPercentile(points, 3, 6.4);
    assert.equal(median.zScore, 0);
    assert.equal(median.percentile, 50);

    const low = estimateZScoreAndPercentile(points, 3, 5.1);
    const high = estimateZScoreAndPercentile(points, 3, 7.9);
    assert.ok(low.zScore < 0 && low.percentile >= 1 && low.percentile < 15);
    assert.ok(high.zScore > 0 && high.percentile <= 99 && high.percentile > 85);
  });
});

function makeJpegWithExifDateTime(dateAscii: string, littleEndian: boolean): ArrayBuffer {
  // Construct minimal JPEG SOI + APP1 Exif + TIFF + IFD0 (ExifIFDPointer) + ExifIFD (DateTimeOriginal)
  const buf = Buffer.alloc(128, 0);
  buf.writeUInt16BE(0xffd8, 0); // SOI
  buf.writeUInt16BE(0xffe1, 2); // APP1
  buf.writeUInt16BE(110, 4); // APP1 length
  buf.write('Exif\0\0', 6, 'ascii');
  const tiff = 12;
  buf.write(littleEndian ? 'II' : 'MM', tiff, 'ascii');
  const write16 = (off: number, val: number) =>
    littleEndian ? buf.writeUInt16LE(val, off) : buf.writeUInt16BE(val, off);
  const write32 = (off: number, val: number) =>
    littleEndian ? buf.writeUInt32LE(val, off) : buf.writeUInt32BE(val, off);

  write16(tiff + 2, 42);
  write32(tiff + 4, 8); // IFD0 offset = 8 (abs tiff + 8 = 20)

  const ifd0 = tiff + 8;
  write16(ifd0, 1); // 1 entry
  write16(ifd0 + 2, 0x8769); // ExifIFDPointer
  write16(ifd0 + 4, 4); // LONG
  write32(ifd0 + 6, 1);
  write32(ifd0 + 10, 26); // ExifIFD offset = 26 (abs tiff + 26 = 38)
  write32(ifd0 + 14, 0);

  const exifIfd = tiff + 26;
  write16(exifIfd, 1); // 1 entry
  write16(exifIfd + 2, 0x9003); // DateTimeOriginal
  write16(exifIfd + 4, 2); // ASCII
  write32(exifIfd + 6, 20); // "YYYY:MM:DD HH:MM:SS\0"
  write32(exifIfd + 10, 44); // string offset = 44 (abs tiff + 44 = 56)
  write32(exifIfd + 14, 0);

  buf.write(`${dateAscii}\0`, tiff + 44, 'ascii');
  return buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength);
}

describe('Media Capture Timestamp Extraction & Timeline Ordering', () => {
  it('parses JPEG EXIF DateTimeOriginal in both big-endian and little-endian TIFF', () => {
    const mm = parseJpegExifTimestamp(makeJpegWithExifDateTime('2026:10:15 09:42:18', false));
    assert.deepEqual(mm, { date: '2026-10-15', time: '09:42' });

    const ii = parseJpegExifTimestamp(makeJpegWithExifDateTime('2026:11:03 18:05:00', true));
    assert.deepEqual(ii, { date: '2026-11-03', time: '18:05' });
  });

  it('parses MP4 moov -> mvhd creation_time across mdat hops', async () => {
    const targetUtc = new Date('2026-10-20T06:15:00Z');
    const mp4EpochSec = Math.floor(targetUtc.getTime() / 1000) + 2082844800;

    // ftyp (24) + free/mdat (32) + moov (40 containing mvhd 32)
    const buf = Buffer.alloc(96, 0);
    buf.writeUInt32BE(24, 0);
    buf.write('ftypisom', 4, 'ascii');
    buf.writeUInt32BE(32, 24);
    buf.write('mdat', 28, 'ascii');
    buf.writeUInt32BE(40, 56);
    buf.write('moov', 60, 'ascii');
    buf.writeUInt32BE(32, 64);
    buf.write('mvhd', 68, 'ascii');
    buf.writeUInt8(0, 72); // version 0
    buf.writeUInt32BE(mp4EpochSec, 76); // creation_time

    const parsed = await parseMp4CreationTimestamp(new Blob([buf], { type: 'video/mp4' }));
    assert.ok(parsed);
    assert.equal(parsed.date, formatLocalYmd(targetUtc));
    const expectedHH = String(targetUtc.getHours()).padStart(2, '0');
    const expectedMM = String(targetUtc.getMinutes()).padStart(2, '0');
    assert.equal(parsed.time, `${expectedHH}:${expectedMM}`);

    // Verify Range-style async slice reader produces identical result with zero wasted full-file download
    let sliceCalls = 0;
    const rangedParsed = await parseMp4CreationTimestampFromReader({
      size: buf.length,
      readSlice: async (start, end) => {
        sliceCalls += 1;
        return buf.subarray(start, end).buffer.slice(
          buf.subarray(start, end).byteOffset,
          buf.subarray(start, end).byteOffset + (end - start)
        );
      },
    });
    assert.deepEqual(rangedParsed, parsed);
    assert.ok(sliceCalls >= 3 && sliceCalls <= 5);
  });

  it('computes deterministic fast file hashes for large files and detects middle-byte changes', async () => {
    const size = 250 * 1024;
    const rawA = Buffer.alloc(size, 0x3a);
    rawA.write('head-marker', 0, 'ascii');
    rawA.write('mid-marker', Math.floor(size / 2), 'ascii');
    rawA.write('tail-marker', size - 32, 'ascii');

    const rawB = Buffer.from(rawA);
    const hashA1 = await computeFastFileHash(new Blob([rawA]));
    const hashA2 = await computeFastFileHash(new Blob([rawB]));
    assert.equal(hashA1, hashA2);

    // Identical head+tail but single byte altered in the middle -> must yield distinct fingerprint
    rawB[Math.floor(size / 2)] ^= 0xff;
    const hashChanged = await computeFastFileHash(new Blob([rawB]));
    assert.notEqual(hashA1, hashChanged);

    // Equivalent parts calculation used during HTTP 206 Range backfill must match Blob slice hash
    const chunk = 65536;
    const midStart = Math.floor(size / 2) - Math.floor(chunk / 2);
    const tailStart = size - chunk;
    const manualHash = computeFastFileHashFromParts(size, [
      new Uint8Array(rawA.subarray(0, chunk)),
      new Uint8Array(rawA.subarray(midStart, midStart + chunk)),
      new Uint8Array(rawA.subarray(tailStart, size)),
    ]);
    assert.equal(manualHash, hashA1);
  });

  it('computes dynamic baby age tags and sorts same-day timeline entries by time descending', () => {
    assert.equal(computeBabyAgeTag('2026-09-04', '2026-09-01'), '孕期纪念');
    assert.equal(computeBabyAgeTag('2026-09-04', '2026-09-04'), '出生当天');
    assert.equal(computeBabyAgeTag('2026-09-04', '2026-10-04'), '第 30 天');

    const sorted = [
      { id: 'tl-1', date: '2026-10-04', time: '08:15' },
      { id: 'tl-2', date: '2026-10-04', time: '19:40' },
      { id: 'tl-3', date: '2026-10-05', time: '07:00' },
    ].sort(compareTimelineEntriesDesc);
    assert.deepEqual(
      sorted.map((x) => x.id),
      ['tl-3', 'tl-2', 'tl-1']
    );
  });

  it('computes same-day and cross-midnight session start/end times accurately', () => {
    const sameDay = computeSessionSpan('2026-10-15', '14:10', '15:35');
    assert.deepEqual(sameDay, { minutes: 85, endDate: '2026-10-15' });

    const overnight = computeSessionSpan('2026-10-15', '23:20', '01:05');
    assert.deepEqual(overnight, { minutes: 105, endDate: '2026-10-16' });

    const shiftedSameDay = addMinutesToDateTime('2026-10-15', '14:10', 85);
    assert.deepEqual(shiftedSameDay, { date: '2026-10-15', time: '15:35' });

    const shiftedOvernight = addMinutesToDateTime('2026-10-15', '23:20', 105);
    assert.deepEqual(shiftedOvernight, { date: '2026-10-16', time: '01:05' });
  });
});

describe('LocalVaultDb Security, Streaming Media & Elder Interaction', () => {
  let tmpDir: string;
  let db: LocalVaultDb;

  before(() => {
    tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'shiguang-db-test-'));
    db = new LocalVaultDb(tmpDir);
  });

  after(() => {
    db.close();
    fs.rmSync(tmpDir, { recursive: true, force: true });
  });

  it('enforces admin & elder passcode separation and rate limits brute-force attempts', () => {
    const setupRes = db.setupPasscode('parent-secret-1234');
    assert.equal(setupRes.ok, true);

    const dupElder = db.setElderPasscode('parent-secret-1234');
    assert.equal(dupElder.ok, false);

    const elderSetup = db.setElderPasscode('yeye-nainai-8888');
    assert.equal(elderSetup.ok, true);
    assert.equal(elderSetup.enabled, true);

    assert.equal(db.verifyPasscodeWithRole('parent-secret-1234'), 'admin');
    assert.equal(db.verifyPasscodeWithRole('yeye-nainai-8888'), 'elder');
    assert.equal(db.verifyPasscodeWithRole('wrong-pass'), null);

    const ip = '192.168.31.88';
    for (let i = 0; i < 4; i++) {
      const f = db.recordLoginFailure(ip);
      assert.equal(f.locked, false);
    }
    const fifth = db.recordLoginFailure(ip);
    assert.equal(fifth.locked, true);
    assert.equal(db.checkLoginRateLimit(ip).allowed, false);

    db.clearLoginFailures(ip);
    assert.equal(db.checkLoginRateLimit(ip).allowed, true);
  });

  it('streams >16MB raw JPEG and MP4 video to disk while rejecting invalid payloads', async () => {
    const bigJpeg = makeFakeJpeg(16 * 1024 * 1024 + 512);
    const jpegRec = await db.saveMediaFromStream(Readable.from([bigJpeg]), {
      mimeHint: 'image/jpeg',
    });
    assert.equal(jpegRec.mediaKind, 'image');
    assert.equal(jpegRec.mime, 'image/jpeg');
    assert.equal(jpegRec.sizeBytes, bigJpeg.length);
    assert.ok(fs.existsSync(path.join(db.mediaDir, jpegRec.filename)));

    const mp4 = makeFakeMp4(256 * 1024);
    const vidRec = await db.saveMediaFromStream(Readable.from([mp4]), {
      mimeHint: 'video/mp4',
    });
    assert.equal(vidRec.mediaKind, 'video');
    assert.equal(vidRec.mime, 'video/mp4');
    assert.equal(vidRec.sizeBytes, mp4.length);

    await assert.rejects(
      db.saveMediaFromStream(Readable.from([Buffer.from('MZfake-exe-payload')]), {
        mimeHint: 'image/jpeg',
      }),
      /不支持的文件格式/
    );

    const thumbBuf = makeFakeJpeg(4096);
    const thumbSaved = db.saveMediaThumbFromBuffer(jpegRec.id, thumbBuf);
    assert.equal(thumbSaved.mime, 'image/jpeg');
    const thumbFound = db.getMediaThumb(jpegRec.id);
    assert.ok(thumbFound && thumbFound.sizeBytes === thumbBuf.length);
    assert.equal(db.deleteMedia(jpegRec.id), true);
    assert.equal(db.getMediaThumb(jpegRec.id), null);
  });

  it('updates elder hearts and family notes atomically with audit trail', () => {
    db.putCollection('timeline', [
      {
        id: 'tl-test-1',
        date: '2026-10-01',
        title: '第一次抬头',
        story: '今天抬头稳稳坚持了十秒钟。',
        tag: '成长里程碑',
        hearts: 1,
        heartedByElder: false,
        familyNotes: [],
      },
    ]);

    const heartRes = db.applyElderInteraction({ entryId: 'tl-test-1', action: 'heart' });
    assert.equal(heartRes.ok, true);
    if (heartRes.ok) {
      const updated = (heartRes.timeline.value as Array<Record<string, unknown>>)[0];
      assert.equal(updated.hearts, 2);
      assert.equal(updated.heartedByElder, true);
    }

    const noteRes = db.applyElderInteraction({
      entryId: 'tl-test-1',
      action: 'note',
      author: '奶奶',
      text: '宝贝真棒，越来越有力气啦！',
    });
    assert.equal(noteRes.ok, true);
    if (noteRes.ok) {
      const updated = (noteRes.timeline.value as Array<Record<string, unknown>>)[0];
      assert.equal((updated.familyNotes as unknown[]).length, 1);
      const audits = (noteRes.auditLogs?.value as Array<Record<string, unknown>>) || [];
      assert.ok(audits.length >= 2);
    }
  });
});

describe('HTTP API End-to-End Streaming, Range 206 & Elder RBAC', () => {
  let tmpDir: string;
  let db: LocalVaultDb;
  let server: http.Server;
  let baseUrl: string;

  before(async () => {
    tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'shiguang-api-test-'));
    db = new LocalVaultDb(tmpDir);
    const app = createApiApp(db);
    await new Promise<void>((resolve) => {
      server = app.listen(0, '127.0.0.1', () => resolve());
    });
    const addr = server.address();
    assert.ok(addr && typeof addr === 'object');
    baseUrl = `http://127.0.0.1:${addr.port}`;
  });

  after(async () => {
    await new Promise<void>((resolve, reject) => {
      server.close((err) => (err ? reject(err) : resolve()));
    });
    db.close();
    fs.rmSync(tmpDir, { recursive: true, force: true });
  });

  it('handles >16MB raw streaming photo upload, MP4 Range 206 seeking, elder 403 locks, and 429 rate limiting', async () => {
    // 1. Setup admin passcode & configure elder passcode
    const setupRes = await fetch(`${baseUrl}/api/auth/setup`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ passcode: 'admin-pass-2026' }),
    });
    assert.equal(setupRes.status, 201);
    const setupJson = (await setupRes.json()) as { token: string; role: string; mediaTicket: string };
    assert.equal(setupJson.role, 'admin');
    const adminToken = setupJson.token;

    const setElderRes = await fetch(`${baseUrl}/api/auth/elder-passcode`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${adminToken}`,
      },
      body: JSON.stringify({ passcode: 'elder-view-2026' }),
    });
    assert.equal(setElderRes.status, 200);

    // 2. Seed initial timeline collection as admin
    const seedRes = await fetch(`${baseUrl}/api/state/timeline`, {
      method: 'PUT',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${adminToken}`,
      },
      body: JSON.stringify({
        value: [
          {
            id: 'tl-video-1',
            date: '2026-10-02',
            title: '咯咯笑的视频',
            story: '逗他一下就笑出声了。',
            tag: '日常微笑',
            hearts: 0,
            heartedByElder: false,
            familyNotes: [],
          },
        ],
      }),
    });
    assert.equal(seedRes.status, 200);

    // 3. Stream upload a >16MB original JPEG directly to /api/media/upload
    const bigJpeg = makeFakeJpeg(16 * 1024 * 1024 + 1024);
    const photoUploadRes = await fetch(`${baseUrl}/api/media/upload`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${adminToken}`,
        'Content-Type': 'application/octet-stream',
        'X-Media-Mime': 'image/jpeg',
      },
      body: new Uint8Array(bigJpeg),
    });
    assert.equal(photoUploadRes.status, 201);
    const photoMeta = (await photoUploadRes.json()) as {
      id: string;
      url: string;
      mediaKind: string;
      sizeBytes: number;
    };
    assert.equal(photoMeta.mediaKind, 'image');
    assert.equal(photoMeta.sizeBytes, bigJpeg.length);

    // Verify full JPEG fetch via Bearer
    const photoGetRes = await fetch(`${baseUrl}${photoMeta.url}`, {
      headers: { Authorization: `Bearer ${adminToken}` },
    });
    assert.equal(photoGetRes.status, 200);
    const fetchedBuf = Buffer.from(await photoGetRes.arrayBuffer());
    assert.equal(fetchedBuf.length, bigJpeg.length);

    // 4. Stream upload an MP4 video and verify HTTP 206 Partial Content via signed ?mt= media ticket
    const mp4Buf = makeFakeMp4(64 * 1024);
    const videoUploadRes = await fetch(`${baseUrl}/api/media/upload`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${adminToken}`,
        'Content-Type': 'application/octet-stream',
        'X-Media-Mime': 'video/mp4',
      },
      body: new Uint8Array(mp4Buf),
    });
    assert.equal(videoUploadRes.status, 201);
    const videoMeta = (await videoUploadRes.json()) as { id: string; url: string; mediaKind: string };
    assert.equal(videoMeta.mediaKind, 'video');

    // Login as Elder and verify ?mt= mediaTicket Range playback + RBAC restrictions
    const elderLoginRes = await fetch(`${baseUrl}/api/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ passcode: 'elder-view-2026' }),
    });
    assert.equal(elderLoginRes.status, 200);
    const elderAuth = (await elderLoginRes.json()) as {
      token: string;
      role: string;
      mediaTicket: string;
    };
    assert.equal(elderAuth.role, 'elder');
    assert.ok(elderAuth.mediaTicket);

    const rangeRes = await fetch(
      `${baseUrl}${videoMeta.url}?mt=${encodeURIComponent(elderAuth.mediaTicket)}`,
      {
        headers: { Range: 'bytes=0-1023' },
      }
    );
    assert.equal(rangeRes.status, 206);
    assert.equal(rangeRes.headers.get('content-range'), `bytes 0-1023/${mp4Buf.length}`);
    const slice = Buffer.from(await rangeRes.arrayBuffer());
    assert.equal(slice.length, 1024);
    assert.deepEqual(slice, mp4Buf.subarray(0, 1024));

    const badRangeRes = await fetch(
      `${baseUrl}${videoMeta.url}?mt=${encodeURIComponent(elderAuth.mediaTicket)}`,
      {
        headers: { Range: `bytes=${mp4Buf.length + 100}-${mp4Buf.length + 200}` },
      }
    );
    assert.equal(badRangeRes.status, 416);

    // 4b. Verify GET /api/media/:id?download=1 sets Content-Disposition attachment header
    const dlRes = await fetch(
      `${baseUrl}${photoMeta.url}?mt=${encodeURIComponent(elderAuth.mediaTicket)}&download=1`
    );
    assert.equal(dlRes.status, 200);
    assert.match(dlRes.headers.get('content-disposition') || '', /^attachment; filename="/);

    // 4c. Admin uploads lightweight companion thumbnail & Elder reads it with immutable HTTP cache
    const thumbJpeg = makeFakeJpeg(2048);
    const putThumbRes = await fetch(`${baseUrl}${photoMeta.url}/thumb`, {
      method: 'PUT',
      headers: {
        Authorization: `Bearer ${adminToken}`,
        'Content-Type': 'image/jpeg',
      },
      body: new Uint8Array(thumbJpeg),
    });
    assert.equal(putThumbRes.status, 200);

    const getThumbRes = await fetch(
      `${baseUrl}${photoMeta.url}/thumb?mt=${encodeURIComponent(elderAuth.mediaTicket)}`
    );
    assert.equal(getThumbRes.status, 200);
    assert.match(getThumbRes.headers.get('cache-control') || '', /immutable/);
    const fetchedThumb = Buffer.from(await getThumbRes.arrayBuffer());
    assert.equal(fetchedThumb.length, thumbJpeg.length);

    const elderPutThumb = await fetch(`${baseUrl}${photoMeta.url}/thumb`, {
      method: 'PUT',
      headers: {
        Authorization: `Bearer ${elderAuth.token}`,
        'Content-Type': 'image/jpeg',
      },
      body: new Uint8Array(thumbJpeg),
    });
    assert.equal(elderPutThumb.status, 403);

    // Elder can read state (receiving fresh mediaTicket) & post warm family note, CANNOT mutate collections or upload/delete media
    const elderStateRes = await fetch(`${baseUrl}/api/state`, {
      headers: { Authorization: `Bearer ${elderAuth.token}` },
    });
    assert.equal(elderStateRes.status, 200);
    const elderStateJson = (await elderStateRes.json()) as { mediaTicket?: string; role?: string };
    assert.equal(elderStateJson.role, 'elder');
    assert.ok(elderStateJson.mediaTicket);

    // Admin can persist sync deletion tombstones
    const tombRes = await fetch(`${baseUrl}/api/state/tombstones`, {
      method: 'PUT',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${adminToken}`,
      },
      body: JSON.stringify({ value: [{ id: 'care-deleted-1', deletedAt: Date.now() }] }),
    });
    assert.equal(tombRes.status, 200);

    const elderInteractRes = await fetch(`${baseUrl}/api/elder/interact`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${elderAuth.token}`,
      },
      body: JSON.stringify({
        entryId: 'tl-video-1',
        action: 'note',
        author: '外公',
        text: '笑声太治愈了！',
      }),
    });
    assert.equal(elderInteractRes.status, 200);

    const forbiddenPut = await fetch(`${baseUrl}/api/state/careLogs`, {
      method: 'PUT',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${elderAuth.token}`,
      },
      body: JSON.stringify({ value: [] }),
    });
    assert.equal(forbiddenPut.status, 403);

    const forbiddenUpload = await fetch(`${baseUrl}/api/media/upload`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${elderAuth.token}`,
        'Content-Type': 'application/octet-stream',
      },
      body: new Uint8Array(makeFakeJpeg(1024)),
    });
    assert.equal(forbiddenUpload.status, 403);

    // 5. Verify no-store Cache-Control headers & two-browser sync via cookie behind reverse proxy
    const healthRes = await fetch(`${baseUrl}/api/health`);
    assert.match(healthRes.headers.get('cache-control') || '', /no-store/);

    // Browser 1 logs in using admin passcode and extracts HttpOnly cookie
    const b1Login = await fetch(`${baseUrl}/api/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ passcode: 'admin-pass-2026' }),
    });
    assert.equal(b1Login.status, 200);
    const b1SetCookie = b1Login.headers.get('set-cookie') || '';
    const b1Cookie = b1SetCookie.split(';')[0];
    assert.match(b1Cookie, /^shiguang_sid=/);

    const b1Status = await fetch(`${baseUrl}/api/auth/status`, {
      headers: { Cookie: b1Cookie },
    });
    assert.match(b1Status.headers.get('cache-control') || '', /no-store/);

    // Browser 1 after refresh: no Authorization Bearer, only Cookie + X-Requested-With + proxy Origin/X-Forwarded-Host
    const b1PutProfile = await fetch(`${baseUrl}/api/state/profile`, {
      method: 'PUT',
      headers: {
        'Content-Type': 'application/json',
        Cookie: b1Cookie,
        'X-Requested-With': 'XMLHttpRequest',
        Origin: 'https://family.example.com',
        'X-Forwarded-Host': 'family.example.com, edge.cloudflare.internal',
      },
      body: JSON.stringify({
        value: {
          nickname: '小团子',
          fullName: '林小团',
          birthDate: '2026-08-18',
          sex: 'boy',
          isPremature: false,
          gestationalWeeks: 40,
        },
      }),
    });
    assert.equal(b1PutProfile.status, 200);

    const b1PutCare = await fetch(`${baseUrl}/api/state/careLogs`, {
      method: 'PUT',
      headers: {
        'Content-Type': 'application/json',
        Cookie: b1Cookie,
        'X-Requested-With': 'XMLHttpRequest',
        Origin: 'https://family.example.com',
      },
      body: JSON.stringify({
        value: [
          {
            id: 'care-sync-check-1',
            time: '09:30',
            date: '2026-10-03',
            category: 'feeding',
            summary: '亲喂 18 分钟',
            detail: '跨浏览器同步验证',
          },
        ],
      }),
    });
    assert.equal(b1PutCare.status, 200);

    const b1PutTimer = await fetch(`${baseUrl}/api/state/activeTimer`, {
      method: 'PUT',
      headers: {
        'Content-Type': 'application/json',
        Cookie: b1Cookie,
        'X-Requested-With': 'XMLHttpRequest',
        Origin: 'https://family.example.com',
      },
      body: JSON.stringify({
        value: {
          mode: 'sleep',
          startedAt: 1791000000000,
          updatedAt: 1791000000000,
          date: '2026-10-03',
        },
      }),
    });
    assert.equal(b1PutTimer.status, 200);

    // Browser 2 unlocks separately with the SAME admin passcode & fetches state
    const b2Login = await fetch(`${baseUrl}/api/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ passcode: 'admin-pass-2026' }),
    });
    assert.equal(b2Login.status, 200);
    const b2Cookie = (b2Login.headers.get('set-cookie') || '').split(';')[0];
    assert.match(b2Cookie, /^shiguang_sid=/);

    const b2StateRes = await fetch(`${baseUrl}/api/state`, {
      headers: { Cookie: b2Cookie },
    });
    assert.equal(b2StateRes.status, 200);
    assert.match(b2StateRes.headers.get('cache-control') || '', /no-store/);
    const b2State = (await b2StateRes.json()) as {
      collections: Record<string, { value: unknown; version: number }>;
      stats: { collectionCount: number };
    };
    const syncedProfile = b2State.collections.profile?.value as { nickname?: string } | undefined;
    const syncedCare = b2State.collections.careLogs?.value as Array<{ id: string }> | undefined;
    const syncedTimer = b2State.collections.activeTimer?.value as { mode?: string; startedAt?: number } | null | undefined;
    assert.equal(syncedProfile?.nickname, '小团子');
    assert.equal(syncedCare?.[0]?.id, 'care-sync-check-1');
    assert.equal(syncedTimer?.mode, 'sleep');
    assert.equal(syncedTimer?.startedAt, 1791000000000);
    assert.ok(b2State.stats.collectionCount >= 4);

    // Browser 1 clears activeTimer to null (sleep ended) & Browser 2 sees null
    const b1ClearTimer = await fetch(`${baseUrl}/api/state/activeTimer`, {
      method: 'PUT',
      headers: {
        'Content-Type': 'application/json',
        Cookie: b1Cookie,
        'X-Requested-With': 'XMLHttpRequest',
        Origin: 'https://family.example.com',
      },
      body: JSON.stringify({ value: null }),
    });
    assert.equal(b1ClearTimer.status, 200);

    const b2StateAfterClearRes = await fetch(`${baseUrl}/api/state`, {
      headers: { Cookie: b2Cookie },
    });
    assert.equal(b2StateAfterClearRes.status, 200);
    const b2StateAfterClear = (await b2StateAfterClearRes.json()) as {
      collections: Record<string, { value: unknown; version: number }>;
    };
    assert.equal(b2StateAfterClear.collections.activeTimer?.value, null);

    // 5b. Version-vector endpoint & selective ?keys= pull + gzip compression check
    const versionsRes = await fetch(`${baseUrl}/api/state/versions`, {
      headers: { Cookie: b2Cookie },
    });
    assert.equal(versionsRes.status, 200);
    const versionsJson = (await versionsRes.json()) as {
      versions: Record<string, number>;
      mediaTicket?: string;
    };
    assert.ok(versionsJson.versions.careLogs >= 1);
    assert.equal(versionsJson.versions.activeTimer, 2);

    const selectiveRes = await fetch(`${baseUrl}/api/state?keys=careLogs,activeTimer`, {
      headers: { Cookie: b2Cookie, 'Accept-Encoding': 'gzip' },
    });
    assert.equal(selectiveRes.status, 200);
    const selectiveJson = (await selectiveRes.json()) as {
      collections: Record<string, { value: unknown; version: number }>;
    };
    assert.ok(selectiveJson.collections.careLogs);
    assert.ok(selectiveJson.collections.activeTimer);
    assert.equal(selectiveJson.collections.profile, undefined);
    assert.equal(selectiveJson.collections.timeline, undefined);

    // Verify gzip compression kicks in when JSON response >= 1024 bytes
    const largeItems = Array.from({ length: 16 }, (_, idx) => ({
      id: `care-gz-${idx}`,
      time: '10:00',
      date: '2026-10-03',
      category: 'feeding',
      summary: `亲喂 ${10 + idx} 分钟 · 左侧吸吮稳定`,
      detail: '用于验证 gzip 压缩阈值是否正常生效于局域网/公网传输通道',
    }));
    await fetch(`${baseUrl}/api/state/careLogs`, {
      method: 'PUT',
      headers: {
        'Content-Type': 'application/json',
        Cookie: b1Cookie,
        'X-Requested-With': 'XMLHttpRequest',
        Origin: 'https://family.example.com',
      },
      body: JSON.stringify({ value: largeItems, force: true }),
    });
    const gzCheckRes = await fetch(`${baseUrl}/api/state?keys=careLogs`, {
      headers: { Cookie: b2Cookie, 'Accept-Encoding': 'gzip' },
    });
    assert.equal(gzCheckRes.status, 200);
    assert.equal(gzCheckRes.headers.get('content-encoding'), 'gzip');
    const gzParsed = (await gzCheckRes.json()) as {
      collections: { careLogs: { value: Array<{ id: string }> } };
    };
    assert.equal(gzParsed.collections.careLogs.value.length, 16);

    // 5c. SSE /api/events real-time push stream delivers state change immediately
    const sseController = new AbortController();
    const sseRes = await fetch(`${baseUrl}/api/events`, {
      headers: { Cookie: b2Cookie, Accept: 'text/event-stream' },
      signal: sseController.signal,
    });
    assert.equal(sseRes.status, 200);
    assert.match(sseRes.headers.get('content-type') || '', /text\/event-stream/);
    const reader = sseRes.body!.getReader();
    const decoder = new TextDecoder();
    const firstChunk = await reader.read();
    const readyText = decoder.decode(firstChunk.value || new Uint8Array());
    assert.match(readyText, /event: ready/);

    await fetch(`${baseUrl}/api/state/activeTimer`, {
      method: 'PUT',
      headers: {
        'Content-Type': 'application/json',
        Cookie: b1Cookie,
        'X-Requested-With': 'XMLHttpRequest',
        Origin: 'https://family.example.com',
      },
      body: JSON.stringify({
        value: { mode: 'breast', startedAt: 1791000012345, updatedAt: 1791000012345 },
        force: true,
      }),
    });

    const pushedChunk = await reader.read();
    const pushedText = decoder.decode(pushedChunk.value || new Uint8Array());
    assert.match(pushedText, /event: state/);
    assert.match(pushedText, /"key":"activeTimer"/);
    sseController.abort();
    await reader.cancel().catch(() => {});

    // 5d. Granular /api/items/:collection/:id + indexed /api/timeline/page + SSE delta verification
    const sseDeltaController = new AbortController();
    const sseDeltaRes = await fetch(`${baseUrl}/api/events`, {
      headers: { Cookie: b2Cookie, Accept: 'text/event-stream' },
      signal: sseDeltaController.signal,
    });
    assert.equal(sseDeltaRes.status, 200);
    const deltaReader = sseDeltaRes.body!.getReader();
    const deltaDecoder = new TextDecoder();
    await deltaReader.read(); // consume ready frame

    const itemPutRes = await fetch(`${baseUrl}/api/items/timeline/tl-delta-1`, {
      method: 'PUT',
      headers: {
        'Content-Type': 'application/json',
        Cookie: b1Cookie,
        'X-Requested-With': 'XMLHttpRequest',
        Origin: 'https://family.example.com',
      },
      body: JSON.stringify({
        item: {
          id: 'tl-delta-1',
          date: '2026-10-08',
          time: '16:20',
          title: '单条增量写入验证',
          note: '只更新这一行 SQLite 记录',
          tags: ['原图'],
          hearts: 0,
        },
      }),
    });
    assert.equal(itemPutRes.status, 200);
    const itemPutJson = (await itemPutRes.json()) as { ok: boolean; version: number };
    assert.equal(itemPutJson.ok, true);
    assert.ok(itemPutJson.version >= 2);

    const deltaEventChunk = await deltaReader.read();
    const deltaEventText = deltaDecoder.decode(deltaEventChunk.value || new Uint8Array());
    assert.match(deltaEventText, /"op":"upsert"/);
    assert.match(deltaEventText, /"id":"tl-delta-1"/);

    // Indexed cursor page endpoint with month summaries & exists flag
    const pageRes = await fetch(
      `${baseUrl}/api/timeline/page?limit=1&offset=0&month=2026-10&includeMonths=1`,
      {
        headers: { Cookie: b2Cookie },
      }
    );
    assert.equal(pageRes.status, 200);
    const pageJson = (await pageRes.json()) as {
      items: Array<{ id: string }>;
      total: number;
      hasMore: boolean;
      nextOffset: number;
      exists: boolean;
      nextCursor: { date: string; time: string; seq: number; id: string } | null;
      months?: Array<{ key: string; count: number }>;
    };
    assert.equal(pageJson.items.length, 1);
    assert.equal(pageJson.items[0].id, 'tl-delta-1');
    assert.equal(pageJson.hasMore, true);
    assert.equal(pageJson.nextOffset, 1);
    assert.equal(pageJson.exists, true);
    assert.ok(pageJson.nextCursor && pageJson.nextCursor.id === 'tl-delta-1');
    assert.ok(Array.isArray(pageJson.months) && pageJson.months.some((m) => m.key === '2026-10'));

    // Concurrent insert of a newer row between page 1 and page 2 must NOT shift cursor page 2
    const insertBetweenRes = await fetch(`${baseUrl}/api/items/timeline/tl-delta-newest`, {
      method: 'PUT',
      headers: {
        'Content-Type': 'application/json',
        Cookie: b1Cookie,
        'X-Requested-With': 'XMLHttpRequest',
        Origin: 'https://family.example.com',
      },
      body: JSON.stringify({
        item: {
          id: 'tl-delta-newest',
          date: '2026-10-09',
          time: '09:00',
          title: '翻页期间新插入',
          note: '验证游标分页不重复不漏项',
          tags: ['原图'],
          hearts: 0,
        },
      }),
    });
    assert.equal(insertBetweenRes.status, 200);
    // Drain SSE event for tl-delta-newest before testing delete event below
    await deltaReader.read();

    const cur = pageJson.nextCursor!;
    const page2Res = await fetch(
      `${baseUrl}/api/timeline/page?limit=5&month=2026-10&beforeDate=${encodeURIComponent(cur.date)}&beforeTime=${encodeURIComponent(cur.time)}&beforeSeq=${cur.seq}&beforeId=${encodeURIComponent(cur.id)}`,
      { headers: { Cookie: b2Cookie } }
    );
    assert.equal(page2Res.status, 200);
    const page2Json = (await page2Res.json()) as { items: Array<{ id: string }> };
    assert.ok(page2Json.items.length >= 1);
    assert.ok(!page2Json.items.some((x) => x.id === 'tl-delta-1'));
    assert.ok(!page2Json.items.some((x) => x.id === 'tl-delta-newest'));

    // Cleanup inserted test item
    const cleanNewestRes = await fetch(`${baseUrl}/api/items/timeline/tl-delta-newest`, {
      method: 'DELETE',
      headers: {
        'Content-Type': 'application/json',
        Cookie: b1Cookie,
        'X-Requested-With': 'XMLHttpRequest',
        Origin: 'https://family.example.com',
      },
      body: JSON.stringify({}),
    });
    assert.equal(cleanNewestRes.status, 200);
    await deltaReader.read();

    // Elder cannot call granular write/delete endpoints
    const elderForbiddenItem = await fetch(`${baseUrl}/api/items/timeline/tl-delta-1`, {
      method: 'DELETE',
      headers: { Authorization: `Bearer ${elderAuth.token}` },
    });
    assert.equal(elderForbiddenItem.status, 403);

    // Admin deletes single timeline item & receives SSE delete delta
    const itemDelRes = await fetch(`${baseUrl}/api/items/timeline/tl-delta-1`, {
      method: 'DELETE',
      headers: {
        'Content-Type': 'application/json',
        Cookie: b1Cookie,
        'X-Requested-With': 'XMLHttpRequest',
        Origin: 'https://family.example.com',
      },
      body: JSON.stringify({}),
    });
    assert.equal(itemDelRes.status, 200);
    const delEventChunk = await deltaReader.read();
    const delEventText = deltaDecoder.decode(delEventChunk.value || new Uint8Array());
    assert.match(delEventText, /"op":"delete"/);
    assert.match(delEventText, /"itemId":"tl-delta-1"/);

    sseDeltaController.abort();
    await deltaReader.cancel().catch(() => {});

    // 6. Verify 5 bad logins trigger HTTP 429
    let got429 = false;
    for (let i = 0; i < 6; i++) {
      const badLogin = await fetch(`${baseUrl}/api/auth/login`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ passcode: `wrong-${i}` }),
      });
      if (badLogin.status === 429) {
        got429 = true;
        break;
      }
    }
    assert.equal(got429, true);
  });
});

describe('Legacy v2 SQLite Upgrade Non-Destructive Migration', () => {
  it('migrates pre-existing kv_state timeline & careLogs losslessly and remains idempotent across restarts', () => {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'shiguang-legacy-upgrade-'));
    const legacyTimeline = [
      {
        id: 'legacy-tl-2',
        date: '2026-09-20',
        time: '19:45',
        monthLabel: '2026年9月',
        ageTag: '第 16 天',
        title: '晚安微笑',
        note: '睡前冲着妈妈笑了一下，必须保留所有扩展字段',
        imageUrl: '/api/media/img_legacy_2',
        thumbUrl: '/api/media/img_legacy_2/thumb',
        mediaType: 'image',
        exifStripped: false,
        originalSizeKB: 14200,
        fileHash: 'fh_14200_abc',
        pHash: '1010101011001100',
        tags: ['原图'],
        hearts: 5,
        heartedByElder: true,
        familyNotes: [{ id: 'fn-legacy-1', author: '外婆', text: '真可爱', time: '20:01' }],
        deviceId: 'xiaomi-10-pro',
      },
      {
        id: 'legacy-tl-1',
        date: '2026-09-04',
        time: '08:12',
        monthLabel: '2026年9月',
        ageTag: '出生当天',
        title: '第一天见面',
        note: '医院产房纪念',
        imageUrl: '/api/media/vid_legacy_1',
        thumbUrl: '/api/media/vid_legacy_1/thumb',
        mediaType: 'video',
        tags: ['视频'],
        hearts: 3,
      },
    ];
    const legacyCareLogs = [
      {
        id: 'legacy-care-1',
        date: '2026-09-20',
        time: '21:10',
        category: 'sleep',
        summary: '夜间睡眠 4小时15分',
        detail: '21:10 ~ 01:25 · 安稳入睡',
        endDate: '2026-09-21',
        endTime: '01:25',
      },
    ];

    try {
      // Simulate pre-v3 schema with data solely in kv_state
      const legacyDb = new DatabaseSync(path.join(tmpDir, 'shiguang.sqlite'));
      legacyDb.exec(`
        CREATE TABLE kv_state (
          key TEXT PRIMARY KEY,
          value_json TEXT NOT NULL,
          version INTEGER NOT NULL DEFAULT 1,
          updated_at TEXT NOT NULL
        );
        CREATE TABLE media_files (
          id TEXT PRIMARY KEY,
          filename TEXT NOT NULL,
          mime TEXT NOT NULL,
          size_bytes INTEGER NOT NULL,
          created_at TEXT NOT NULL
        );
        CREATE TABLE sessions (
          token_hash TEXT PRIMARY KEY,
          role TEXT NOT NULL,
          created_at TEXT NOT NULL,
          expires_at INTEGER NOT NULL
        );
      `);
      legacyDb
        .prepare('INSERT INTO kv_state (key, value_json, version, updated_at) VALUES (?, ?, ?, ?)')
        .run('timeline', JSON.stringify(legacyTimeline), 12, '2026-09-21T01:00:00.000Z');
      legacyDb
        .prepare('INSERT INTO kv_state (key, value_json, version, updated_at) VALUES (?, ?, ?, ?)')
        .run('careLogs', JSON.stringify(legacyCareLogs), 7, '2026-09-21T02:00:00.000Z');
      legacyDb.close();

      // Upgrade boot 1: LocalVaultDb migrates without touching/losing any field or version
      const upgradedDb = new LocalVaultDb(tmpDir);
      const versions = upgradedDb.getCollectionVersions();
      assert.equal(versions.timeline, 12);
      assert.equal(versions.careLogs, 7);

      const tl = upgradedDb.getCollection('timeline');
      assert.ok(tl && Array.isArray(tl.value));
      assert.deepEqual(tl.value, legacyTimeline);

      const cl = upgradedDb.getCollection('careLogs');
      assert.ok(cl && Array.isArray(cl.value));
      assert.deepEqual(cl.value, legacyCareLogs);

      // Single-row prepend & update after upgrade preserves legacy entries and versions
      const upsertRes = upgradedDb.upsertCollectionItem(
        'timeline',
        {
          id: 'new-after-upgrade-1',
          date: '2026-09-22',
          time: '10:00',
          title: '升级后的新照片',
          tags: ['原图'],
        },
        12
      );
      assert.equal(upsertRes.conflict, false);
      if (!upsertRes.conflict) {
        assert.equal(upsertRes.version, 13);
      }
      upgradedDb.close();

      // Upgrade boot 2: reopening DB is strictly idempotent & keeps both legacy and new rows + backup
      const reopenedDb = new LocalVaultDb(tmpDir);
      const afterReopen = reopenedDb.getCollection('timeline');
      assert.ok(afterReopen && Array.isArray(afterReopen.value));
      assert.equal((afterReopen.value as Array<{ id: string }>).length, 3);
      assert.equal((afterReopen.value as Array<{ id: string }>)[0].id, 'new-after-upgrade-1');
      assert.deepEqual((afterReopen.value as unknown[])[1], legacyTimeline[0]);
      assert.deepEqual((afterReopen.value as unknown[])[2], legacyTimeline[1]);
      reopenedDb.close();
    } finally {
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
  });
});


