import { z } from 'zod';
import { DriveUploadKind } from '../types';

export const DRIVE_MAX_VENUE_PHOTO_BYTES = 2.5 * 1024 * 1024; // 2.5 MB
export const DRIVE_MAX_INVOICE_BYTES = 2.5 * 1024 * 1024; // 2.5 MB
export const DRIVE_UPLOAD_CHUNK_BYTES = 6 * 256 * 1024; // Exact 1.5 MiB (6 x 256 KiB aligned for Drive resumable upload; ~2.1 MB base64 safely under Vercel 4.5 MB limit)

export const ALLOWED_VENUE_PHOTO_MIMES = [
  'image/jpeg',
  'image/png',
  'image/webp'
] as const;

export const ALLOWED_INVOICE_MIMES = [
  'image/jpeg',
  'image/png',
  'image/webp',
  'application/pdf',
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'
] as const;

export const ALLOWED_VENUE_PHOTO_EXTENSIONS = ['.jpg', '.jpeg', '.png', '.webp'] as const;
export const ALLOWED_INVOICE_EXTENSIONS = [
  '.jpg',
  '.jpeg',
  '.png',
  '.webp',
  '.pdf',
  '.docx',
  '.xlsx'
] as const;

export const BLOCKED_DANGEROUS_EXTENSIONS = [
  '.exe', '.bat', '.cmd', '.sh', '.ps1', '.vbs', '.js', '.mjs', '.cjs',
  '.ts', '.php', '.py', '.rb', '.pl', '.jar', '.apk', '.ipa', '.msi',
  '.dll', '.so', '.dylib', '.html', '.htm', '.svg', '.xml', '.hta'
] as const;

export const DriveUploadKindSchema = z.enum(['VENUE_PHOTO', 'INVOICE']);

export const InvoiceMetadataSchema = z.object({
  title: z.string().trim().min(1, 'Invoice title/name is required').max(160, 'Invoice title is too long'),
  invoice_date: z
    .string()
    .regex(/^\d{4}-\d{2}-\d{2}$/, 'Invoice date must be in YYYY-MM-DD format'),
  notes: z.string().trim().max(1000).optional().nullable().transform((v) => v || null)
});

export const VenuePhotoMetadataSchema = z.object({
  venue_id: z.string().trim().min(1, 'Venue ID is required'),
  width: z.coerce.number().int().positive().optional().nullable(),
  height: z.coerce.number().int().positive().optional().nullable()
});

export function getFileExtension(fileName: string): string {
  const clean = String(fileName || '').trim().toLowerCase();
  const idx = clean.lastIndexOf('.');
  if (idx <= 0) return '';
  return clean.slice(idx);
}

/**
 * Sanitizes an untrusted filename: strips directories, traversal sequences, null bytes,
 * and special characters while preserving a safe extension.
 */
export function sanitizeDriveFileName(rawName: string, fallbackBase: string = 'file'): string {
  const withoutNulls = String(rawName || '').replace(/\0/g, '').trim();
  const baseOnly = withoutNulls.split(/[\\/]/).pop() || fallbackBase;
  const lastDot = baseOnly.lastIndexOf('.');
  const rawStem = lastDot > 0 ? baseOnly.slice(0, lastDot) : baseOnly;
  const rawExt = lastDot > 0 ? baseOnly.slice(lastDot).toLowerCase() : '';

  const safeStem = rawStem
    .replace(/\.\./g, '')
    .replace(/[^a-zA-Z0-9._-]+/g, '_')
    .replace(/_+/g, '_')
    .replace(/^[._-]+|[._-]+$/g, '')
    .slice(0, 80) || fallbackBase;

  const safeExt = /^\.[a-z0-9]{1,8}$/.test(rawExt) ? rawExt : '';
  return `${safeStem}${safeExt}`;
}

