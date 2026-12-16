import {
  DRIVE_MAX_INVOICE_BYTES,
  DRIVE_MAX_VENUE_PHOTO_BYTES,
  DRIVE_UPLOAD_CHUNK_BYTES,
  DriveUploadKind,
  InvoiceRecord,
  VenuePhoto
} from '@buttercup/shared';
import * as FileSystem from 'expo-file-system';
import { supabase } from './supabase';

export function getMobileApiBaseUrl(): string {
  const configured = (process.env.EXPO_PUBLIC_API_BASE_URL || '').trim().replace(/\/+$/, '');
  return configured || 'https://buttercup-bms.vercel.app';
}

async function getMobileAuthToken(): Promise<string> {
  const { data } = await supabase.auth.getSession();
  const token = data.session?.access_token;
  if (!token) {
    throw new Error('Your session expired. Please sign in again.');
  }
  return token;
}

export class UploadCancelledError extends Error {
  constructor(message: string = 'Upload was cancelled.') {
    super(message);
    this.name = 'UploadCancelledError';
  }
}

export function isUploadCancelledError(err: unknown): boolean {
  if (err instanceof UploadCancelledError) return true;
  if (err && typeof err === 'object' && 'name' in err && (err as { name?: string }).name === 'AbortError') {
    return true;
  }
  return false;
}

function throwIfAborted(signal?: AbortSignal): void {
  if (signal?.aborted) {
    throw new UploadCancelledError();
  }
}

function sleepWithAbort(ms: number, signal?: AbortSignal): Promise<void> {
  return new Promise((resolve, reject) => {
    if (signal?.aborted) {
      reject(new UploadCancelledError());
      return;
    }
    const timer = setTimeout(() => {
      signal?.removeEventListener('abort', onAbort);
      resolve();
    }, ms);
    const onAbort = () => {
      clearTimeout(timer);
      reject(new UploadCancelledError());
    };
    signal?.addEventListener('abort', onAbort, { once: true });
  });
}

async function fetchWithRetry(
  url: string,
  init: RequestInit,
  retries: number = 2
): Promise<Response> {
  let lastErr: unknown;
  for (let attempt = 0; attempt <= retries; attempt++) {
    throwIfAborted(init.signal ?? undefined);
    try {
      const resp = await fetch(url, init);
      if (resp.status >= 500 && attempt < retries) {
        await sleepWithAbort(400 * (attempt + 1), init.signal ?? undefined);
        continue;
      }
      return resp;
    } catch (err) {
      if (isUploadCancelledError(err) || init.signal?.aborted) {
        throw new UploadCancelledError();
      }
      lastErr = err;
      if (attempt >= retries) throw err;
      await sleepWithAbort(400 * (attempt + 1), init.signal ?? undefined);
    }
  }
  throw lastErr || new Error('Connection interrupted while contacting Drive backend.');
}

