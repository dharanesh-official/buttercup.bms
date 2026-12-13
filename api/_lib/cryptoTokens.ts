import crypto from 'node:crypto';
import { DriveUploadKind } from '../../packages/shared/src/types';

function getSecretSeed(): string {
  const secret =
    process.env.DRIVE_SIGNED_URL_SECRET ||
    process.env.SUPABASE_SERVICE_ROLE_KEY ||
    process.env.GOOGLE_CLIENT_SECRET;

  if (!secret || secret.length < 16) {
    throw new Error('Server signing secret is not configured.');
  }
  return secret;
}

function deriveKey(purpose: string): Buffer {
  return crypto.createHash('sha256').update(`${getSecretSeed()}:${purpose}`).digest();
}

export interface UploadSessionPayload {
  uploadUrl: string;
  kind: DriveUploadKind;
  folderId: string;
  venueId?: string | null;
  title?: string | null;
  invoiceDate?: string | null;
  invoiceYear?: number | null;
  notes?: string | null;
  uniqueFileName: string;
  originalFileName: string;
  detectedMime: string;
  totalBytes: number;
  width?: number | null;
  height?: number | null;
  idempotencyKey: string;
  userId: string;
  userEmail: string;
  nextOffset: number;
  exp: number;
}

export function encryptUploadSession(payload: Omit<UploadSessionPayload, 'exp'>): string {
  const fullPayload: UploadSessionPayload = {
    ...payload,
    exp: Date.now() + 20 * 60 * 1000 // 20 minutes
  };
  const key = deriveKey('upload-session-v1');
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', key, iv);
  const plaintext = Buffer.from(JSON.stringify(fullPayload), 'utf8');
  const encrypted = Buffer.concat([cipher.update(plaintext), cipher.final()]);
  const authTag = cipher.getAuthTag();
  return Buffer.concat([iv, authTag, encrypted]).toString('base64url');
}

export function decryptUploadSession(token: string): UploadSessionPayload | null {
  try {
    const raw = Buffer.from(token, 'base64url');
    if (raw.length < 29) return null;
    const iv = raw.subarray(0, 12);
    const authTag = raw.subarray(12, 28);
    const encrypted = raw.subarray(28);
    const key = deriveKey('upload-session-v1');
    const decipher = crypto.createDecipheriv('aes-256-gcm', key, iv);
    decipher.setAuthTag(authTag);
    const decrypted = Buffer.concat([decipher.update(encrypted), decipher.final()]).toString('utf8');
    const parsed = JSON.parse(decrypted) as UploadSessionPayload;
    if (!parsed || typeof parsed.exp !== 'number' || parsed.exp < Date.now()) {
      return null;
    }
    return parsed;
  } catch {
    return null;
  }
}

export interface SignedViewTokenPayload {
  userId: string;
  kind: DriveUploadKind;
  recordId: string;
  driveFileId: string;
  download: boolean;
  exp: number;
}

export function signViewToken(
  payload: Omit<SignedViewTokenPayload, 'exp'>,
  ttlSeconds: number = 300
): string {
  const full: SignedViewTokenPayload = {
    ...payload,
    exp: Date.now() + ttlSeconds * 1000
  };
  const data = Buffer.from(JSON.stringify(full), 'utf8').toString('base64url');
  const sig = crypto
    .createHmac('sha256', deriveKey('view-token-v1'))
    .update(data)
    .digest('base64url');
  return `${data}.${sig}`;
}

export function verifyViewToken(token: string): SignedViewTokenPayload | null {
  try {
    const parts = String(token || '').split('.');
    if (parts.length !== 2) return null;
    const [data, sig] = parts;
    const expectedSig = crypto
      .createHmac('sha256', deriveKey('view-token-v1'))
      .update(data)
      .digest('base64url');

    const sigBuf = Buffer.from(sig);
    const expectedBuf = Buffer.from(expectedSig);
    if (sigBuf.length !== expectedBuf.length || !crypto.timingSafeEqual(sigBuf, expectedBuf)) {
      return null;
    }

    const parsed = JSON.parse(Buffer.from(data, 'base64url').toString('utf8')) as SignedViewTokenPayload;
    if (!parsed || typeof parsed.exp !== 'number' || parsed.exp < Date.now()) {
      return null;
    }
    return parsed;
  } catch {
    return null;
  }
}
