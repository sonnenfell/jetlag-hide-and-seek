import { describe, expect, it } from 'vitest';
import {
  extractExifTimestampFromBuffer,
  formatCaptureTransparency,
  parseExifDateString,
} from '../game/photoMetadata';

function buildMinimalExifJpeg(dateAscii: string): ArrayBuffer {
  // Construct minimal JPEG SOI + APP1 Exif TIFF (little-endian) with DateTime (0x0132)
  const strBytes = new TextEncoder().encode(`${dateAscii}\0`); // 20 bytes
  const tiffSize = 8 + 2 + 12 + 4 + strBytes.length;
  const app1Len = 2 + 6 + tiffSize;
  const buf = new ArrayBuffer(2 + 2 + app1Len);
  const view = new DataView(buf);

  view.setUint16(0, 0xffd8, false); // SOI
  view.setUint16(2, 0xffe1, false); // APP1
  view.setUint16(4, app1Len, false);

  const exifHeader = 'Exif\0\0';
  for (let i = 0; i < 6; i += 1) view.setUint8(6 + i, exifHeader.charCodeAt(i));

  const tiff = 12;
  view.setUint8(tiff, 'I'.charCodeAt(0));
  view.setUint8(tiff + 1, 'I'.charCodeAt(0));
  view.setUint16(tiff + 2, 42, true);
  view.setUint32(tiff + 4, 8, true); // IFD0 offset

  const ifd0 = tiff + 8;
  view.setUint16(ifd0, 1, true); // 1 entry
  view.setUint16(ifd0 + 2, 0x0132, true); // DateTime tag
  view.setUint16(ifd0 + 4, 2, true); // ASCII
  view.setUint32(ifd0 + 6, 20, true); // count
  const valueOffset = 8 + 2 + 12 + 4;
  view.setUint32(ifd0 + 10, valueOffset, true);
  view.setUint32(ifd0 + 14, 0, true); // next IFD

  for (let i = 0; i < strBytes.length; i += 1) {
    view.setUint8(tiff + valueOffset + i, strBytes[i]);
  }
  return buf;
}

describe('photoMetadata', () => {
  it('parses EXIF DateTime strings accurately', () => {
    const ts = parseExifDateString('2026:12:18 14:25:10');
    expect(ts).not.toBeNull();
    const dt = new Date(ts!);
    expect(dt.getFullYear()).toBe(2026);
    expect(dt.getMonth()).toBe(11);
    expect(dt.getDate()).toBe(18);
    expect(dt.getHours()).toBe(14);
  });

  it('extracts capture timestamp from minimal JPEG APP1 EXIF buffer', () => {
    const buf = buildMinimalExifJpeg('2026:12:18 13:15:00');
    const ts = extractExifTimestampFromBuffer(buf);
    expect(ts).not.toBeNull();
    expect(new Date(ts!).getHours()).toBe(13);
    expect(new Date(ts!).getMinutes()).toBe(15);
  });

  it('formats capture transparency with relative age in German', () => {
    const now = Date.now();
    const fortyMinsAgo = now - 40 * 60_000;
    const formatted = formatCaptureTransparency(fortyMinsAgo, now);
    expect(formatted.ageText).toBe('vor 40 Min.');
    expect(formatted.fullBadgeText).toContain('vor 40 Min.');
  });
});
