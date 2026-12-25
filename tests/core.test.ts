import assert from 'node:assert/strict';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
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
} from '../src/utils/mediaMetadata.ts';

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