export function sanitizeDriveFolderName(rawName: string, fallback: string = 'Folder'): string {
  const clean = String(rawName || '')
    .replace(/\0/g, '')
    .replace(/[\\/:*?"<>|]/g, ' ')
    .replace(/\.\./g, '')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 80);
  return clean || fallback;
}

export function getInvoiceYearFromDate(dateStr?: string | null): number {
  if (dateStr && /^\d{4}/.test(dateStr)) {
    const parsed = Number(dateStr.slice(0, 4));
    if (parsed >= 2000 && parsed <= 2100) return parsed;
  }
  return new Date().getFullYear();
}

export function getInvoiceYearFolderName(year: number): string {
  return `${year}_Invoice`;
}

/**
 * Builds a unique collision-proof filename for Google Drive storage.
 */
export function buildUniqueDriveFileName(rawName: string, idempotencyKey?: string): string {
  const sanitized = sanitizeDriveFileName(rawName, 'upload');
  const dot = sanitized.lastIndexOf('.');
  const stem = dot > 0 ? sanitized.slice(0, dot) : sanitized;
  const ext = dot > 0 ? sanitized.slice(dot) : '';
  const suffix = (idempotencyKey || `${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 8)}`)
    .replace(/[^a-zA-Z0-9]/g, '')
    .slice(0, 12);
  return `${stem}_${suffix}${ext}`;
}

/**
 * Inspects file magic bytes to detect true content type without trusting extension alone.
 */
export function detectMagicByteMime(
  bytes: Uint8Array,
  claimedMime?: string | null,
  fileName?: string | null
): string | null {
  if (!bytes || bytes.length < 4) return null;

  // Reject executable & script signatures immediately
  if (isPotentiallyDangerousFileBytes(bytes)) {
    return null;
  }

  // JPEG: FF D8 FF
  if (bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) {
    return 'image/jpeg';
  }

  // PNG: 89 50 4E 47 0D 0A 1A 0A
  if (
    bytes.length >= 8 &&
    bytes[0] === 0x89 &&
    bytes[1] === 0x50 &&
    bytes[2] === 0x4e &&
    bytes[3] === 0x47 &&
    bytes[4] === 0x0d &&
    bytes[5] === 0x0a &&
    bytes[6] === 0x1a &&
    bytes[7] === 0x0a
  ) {
    return 'image/png';
  }

  // WEBP: "RIFF" .... "WEBP"
  if (
    bytes.length >= 12 &&
    bytes[0] === 0x52 && bytes[1] === 0x49 && bytes[2] === 0x46 && bytes[3] === 0x46 &&
    bytes[8] === 0x57 && bytes[9] === 0x45 && bytes[10] === 0x42 && bytes[11] === 0x50
  ) {
    return 'image/webp';
  }

  // PDF: "%PDF-"
  if (
    bytes.length >= 5 &&
    bytes[0] === 0x25 &&
    bytes[1] === 0x50 &&
    bytes[2] === 0x44 &&
    bytes[3] === 0x46 &&
    bytes[4] === 0x2d
  ) {
    return 'application/pdf';
  }

  // OOXML ZIP container (DOCX / XLSX): PK\x03\x04
  if (bytes[0] === 0x50 && bytes[1] === 0x4b && bytes[2] === 0x03 && bytes[3] === 0x04) {
    const claimed = String(claimedMime || '').toLowerCase();
    const ext = fileName ? getFileExtension(fileName) : '';
    if (
      claimed === 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' ||
      (ext === '.xlsx' && (!claimed || claimed === 'application/octet-stream' || claimed === 'application/zip' || claimed === 'application/x-zip-compressed'))
    ) {
      return 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';
    }
    if (
      claimed === 'application/vnd.openxmlformats-officedocument.wordprocessingml.document' ||
      (ext === '.docx' && (!claimed || claimed === 'application/octet-stream' || claimed === 'application/zip' || claimed === 'application/x-zip-compressed'))
    ) {
      return 'application/vnd.openxmlformats-officedocument.wordprocessingml.document';
    }
  }

  return null;
}

export function isPotentiallyDangerousFileBytes(bytes: Uint8Array): boolean {
  if (!bytes || bytes.length < 2) return false;
  // Windows PE / DLL ("MZ")
  if (bytes[0] === 0x4d && bytes[1] === 0x5a) return true;
  // Linux ELF
  if (bytes.length >= 4 && bytes[0] === 0x7f && bytes[1] === 0x45 && bytes[2] === 0x4c && bytes[3] === 0x46) return true;
  // Unix script shebang "#!"
  if (bytes[0] === 0x23 && bytes[1] === 0x21) return true;

  // Text-based HTML / SVG / PHP / Script snippets inside header
  const headLen = Math.min(bytes.length, 256);
  let headerStr = '';
  for (let i = 0; i < headLen; i++) {
    headerStr += String.fromCharCode(bytes[i]);
  }
  const lower = headerStr.trimStart().toLowerCase();
  if (
    lower.startsWith('<svg') ||
    lower.startsWith('<!doctype html') ||
    lower.startsWith('<html') ||
    lower.startsWith('<script') ||
    lower.startsWith('<?php')
  ) {
    return true;
  }
  return false;
}

export function validateUploadFileSpec(params: {
  kind: DriveUploadKind;
  fileName: string;
  claimedMime?: string | null;
  sizeBytes: number;
  headerBytes: Uint8Array;
}): { ok: true; detectedMime: string; safeFileName: string } | { ok: false; error: string } {
  const { kind, fileName, claimedMime, sizeBytes, headerBytes } = params;
  const maxBytes = kind === 'VENUE_PHOTO' ? DRIVE_MAX_VENUE_PHOTO_BYTES : DRIVE_MAX_INVOICE_BYTES;
  const maxLabel = '2.5 MB';

  if (!Number.isFinite(sizeBytes) || sizeBytes <= 0) {
    return { ok: false, error: 'Uploaded file is empty or unreadable.' };
  }
  if (sizeBytes > maxBytes) {
    return { ok: false, error: `File exceeds the maximum allowed size of ${maxLabel}.` };
  }

  const ext = getFileExtension(fileName);
  if ((BLOCKED_DANGEROUS_EXTENSIONS as readonly string[]).includes(ext)) {
    return { ok: false, error: 'Executable, script, and HTML/SVG files are blocked for security.' };
  }

  const allowedExts: readonly string[] =
    kind === 'VENUE_PHOTO' ? ALLOWED_VENUE_PHOTO_EXTENSIONS : ALLOWED_INVOICE_EXTENSIONS;
  if (!allowedExts.includes(ext)) {
    return {
      ok: false,
      error:
        kind === 'VENUE_PHOTO'
          ? 'Only JPG, PNG, and WebP photos are allowed for venues.'
          : 'Only JPG, PNG, WebP, PDF, DOCX, and XLSX files are allowed for invoices.'
    };
  }

  const detectedMime = detectMagicByteMime(headerBytes, claimedMime, fileName);
  const allowedMimes: readonly string[] =
    kind === 'VENUE_PHOTO' ? ALLOWED_VENUE_PHOTO_MIMES : ALLOWED_INVOICE_MIMES;

  if (!detectedMime || !allowedMimes.includes(detectedMime)) {
    return {
      ok: false,
      error: 'File content failed security validation (corrupted or mismatched file signature).'
    };
  }

  return {
    ok: true,
    detectedMime,
    safeFileName: sanitizeDriveFileName(fileName, kind === 'VENUE_PHOTO' ? 'venue_photo' : 'invoice')
  };
}
