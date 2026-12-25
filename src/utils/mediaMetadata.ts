import { formatLocalYmd, getTodayLocalStr, nowHHMM } from './dateLocal';

export type TimestampSource = 'exif' | 'video-meta' | 'file-mtime' | 'manual' | 'today';

export interface ExtractedMediaTimestamp {
  date: string; // YYYY-MM-DD (local)
  time: string; // HH:MM (local)
  source: TimestampSource;
}

export function getTimestampSourceLabel(source: TimestampSource): string {
  switch (source) {
    case 'exif':
      return '来自照片拍摄时间';
    case 'video-meta':
      return '来自视频拍摄时间';
    case 'file-mtime':
      return '来自文件时间（可手动修改）';
    case 'manual':
      return '已手动调整';
    default:
      return '默认今天（可手动修改）';
  }
}

function formatDateAndTime(d: Date): { date: string; time: string } | null {
  if (Number.isNaN(d.getTime())) return null;
  const year = d.getFullYear();
  if (year < 2000 || year > new Date().getFullYear() + 2) return null;
  return {
    date: formatLocalYmd(d),
    time: `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`,
  };
}

function parseExifAsciiDateTime(raw: string): { date: string; time: string } | null {
  // Standard EXIF format: "YYYY:MM:DD HH:MM:SS" (sometimes '-' or '/')
  const m = raw.trim().match(/^(\d{4})[:/-](\d{2})[:/-](\d{2})\s+(\d{2}):(\d{2})/);
  if (!m) return null;
  const y = Number(m[1]);
  const mo = Number(m[2]);
  const da = Number(m[3]);
  const h = Number(m[4]);
  const mi = Number(m[5]);
  if (y < 2000 || mo < 1 || mo > 12 || da < 1 || da > 31 || h > 23 || mi > 59) return null;
  return {
    date: `${m[1]}-${m[2]}-${m[3]}`,
    time: `${m[4]}:${m[5]}`,
  };
}

function readAscii(view: DataView, offset: number, length: number): string {
  let out = '';
  const end = Math.min(view.byteLength, offset + length);
  for (let i = offset; i < end; i++) {
    const code = view.getUint8(i);
    if (code === 0) break;
    out += String.fromCharCode(code);
  }
  return out;
}

function readUint16(view: DataView, offset: number, littleEndian: boolean): number {
  return view.getUint16(offset, littleEndian);
}

function readUint32(view: DataView, offset: number, littleEndian: boolean): number {
  return view.getUint32(offset, littleEndian);
}

function readIfdStringTag(
  view: DataView,
  tiffStart: number,
  ifdOffset: number,
  littleEndian: boolean,
  targetTag: number
): string | null {
  const absIfd = tiffStart + ifdOffset;
  if (absIfd + 2 > view.byteLength) return null;
  const count = readUint16(view, absIfd, littleEndian);
  for (let i = 0; i < count; i++) {
    const entry = absIfd + 2 + i * 12;
    if (entry + 12 > view.byteLength) break;
    const tag = readUint16(view, entry, littleEndian);
    if (tag !== targetTag) continue;
    const type = readUint16(view, entry + 2, littleEndian);
    const numValues = readUint32(view, entry + 4, littleEndian);
    if (type !== 2 || numValues < 10 || numValues > 64) continue; // 2 = ASCII
    if (numValues <= 4) {
      return readAscii(view, entry + 8, numValues);
    }
    const relValOffset = readUint32(view, entry + 8, littleEndian);
    const absValOffset = tiffStart + relValOffset;
    if (absValOffset + numValues <= view.byteLength) {
      return readAscii(view, absValOffset, numValues);
    }
  }
  return null;
}

function readIfdLongTag(
  view: DataView,
  tiffStart: number,
  ifdOffset: number,
  littleEndian: boolean,
  targetTag: number
): number | null {
  const absIfd = tiffStart + ifdOffset;
  if (absIfd + 2 > view.byteLength) return null;
  const count = readUint16(view, absIfd, littleEndian);
  for (let i = 0; i < count; i++) {
    const entry = absIfd + 2 + i * 12;
    if (entry + 12 > view.byteLength) break;
    const tag = readUint16(view, entry, littleEndian);
    if (tag === targetTag) {
      return readUint32(view, entry + 8, littleEndian);
    }
  }
  return null;
}

