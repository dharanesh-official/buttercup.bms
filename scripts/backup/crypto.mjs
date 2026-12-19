import crypto from 'node:crypto';
import zlib from 'node:zlib';

const MAGIC = Buffer.from('BCBK1', 'ascii'); // 5 bytes
const SALT_LEN = 16;
const IV_LEN = 12;
const TAG_LEN = 16;
const HEADER_LEN = MAGIC.length + SALT_LEN + IV_LEN + TAG_LEN;

/**
 * Normalizes and validates the encryption passphrase.
 */
export function assertEncryptionKey(passphrase) {
  const clean = String(passphrase || '');
  if (clean.length < 12) {
    throw new Error(
      'BACKUP_ENCRYPTION_KEY must be at least 12 characters long for AES-256-GCM encryption.'
    );
  }
  return clean;
}

function deriveAesKey(passphrase, salt) {
  return crypto.scryptSync(passphrase, salt, 32, { N: 16384, r: 8, p: 1 });
}

/**
 * Compresses JSON-serializable data with gzip and encrypts it with AES-256-GCM.
 * Binary format: [5B 'BCBK1'][16B salt][12B iv][16B authTag][ciphertext]
 */
export function encryptBackupPayload(data, passphrase) {
  const secret = assertEncryptionKey(passphrase);
  const jsonBytes = Buffer.from(JSON.stringify(data), 'utf8');
  const compressed = zlib.gzipSync(jsonBytes, { level: 9 });

  const salt = crypto.randomBytes(SALT_LEN);
  const iv = crypto.randomBytes(IV_LEN);
  const key = deriveAesKey(secret, salt);

  const cipher = crypto.createCipheriv('aes-256-gcm', key, iv);
  cipher.setAAD(MAGIC);
  const ciphertext = Buffer.concat([cipher.update(compressed), cipher.final()]);
  const authTag = cipher.getAuthTag();

  return Buffer.concat([MAGIC, salt, iv, authTag, ciphertext]);
}

/**
 * Decrypts and decompresses a BCBK1 AES-256-GCM backup archive.
 */
export function decryptBackupPayload(archiveBuffer, passphrase) {
  const secret = assertEncryptionKey(passphrase);
  const buf = Buffer.isBuffer(archiveBuffer) ? archiveBuffer : Buffer.from(archiveBuffer);

  if (buf.length < HEADER_LEN) {
    throw new Error('Backup archive is corrupted or truncated.');
  }

  const magic = buf.subarray(0, MAGIC.length);
  if (!magic.equals(MAGIC)) {
    throw new Error('Unrecognized backup archive header (expected BCBK1).');
  }

  let offset = MAGIC.length;
  const salt = buf.subarray(offset, offset + SALT_LEN);
  offset += SALT_LEN;
  const iv = buf.subarray(offset, offset + IV_LEN);
  offset += IV_LEN;
  const authTag = buf.subarray(offset, offset + TAG_LEN);
  offset += TAG_LEN;
  const ciphertext = buf.subarray(offset);

  const key = deriveAesKey(secret, salt);
  const decipher = crypto.createDecipheriv('aes-256-gcm', key, iv);
  decipher.setAAD(MAGIC);
  decipher.setAuthTag(authTag);

  let compressed;
  try {
    compressed = Buffer.concat([decipher.update(ciphertext), decipher.final()]);
  } catch {
    throw new Error('Decryption failed: wrong BACKUP_ENCRYPTION_KEY or tampered archive.');
  }

  const jsonBytes = zlib.gunzipSync(compressed);
  return JSON.parse(jsonBytes.toString('utf8'));
}
