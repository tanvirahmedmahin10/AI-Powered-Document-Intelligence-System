import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';

export type SupportedFileType = 'pdf' | 'jpg' | 'png' | 'tiff' | 'xlsx' | 'xls' | 'csv';

const EXT_MAP: Record<string, SupportedFileType> = {
  '.pdf': 'pdf',
  '.jpg': 'jpg',
  '.jpeg': 'jpg',
  '.png': 'png',
  '.tif': 'tiff',
  '.tiff': 'tiff',
  '.xlsx': 'xlsx',
  '.xls': 'xls',
  '.csv': 'csv',
};

const ALLOWED_MIMES = new Set([
  'application/pdf',
  'image/jpeg',
  'image/jpg',
  'image/png',
  'image/tiff',
  'image/x-tiff',
  'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  'application/vnd.ms-excel',
  'text/csv',
  'application/csv',
  'text/plain',
  'application/octet-stream',
]);

export function sanitizeFilename(rawName: string): string {
  const base = path.basename(rawName.replace(/\\/g, '/'));
  const cleaned = base.replace(/[\x00-\x1f\x7f<>:"/\\|?*]/g, '_').trim();
  if (!cleaned || cleaned === '.' || cleaned === '..') return 'unnamed_file';
  return cleaned.slice(0, 200);
}

export function getFileTypeFromExtension(filename: string): SupportedFileType | null {
  return EXT_MAP[path.extname(filename).toLowerCase()] ?? null;
}

export function isAllowedMimeType(mime: string): boolean {
  return ALLOWED_MIMES.has(mime.toLowerCase());
}

function startsWithBytes(buf: Buffer, sig: number[]): boolean {
  if (buf.length < sig.length) return false;
  return sig.every((b, idx) => buf[idx] === b);
}

export function detectFileTypeFromMagicBytes(buf: Buffer): SupportedFileType | null {
  if (buf.length === 0) return null;
  if (startsWithBytes(buf, [0x25, 0x50, 0x44, 0x46, 0x2d])) return 'pdf';
  if (startsWithBytes(buf, [0xff, 0xd8, 0xff])) return 'jpg';
  if (startsWithBytes(buf, [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])) return 'png';
  if (
    startsWithBytes(buf, [0x49, 0x49, 0x2a, 0x00]) ||
    startsWithBytes(buf, [0x4d, 0x4d, 0x00, 0x2a]) ||
    startsWithBytes(buf, [0x49, 0x49, 0x2b, 0x00]) ||
    startsWithBytes(buf, [0x4d, 0x4d, 0x00, 0x2b])
  ) {
    return 'tiff';
  }
  if (startsWithBytes(buf, [0x50, 0x4b, 0x03, 0x04])) return 'xlsx';
  if (startsWithBytes(buf, [0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1])) return 'xls';
  return null;
}

export async function verifyMagicBytes(
  filePath: string,
  expected: SupportedFileType
): Promise<{ valid: boolean; reason?: string }> {
  const handle = await fs.open(filePath, 'r');
  try {
    const buf = Buffer.alloc(512);
    const { bytesRead } = await handle.read(buf, 0, 512, 0);
    if (bytesRead === 0) return { valid: false, reason: 'File is empty' };
    const header = buf.subarray(0, bytesRead);
    const detected = detectFileTypeFromMagicBytes(header);

    if (expected === 'csv') {
      if (detected !== null) {
        return { valid: false, reason: `File signature matches ${detected.toUpperCase()}, not CSV` };
      }
      if (
        header.includes(0x00) ||
        startsWithBytes(header, [0x4d, 0x5a]) ||
        startsWithBytes(header, [0x7f, 0x45, 0x4c, 0x46])
      ) {
        return { valid: false, reason: 'Binary file cannot be uploaded as CSV' };
      }
      return { valid: true };
    }

    if (detected !== expected) {
      return {
        valid: false,
        reason: `File signature mismatch: expected ${expected.toUpperCase()}, got ${detected?.toUpperCase() ?? 'unknown'}`,
      };
    }
    return { valid: true };
  } finally {
    await handle.close();
  }
}

export async function computeFileSha256(filePath: string): Promise<string> {
  const data = await fs.readFile(filePath);
  return crypto.createHash('sha256').update(data).digest('hex');
}

export async function safeUnlink(filePath: string | undefined): Promise<void> {
  if (!filePath) return;
  try {
    await fs.unlink(filePath);
  } catch {
    // ignore
  }
}