export async function uploadMobileUriToDrive<T = VenuePhoto | InvoiceRecord>(params: {
  kind: DriveUploadKind;
  uri: string;
  fileName: string;
  mimeType?: string | null;
  fileSizeBytes?: number | null;
  venueId?: string;
  width?: number | null;
  height?: number | null;
  title?: string;
  invoiceDate?: string;
  notes?: string | null;
  onProgress?: (percent: number) => void;
  signal?: AbortSignal;
}): Promise<T> {
  throwIfAborted(params.signal);
  const accessToken = await getMobileAuthToken();
  const apiBase = getMobileApiBaseUrl();

  // Copy content:// URI cleanly to cache if needed and get byte size
  let readableUri = params.uri;
  let tempCacheCopyUri: string | null = null;
  let totalBytes = Number(params.fileSizeBytes) || 0;

  if (!totalBytes || readableUri.startsWith('content://')) {
    const tempFile = `${FileSystem.cacheDirectory}drive_up_${Date.now()}_${Math.random()
      .toString(36)
      .slice(2, 7)}`;
    try {
      await FileSystem.copyAsync({ from: params.uri, to: tempFile });
      readableUri = tempFile;
      tempCacheCopyUri = tempFile;
      const info = await FileSystem.getInfoAsync(readableUri);
      if (info.exists && typeof info.size === 'number') {
        totalBytes = info.size;
      }
    } catch {
      const info = await FileSystem.getInfoAsync(params.uri);
      if (info.exists && typeof info.size === 'number') {
        totalBytes = info.size;
      }
    }
  }

  try {
    if (!totalBytes || totalBytes <= 0) {
      throw new Error('Selected file appears empty or unreadable.');
    }

    const maxBytes =
      params.kind === 'VENUE_PHOTO' ? DRIVE_MAX_VENUE_PHOTO_BYTES : DRIVE_MAX_INVOICE_BYTES;
    if (totalBytes > maxBytes) {
      throw new Error(
        `Selected file (${(totalBytes / (1024 * 1024)).toFixed(2)} MB) exceeds the 2.5 MB maximum size limit.`
      );
    }

    const idempotencyKey = `mob_${Date.now()}_${Math.random().toString(36).slice(2, 10)}`;
    const firstChunkLength = Math.min(DRIVE_UPLOAD_CHUNK_BYTES, totalBytes);
    const firstB64 = await FileSystem.readAsStringAsync(readableUri, {
      encoding: FileSystem.EncodingType.Base64,
      position: 0,
      length: firstChunkLength
    });

    const metaPayload = {
      kind: params.kind,
      file_name: params.fileName,
      mime_type: params.mimeType || null,
      total_size_bytes: totalBytes,
      idempotency_key: idempotencyKey,
      venue_id: params.venueId || null,
      width: params.width || null,
      height: params.height || null,
      title: params.title || null,
      invoice_date: params.invoiceDate || null,
      notes: params.notes || null
    };

    params.onProgress?.(Math.max(5, Math.round((firstChunkLength / totalBytes) * 50)));

    const initResp = await fetchWithRetry(`${apiBase}/api/drive/upload`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${accessToken}`,
        'Content-Type': 'application/json'
      },
      body: JSON.stringify({
        meta: metaPayload,
        chunk_base64: firstB64
      }),
      signal: params.signal
    });

    const initJson = await initResp.json().catch(() => ({}));
    if (!initResp.ok) {
      throw new Error(initJson.error || 'Failed to upload file to Google Drive.');
    }

    if (initJson.completed) {
      params.onProgress?.(100);
      return initJson.record as T;
    }

    let sessionToken = String(initJson.uploadSessionToken || '');
    let nextOffset = Number(initJson.nextOffset || firstChunkLength);

    while (nextOffset < totalBytes) {
      throwIfAborted(params.signal);
      const chunkLen = Math.min(DRIVE_UPLOAD_CHUNK_BYTES, totalBytes - nextOffset);
      const chunkB64 = await FileSystem.readAsStringAsync(readableUri, {
        encoding: FileSystem.EncodingType.Base64,
        position: nextOffset,
        length: chunkLen
      });

      const chunkResp = await fetchWithRetry(`${apiBase}/api/drive/upload-chunk`, {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${accessToken}`,
          'Content-Type': 'application/json'
        },
        body: JSON.stringify({
          upload_session_token: sessionToken,
          chunk_offset: nextOffset,
          chunk_base64: chunkB64
        }),
        signal: params.signal
      });

      const chunkJson = await chunkResp.json().catch(() => ({}));
      if (!chunkResp.ok) {
        throw new Error(chunkJson.error || 'Upload interrupted. Please try again.');
      }

      const doneBytes = nextOffset + chunkLen;
      params.onProgress?.(Math.min(99, Math.round((doneBytes / totalBytes) * 100)));

      if (chunkJson.completed) {
        params.onProgress?.(100);
        return chunkJson.record as T;
      }

      sessionToken = String(chunkJson.uploadSessionToken || '');
      nextOffset = Number(chunkJson.nextOffset || doneBytes);
    }

    throw new Error('Upload did not complete cleanly.');
  } finally {
    if (tempCacheCopyUri) {
      await FileSystem.deleteAsync(tempCacheCopyUri, { idempotent: true }).catch(() => {});
    }
  }
}

export async function getMobileSignedDriveUrl(
  kind: DriveUploadKind,
  id: string,
  download: boolean = false
): Promise<string> {
  const accessToken = await getMobileAuthToken();
  const apiBase = getMobileApiBaseUrl();
  const resp = await fetch(`${apiBase}/api/drive/manage`, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${accessToken}`,
      'Content-Type': 'application/json'
    },
    body: JSON.stringify({
      action: 'sign-view',
      kind,
      id,
      download
    })
  });
  const data = await resp.json().catch(() => ({}));
  if (!resp.ok || !data.signedPath) {
    throw new Error(data.error || 'Unable to retrieve file.');
  }
  return `${apiBase}${data.signedPath}`;
}

export async function manageMobileDriveRecord(payload: {
  action: 'update-invoice' | 'soft-delete' | 'restore' | 'delete-forever';
  kind?: DriveUploadKind;
  id: string;
  title?: string;
  invoice_date?: string;
  notes?: string | null;
}) {
  const accessToken = await getMobileAuthToken();
  const apiBase = getMobileApiBaseUrl();
  const resp = await fetch(`${apiBase}/api/drive/manage`, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${accessToken}`,
      'Content-Type': 'application/json'
    },
    body: JSON.stringify(payload)
  });
  const data = await resp.json().catch(() => ({}));
  if (!resp.ok) {
    throw new Error(data.error || 'Operation failed.');
  }
  return data;
}
