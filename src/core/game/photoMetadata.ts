export interface ExtractedPhotoMetadata {
  capturedAt: number;
  captureSource: 'exif' | 'file_mtime' | 'clock';
}

function readUint16(view: DataView, offset: number, littleEndian: boolean): number {
  return view.getUint16(offset, littleEndian);
}

function readUint32(view: DataView, offset: number, littleEndian: boolean): number {
  return view.getUint32(offset, littleEndian);
}

function readAscii(view: DataView, offset: number, length: number): string {
  let out = '';
  for (let i = 0; i < length && offset + i < view.byteLength; i += 1) {
    const code = view.getUint8(offset + i);
    if (code === 0) break;
    out += String.fromCharCode(code);
  }
  return out;
}

export function parseExifDateString(raw: string): number | null {
  const match = /^(\d{4}):(\d{2}):(\d{2})\s+(\d{2}):(\d{2}):(\d{2})/.exec(raw.trim());
  if (!match) return null;
  const [, y, m, d, hh, mm, ss] = match;
  const dt = new Date(
    Number(y),
    Number(m) - 1,
    Number(d),
    Number(hh),
    Number(mm),
    Number(ss)
  );
  const ts = dt.getTime();
  return Number.isFinite(ts) ? ts : null;
}

/**
 * Pure TypeScript parser for JPEG APP1 EXIF DateTimeOriginal (0x9003) / DateTime (0x0132).
 */
export function extractExifTimestampFromBuffer(buffer: ArrayBuffer): number | null {
  if (buffer.byteLength < 14) return null;
  const view = new DataView(buffer);
  if (view.getUint16(0, false) !== 0xffd8) return null; // Not a JPEG

  let offset = 2;
  while (offset + 4 < view.byteLength) {
    const marker = view.getUint16(offset, false);
    if ((marker & 0xff00) !== 0xff00) break;
    if (marker === 0xffda || marker === 0xffd9) break;

    const segLength = view.getUint16(offset + 2, false);
    if (marker === 0xffe1 && offset + 10 < view.byteLength) {
      const header = readAscii(view, offset + 4, 6);
      if (header === 'Exif') {
        const tiffStart = offset + 10;
        if (tiffStart + 8 >= view.byteLength) return null;
        const endianMark = readAscii(view, tiffStart, 2);
        const littleEndian = endianMark === 'II';
        if (!littleEndian && endianMark !== 'MM') return null;

        const firstIfdOffset = readUint32(view, tiffStart + 4, littleEndian);
        const ifd0 = tiffStart + firstIfdOffset;
        if (ifd0 + 2 >= view.byteLength) return null;

        const numEntries = readUint16(view, ifd0, littleEndian);
        let exifIfdOffset: number | null = null;
        let fallbackDateTime: number | null = null;

        for (let i = 0; i < numEntries; i += 1) {
          const entry = ifd0 + 2 + i * 12;
          if (entry + 12 > view.byteLength) break;
          const tag = readUint16(view, entry, littleEndian);
          const count = readUint32(view, entry + 4, littleEndian);
          const valOffset = readUint32(view, entry + 8, littleEndian);

          if (tag === 0x8769) {
            exifIfdOffset = tiffStart + valOffset;
          } else if (tag === 0x0132 && count >= 19) {
            const str = readAscii(view, tiffStart + valOffset, count);
            fallbackDateTime = parseExifDateString(str);
          }
        }

        if (exifIfdOffset && exifIfdOffset + 2 < view.byteLength) {
          const exifCount = readUint16(view, exifIfdOffset, littleEndian);
          for (let i = 0; i < exifCount; i += 1) {
            const entry = exifIfdOffset + 2 + i * 12;
            if (entry + 12 > view.byteLength) break;
            const tag = readUint16(view, entry, littleEndian);
            const count = readUint32(view, entry + 4, littleEndian);
            const valOffset = readUint32(view, entry + 8, littleEndian);

            if ((tag === 0x9003 || tag === 0x9004) && count >= 19) {
              const str = readAscii(view, tiffStart + valOffset, count);
              const parsed = parseExifDateString(str);
              if (parsed) return parsed;
            }
          }
        }
        return fallbackDateTime;
      }
    }

    offset += 2 + segLength;
  }

  return null;
}

export async function extractPhotoCaptureMetadata(file: File): Promise<ExtractedPhotoMetadata> {
  try {
    const slice = await file.slice(0, 128 * 1024).arrayBuffer();
    const exifTs = extractExifTimestampFromBuffer(slice);
    if (exifTs) {
      return { capturedAt: exifTs, captureSource: 'exif' };
    }
  } catch {
    // Fallback below
  }

  if (file.lastModified && Number.isFinite(file.lastModified) && file.lastModified > 0) {
    return { capturedAt: file.lastModified, captureSource: 'file_mtime' };
  }

  return { capturedAt: Date.now(), captureSource: 'clock' };
}

export async function compressImageFileToDataUrl(
  file: File,
  maxDimension = 760,
  quality = 0.72
): Promise<string> {
  const objectUrl = URL.createObjectURL(file);
  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const el = new Image();
      el.onload = () => resolve(el);
      el.onerror = () => reject(new Error('Bild konnte nicht dekodiert werden.'));
      el.src = objectUrl;
    });

    const scale = Math.min(1, maxDimension / Math.max(img.width, img.height));
    const targetW = Math.max(1, Math.round(img.width * scale));
    const targetH = Math.max(1, Math.round(img.height * scale));

    const canvas = document.createElement('canvas');
    canvas.width = targetW;
    canvas.height = targetH;
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('Canvas 2D-Kontext nicht verfügbar.');
    ctx.drawImage(img, 0, 0, targetW, targetH);

    const webp = canvas.toDataURL('image/webp', quality);
    if (webp.startsWith('data:image/webp') && webp.length <= 240000) {
      return webp;
    }
    return canvas.toDataURL('image/jpeg', quality);
  } finally {
    URL.revokeObjectURL(objectUrl);
  }
}

export function formatCaptureTransparency(
  capturedAt: number,
  referenceTime = Date.now()
): { clockText: string; ageText: string; fullBadgeText: string } {
  const date = new Date(capturedAt);
  const clockText = date.toLocaleTimeString('de-DE', {
    hour: '2-digit',
    minute: '2-digit',
  });
  const dateText = date.toLocaleDateString('de-DE', {
    day: '2-digit',
    month: '2-digit',
  });

  const diffMin = Math.max(0, Math.round((referenceTime - capturedAt) / 60000));
  let ageText = 'gerade eben';
  if (diffMin >= 1 && diffMin < 60) {
    ageText = `vor ${diffMin} Min.`;
  } else if (diffMin >= 60) {
    const hrs = Math.floor(diffMin / 60);
    const rem = diffMin % 60;
    ageText = rem > 0 ? `vor ${hrs} Std. ${rem} Min.` : `vor ${hrs} Std.`;
  }

  return {
    clockText: `${dateText}, ${clockText} Uhr`,
    ageText,
    fullBadgeText: `Aufgenommen am ${dateText} um ${clockText} Uhr (${ageText})`,
  };
}