/**
 * Pure binary parser for JPEG EXIF DateTimeOriginal / DateTimeDigitized / DateTime.
 * Works on a small header slice (<= 128 KB) without loading full multi-megabyte photos.
 */
export function parseJpegExifTimestamp(buffer: ArrayBuffer): { date: string; time: string } | null {
  const view = new DataView(buffer);
  if (view.byteLength < 12) return null;
  if (view.getUint16(0, false) !== 0xffd8) return null; // Not JPEG SOI

  let offset = 2;
  while (offset + 4 <= view.byteLength) {
    const marker = view.getUint16(offset, false);
    if (marker === 0xffda || marker === 0xffd9) break; // SOS or EOI
    if ((marker & 0xff00) !== 0xff00) break;

    // Standalone markers (RST / TEM)
    if ((marker >= 0xffd0 && marker <= 0xffd9) || marker === 0xff01) {
      offset += 2;
      continue;
    }

    const segLength = view.getUint16(offset + 2, false);
    if (segLength < 2) break;

    if (marker === 0xffe1 && offset + 10 <= view.byteLength) {
      const exifId = readAscii(view, offset + 4, 6);
      if (exifId === 'Exif') {
        const tiffStart = offset + 10;
        if (tiffStart + 8 > view.byteLength) return null;
        const endianMark = view.getUint16(tiffStart, false);
        const littleEndian = endianMark === 0x4949; // 'II' vs 'MM'
        if (!littleEndian && endianMark !== 0x4d4d) return null;
        if (readUint16(view, tiffStart + 2, littleEndian) !== 42) return null;

        const ifd0Offset = readUint32(view, tiffStart + 4, littleEndian);
        const exifIfdOffset = readIfdLongTag(view, tiffStart, ifd0Offset, littleEndian, 0x8769);

        const candidates: Array<string | null> = [];
        if (exifIfdOffset !== null) {
          candidates.push(readIfdStringTag(view, tiffStart, exifIfdOffset, littleEndian, 0x9003)); // DateTimeOriginal
          candidates.push(readIfdStringTag(view, tiffStart, exifIfdOffset, littleEndian, 0x9004)); // DateTimeDigitized
        }
        candidates.push(readIfdStringTag(view, tiffStart, ifd0Offset, littleEndian, 0x0132)); // IFD0 DateTime

        for (const raw of candidates) {
          if (!raw) continue;
          const parsed = parseExifAsciiDateTime(raw);
          if (parsed) return parsed;
        }
        return null;
      }
    }

    offset += 2 + segLength;
  }

  return null;
}

const MP4_EPOCH_OFFSET_SEC = 2082844800; // Seconds between 1904-01-01 and 1970-01-01

function parseMvhdCreationTime(buf: ArrayBuffer, offset: number, size: number): { date: string; time: string } | null {
  if (offset + 24 > buf.byteLength || size < 24) return null;
  const view = new DataView(buf);
  const version = view.getUint8(offset + 8);
  let mp4Seconds = 0;
  if (version === 0) {
    mp4Seconds = view.getUint32(offset + 12, false);
  } else if (version === 1) {
    if (offset + 28 > buf.byteLength) return null;
    const hi = view.getUint32(offset + 12, false);
    const lo = view.getUint32(offset + 16, false);
    mp4Seconds = hi * 4294967296 + lo;
  } else {
    return null;
  }
  if (!mp4Seconds || mp4Seconds <= MP4_EPOCH_OFFSET_SEC) return null;
  const unixMs = (mp4Seconds - MP4_EPOCH_OFFSET_SEC) * 1000;
  return formatDateAndTime(new Date(unixMs));
}

