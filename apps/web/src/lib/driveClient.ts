import {
  DRIVE_MAX_INVOICE_BYTES,
  DRIVE_MAX_VENUE_PHOTO_BYTES,
  DRIVE_UPLOAD_CHUNK_BYTES,
  DriveUploadKind,
  InvoiceRecord,
  VenuePhoto
} from '@buttercup/shared';
import { supabase } from './supabase';

export function getWebApiBaseUrl(): string {
  const configured = (import.meta.env.VITE_API_BASE_URL || '').trim().replace(/\/+$/, '');
  return configured;
}

function encodeBase64Utf8(str: string): string {
  const bytes = new TextEncoder().encode(str);
  let binary = '';
  for (let i = 0; i < bytes.length; i++) {
    binary += String.fromCharCode(bytes[i]);
  }
  return btoa(binary);
}

async function getAuthAccessToken(): Promise<string> {
  const { data } = await supabase.auth.getSession();
  const token = data.session?.access_token;
  if (!token) {
    throw new Error('Your session expired. Please sign in again.');
  }
  return token;
}

export async function getImageNaturalDimensions(
  file: File
): Promise<{ width: number | null; height: number | null }> {
  if (!file.type.startsWith('image/')) {
    return { width: null, height: null };
  }
  return new Promise((resolve) => {
    const objectUrl = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => {
      const dims = {
        width: img.naturalWidth || null,
        height: img.naturalHeight || null
      };
      URL.revokeObjectURL(objectUrl);
      resolve(dims);
    };
    img.onerror = () => {
      URL.revokeObjectURL(objectUrl);
      resolve({ width: null, height: null });
    };
    img.src = objectUrl;
  });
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

async function fetchWithChunkRetry(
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
  throw lastErr || new Error('Network connection interrupted during upload.');
}

export async function uploadFileToDrive<T = VenuePhoto | InvoiceRecord>(params: {
  kind: DriveUploadKind;
  file: File;
  venueId?: string;
  title?: string;
  invoiceDate?: string;
  notes?: string | null;
  onProgress?: (percent: number) => void;
  signal?: AbortSignal;
}): Promise<T> {
  throwIfAborted(params.signal);
  const accessToken = await getAuthAccessToken();
  const apiBase = getWebApiBaseUrl();
  const idempotencyKey =
    typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
      ? crypto.randomUUID()
      : `web_${Date.now()}_${Math.random().toString(36).slice(2, 10)}`;

  const dims =
    params.kind === 'VENUE_PHOTO'
      ? await getImageNaturalDimensions(params.file)
      : { width: null, height: null };

  const totalBytes = params.file.size;
  const maxBytes =
    params.kind === 'VENUE_PHOTO' ? DRIVE_MAX_VENUE_PHOTO_BYTES : DRIVE_MAX_INVOICE_BYTES;
  if (totalBytes > maxBytes) {
    throw new Error(
      `File "${params.file.name}" exceeds the 2.5 MB maximum size limit.`
    );
  }
  const firstChunkEnd = Math.min(DRIVE_UPLOAD_CHUNK_BYTES, totalBytes);
  const firstSlice = params.file.slice(0, firstChunkEnd);
  const firstBuffer = await firstSlice.arrayBuffer();

  const metaPayload = {
    kind: params.kind,
    file_name: params.file.name,
    mime_type: params.file.type || null,
    total_size_bytes: totalBytes,
    idempotency_key: idempotencyKey,
    venue_id: params.venueId || null,
    width: dims.width,
    height: dims.height,
    title: params.title || null,
    invoice_date: params.invoiceDate || null,
    notes: params.notes || null
  };

  params.onProgress?.(Math.max(5, Math.round((firstChunkEnd / totalBytes) * 50)));

  const initResp = await fetchWithChunkRetry(`${apiBase}/api/drive/upload`, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${accessToken}`,
      'Content-Type': 'application/octet-stream',
      'X-Upload-Meta': encodeBase64Utf8(JSON.stringify(metaPayload))
    },
    body: firstBuffer,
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
  let nextOffset = Number(initJson.nextOffset || firstChunkEnd);

  while (nextOffset < totalBytes) {
    throwIfAborted(params.signal);
    const chunkEnd = Math.min(nextOffset + DRIVE_UPLOAD_CHUNK_BYTES, totalBytes);
    const sliceBuf = await params.file.slice(nextOffset, chunkEnd).arrayBuffer();

    const chunkResp = await fetchWithChunkRetry(`${apiBase}/api/drive/upload-chunk`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${accessToken}`,
        'Content-Type': 'application/octet-stream',
        'X-Upload-Session': sessionToken,
        'X-Chunk-Offset': String(nextOffset)
      },
      body: sliceBuf,
      signal: params.signal
    });

    const chunkJson = await chunkResp.json().catch(() => ({}));
    if (!chunkResp.ok) {
      throw new Error(chunkJson.error || 'Chunk upload interrupted. Please retry.');
    }

    params.onProgress?.(Math.min(99, Math.round((chunkEnd / totalBytes) * 100)));

    if (chunkJson.completed) {
      params.onProgress?.(100);
      return chunkJson.record as T;
    }

    sessionToken = String(chunkJson.uploadSessionToken || '');
    nextOffset = Number(chunkJson.nextOffset || chunkEnd);
  }

  throw new Error('Upload did not complete cleanly.');
}

export async function getSignedDriveUrl(
  kind: DriveUploadKind,
  id: string,
  download: boolean = false
): Promise<string> {
  const accessToken = await getAuthAccessToken();
  const apiBase = getWebApiBaseUrl();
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

export async function manageDriveRecord(payload: {
  action: 'update-invoice' | 'soft-delete' | 'restore' | 'delete-forever';
  kind?: DriveUploadKind;
  id: string;
  title?: string;
  invoice_date?: string;
  notes?: string | null;
}) {
  const accessToken = await getAuthAccessToken();
  const apiBase = getWebApiBaseUrl();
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