function findMvhdInMoovBuffer(buf: ArrayBuffer): { date: string; time: string } | null {
  const view = new DataView(buf);
  let pos = 8; // skip moov header (assuming standard 8-byte header; handle 16-byte if largesize)
  if (buf.byteLength >= 16 && view.getUint32(0, false) === 1) {
    pos = 16;
  }
  while (pos + 8 <= buf.byteLength) {
    let boxSize = view.getUint32(pos, false);
    const boxType = readAscii(view, pos + 4, 4);
    if (boxSize === 1 && pos + 16 <= buf.byteLength) {
      const hi = view.getUint32(pos + 8, false);
      const lo = view.getUint32(pos + 12, false);
      boxSize = hi * 4294967296 + lo;
    } else if (boxSize === 0) {
      boxSize = buf.byteLength - pos;
    }
    if (boxSize < 8) break;
    if (boxType === 'mvhd') {
      return parseMvhdCreationTime(buf, pos, boxSize);
    }
    pos += boxSize;
  }
  return null;
}

export interface BinarySliceReader {
  size: number;
  readSlice: (start: number, end: number) => Promise<ArrayBuffer>;
}

/**
 * Walks top-level MP4/MOV boxes via tiny range hops without loading mdat into RAM.
 */
export async function parseMp4CreationTimestampFromReader(
  reader: BinarySliceReader
): Promise<{ date: string; time: string } | null> {
  if (reader.size < 24) return null;
  let offset = 0;
  let hops = 0;
  while (offset + 8 <= reader.size && hops < 64) {
    hops += 1;
    const headerBuf = await reader.readSlice(offset, Math.min(reader.size, offset + 16));
    if (headerBuf.byteLength < 8) break;
    const view = new DataView(headerBuf);
    let boxSize = view.getUint32(0, false);
    const boxType = readAscii(view, 4, 4);

    if (boxSize === 1 && headerBuf.byteLength >= 16) {
      const hi = view.getUint32(8, false);
      const lo = view.getUint32(12, false);
      boxSize = hi * 4294967296 + lo;
    } else if (boxSize === 0) {
      boxSize = reader.size - offset;
    }
    if (boxSize < 8 || offset + boxSize > reader.size + 1) break;

    if (boxType === 'moov') {
      const readLen = Math.min(boxSize, 1024 * 1024); // mvhd sits near start of moov
      const moovBuf = await reader.readSlice(offset, Math.min(reader.size, offset + readLen));
      return findMvhdInMoovBuffer(moovBuf);
    }
    offset += boxSize;
  }
  return null;
}

/**
 * Walks top-level MP4/MOV boxes via tiny File.slice hops without loading mdat into RAM.
 */
export async function parseMp4CreationTimestamp(
  blob: Blob
): Promise<{ date: string; time: string } | null> {
  return parseMp4CreationTimestampFromReader({
    size: blob.size,
    readSlice: (start, end) => blob.slice(start, end).arrayBuffer(),
  });
}

export async function extractMediaCaptureDateTime(file: File): Promise<ExtractedMediaTimestamp> {
  const isVideo =
    file.type.startsWith('video/') || /\.(mp4|mov|m4v|webm)$/i.test(file.name);
  const isJpeg =
    file.type === 'image/jpeg' || /\.(jpe?g)$/i.test(file.name);

  if (isJpeg) {
    try {
      const head = await file.slice(0, 131072).arrayBuffer();
      const exifTs = parseJpegExifTimestamp(head);
      if (exifTs) {
        return { ...exifTs, source: 'exif' };
      }
    } catch {
      // Ignore malformed EXIF and fall through
    }
  } else if (isVideo && /\.(mp4|mov|m4v)$/i.test(file.name || '') || file.type === 'video/mp4' || file.type === 'video/quicktime') {
    try {
      const vidTs = await parseMp4CreationTimestamp(file);
      if (vidTs) {
        return { ...vidTs, source: 'video-meta' };
      }
    } catch {
      // Ignore malformed container atoms and fall through
    }
  }

  if (typeof file.lastModified === 'number' && file.lastModified > 0) {
    const mtime = formatDateAndTime(new Date(file.lastModified));
    if (mtime) {
      return { ...mtime, source: 'file-mtime' };
    }
  }

  return {
    date: getTodayLocalStr(),
    time: nowHHMM(),
    source: 'today',
  };
}
