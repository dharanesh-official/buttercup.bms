import { sanitizeDriveFolderName, getInvoiceYearFolderName } from '../../packages/shared/src/validations/drive';
import { getDriveSetting, saveDriveSetting, supabaseServiceFetch } from './supabaseAdmin';

let cachedAccessToken: { token: string; expiresAt: number } | null = null;

function getGoogleOAuthCredentials(): {
  clientId: string;
  clientSecret: string;
  refreshToken: string;
} {
  const clientId = process.env.GOOGLE_CLIENT_ID || '';
  const clientSecret = process.env.GOOGLE_CLIENT_SECRET || '';
  const refreshToken = process.env.GOOGLE_OAUTH_REFRESH_TOKEN || '';

  if (!clientId || !clientSecret || !refreshToken) {
    throw new Error(
      'Google Drive credentials are not configured on the backend server.'
    );
  }

  return { clientId, clientSecret, refreshToken };
}

export async function getAccessToken(forceRefresh: boolean = false): Promise<string> {
  if (!forceRefresh && cachedAccessToken && cachedAccessToken.expiresAt > Date.now() + 60_000) {
    return cachedAccessToken.token;
  }

  const { clientId, clientSecret, refreshToken } = getGoogleOAuthCredentials();
  const body = new URLSearchParams({
    client_id: clientId,
    client_secret: clientSecret,
    refresh_token: refreshToken,
    grant_type: 'refresh_token'
  });

  const resp = await fetch('https://oauth2.googleapis.com/token', {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: body.toString()
  });

  if (!resp.ok) {
    const errJson = (await resp.json().catch(() => ({}))) as { error?: string };
    const code = errJson?.error ? ` (${errJson.error})` : '';
    throw new Error(`Google Drive OAuth authentication failed${code}. Check Client ID, Secret, and Refresh Token in Vercel.`);
  }

  const data = (await resp.json()) as { access_token?: string; expires_in?: number };
  if (!data.access_token) {
    throw new Error('Google Drive OAuth token response was incomplete.');
  }

  cachedAccessToken = {
    token: data.access_token,
    expiresAt: Date.now() + (Number(data.expires_in) || 3500) * 1000
  };
  return cachedAccessToken.token;
}

const RETRYABLE_STATUSES = new Set([429, 500, 502, 503, 504]);

export async function driveFetchWithRetry(
  url: string,
  init: RequestInit = {},
  maxRetries: number = 2
): Promise<Response> {
  let forceRefresh = false;

  for (let attempt = 0; attempt <= maxRetries; attempt++) {
    try {
      const token = await getAccessToken(forceRefresh);
      forceRefresh = false;

      const headers = new Headers(init.headers);
      if (!url.includes('uploadType=resumable&upload_id=')) {
        headers.set('Authorization', `Bearer ${token}`);
      } else if (!headers.has('Authorization')) {
        headers.set('Authorization', `Bearer ${token}`);
      }

      const resp = await fetch(url, { ...init, headers });

      if (resp.status === 401 && attempt < maxRetries) {
        forceRefresh = true;
        continue;
      }

      if (RETRYABLE_STATUSES.has(resp.status) && attempt < maxRetries) {
        await new Promise((r) => setTimeout(r, 350 * (attempt + 1)));
        continue;
      }

      return resp;
    } catch (err) {
      if (attempt >= maxRetries) throw err;
      await new Promise((r) => setTimeout(r, 400 * (attempt + 1)));
    }
  }

  throw new Error('Google Drive request failed after retries.');
}

function escapeDriveQueryValue(val: string): string {
  return String(val || '').replace(/\\/g, '\\\\').replace(/'/g, "\\'");
}

async function folderExists(folderId: string): Promise<boolean> {
  const resp = await driveFetchWithRetry(
    `https://www.googleapis.com/drive/v3/files/${encodeURIComponent(folderId)}?fields=id,trashed,mimeType`
  );
  if (!resp.ok) return false;
  const meta = (await resp.json()) as { id?: string; trashed?: boolean; mimeType?: string };
  return Boolean(
    meta?.id &&
      !meta.trashed &&
      meta.mimeType === 'application/vnd.google-apps.folder'
  );
}

export async function findOrCreateFolder(
  folderName: string,
  parentId?: string | null
): Promise<string> {
  const escaped = escapeDriveQueryValue(folderName);
  const parentClause = parentId
    ? ` and '${escapeDriveQueryValue(parentId)}' in parents`
    : '';
  const q = `name = '${escaped}' and mimeType = 'application/vnd.google-apps.folder' and trashed = false${parentClause}`;

  const searchUrl = `https://www.googleapis.com/drive/v3/files?q=${encodeURIComponent(
    q
  )}&fields=files(id,name)&pageSize=1`;

  const searchResp = await driveFetchWithRetry(searchUrl, { method: 'GET' });
  if (searchResp.ok) {
    const searchJson = (await searchResp.json()) as {
      files?: Array<{ id?: string }>;
    };
    if (searchJson.files?.[0]?.id) {
      return searchJson.files[0].id;
    }
  }

  const createResp = await driveFetchWithRetry(
    'https://www.googleapis.com/drive/v3/files?fields=id,name',
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        name: folderName,
        mimeType: 'application/vnd.google-apps.folder',
        ...(parentId ? { parents: [parentId] } : {})
      })
    }
  );

  if (!createResp.ok) {
    throw new Error(`Could not prepare Google Drive folder "${folderName}".`);
  }

  const created = (await createResp.json()) as { id?: string };
  if (!created?.id) {
    throw new Error('Google Drive did not return a folder identifier.');
  }
  return created.id;
}

export async function ensureVenuesRootFolder(): Promise<string> {
  const cachedId = await getDriveSetting('VENUES_ROOT_FOLDER_ID');
  if (cachedId && (await folderExists(cachedId))) {
    return cachedId;
  }
  const envId = process.env.DRIVE_VENUES_ROOT_FOLDER_ID;
  if (envId && (await folderExists(envId))) {
    await saveDriveSetting('VENUES_ROOT_FOLDER_ID', envId);
    return envId;
  }
  const rootId = await findOrCreateFolder('Venues', null);
  await saveDriveSetting('VENUES_ROOT_FOLDER_ID', rootId);
  return rootId;
}

export async function ensureVenueSubfolder(
  venueId: string,
  venueName: string,
  existingFolderId?: string | null
): Promise<string> {
  if (existingFolderId && (await folderExists(existingFolderId))) {
    return existingFolderId;
  }

  const rootId = await ensureVenuesRootFolder();
  const folderName = `${sanitizeDriveFolderName(venueName, 'Venue')}_${venueId.slice(0, 6)}`;
  const subfolderId = await findOrCreateFolder(folderName, rootId);

  // Persist drive_folder_id cleanly on public.venues
  await supabaseServiceFetch(`/rest/v1/venues?id=eq.${encodeURIComponent(venueId)}`, {
    method: 'PATCH',
    headers: { Prefer: 'return=minimal' },
    body: JSON.stringify({ drive_folder_id: subfolderId })
  });

  return subfolderId;
}

export async function ensureInvoicesRootFolder(): Promise<string> {
  const cachedId = await getDriveSetting('INVOICES_ROOT_FOLDER_ID');
  if (cachedId && (await folderExists(cachedId))) {
    return cachedId;
  }
  const envId = process.env.DRIVE_INVOICES_ROOT_FOLDER_ID;
  if (envId && (await folderExists(envId))) {
    await saveDriveSetting('INVOICES_ROOT_FOLDER_ID', envId);
    return envId;
  }
  const rootId = await findOrCreateFolder('Invoices', null);
  await saveDriveSetting('INVOICES_ROOT_FOLDER_ID', rootId);
  return rootId;
}

export async function ensureInvoiceYearFolder(year: number): Promise<string> {
  const cacheKey = `INVOICES_YEAR_FOLDER_${year}`;
  const cachedId = await getDriveSetting(cacheKey);
  if (cachedId && (await folderExists(cachedId))) {
    return cachedId;
  }
  const invoicesRoot = await ensureInvoicesRootFolder();
  const yearFolderName = getInvoiceYearFolderName(year);
  const folderId = await findOrCreateFolder(yearFolderName, invoicesRoot);
  await saveDriveSetting(cacheKey, folderId);
  return folderId;
}

export async function initiateResumableUpload(params: {
  fileName: string;
  mimeType: string;
  folderId: string;
  totalBytes: number;
}): Promise<string> {
  const token = await getAccessToken();
  const resp = await fetch(
    'https://www.googleapis.com/upload/drive/v3/files?uploadType=resumable&fields=id,name,mimeType,size',
    {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${token}`,
        'Content-Type': 'application/json; charset=UTF-8',
        'X-Upload-Content-Type': params.mimeType,
        'X-Upload-Content-Length': String(params.totalBytes)
      },
      body: JSON.stringify({
        name: params.fileName,
        parents: [params.folderId]
      })
    }
  );

  if (!resp.ok) {
    throw new Error('Could not initialize Google Drive upload session.');
  }

  const uploadUrl = resp.headers.get('location');
  if (!uploadUrl) {
    throw new Error('Google Drive did not return a resumable upload URI.');
  }
  return uploadUrl;
}

export async function putResumableChunk(params: {
  uploadUrl: string;
  chunkBuffer: Buffer;
  startByte: number;
  totalBytes: number;
  mimeType: string;
}): Promise<
  | { done: false; nextExpectedOffset: number }
  | { done: true; driveFileId: string; name: string; size: number }
> {
  const endByte = params.startByte + params.chunkBuffer.length - 1;
  const contentRange = `bytes ${params.startByte}-${endByte}/${params.totalBytes}`;

  for (let attempt = 0; attempt <= 2; attempt++) {
    const token = await getAccessToken(attempt > 0);
    const resp = await fetch(params.uploadUrl, {
      method: 'PUT',
      headers: {
        Authorization: `Bearer ${token}`,
        'Content-Type': params.mimeType,
        'Content-Length': String(params.chunkBuffer.length),
        'Content-Range': contentRange
      },
      body: new Uint8Array(params.chunkBuffer)
    });

    if (resp.status === 308) {
      return {
        done: false,
        nextExpectedOffset: endByte + 1
      };
    }

    if (resp.ok) {
      const data = (await resp.json()) as { id?: string; name?: string; size?: string };
      if (!data?.id) {
        throw new Error('Google Drive upload completed without file ID.');
      }
      return {
        done: true,
        driveFileId: data.id,
        name: data.name || '',
        size: Number(data.size) || params.totalBytes
      };
    }

    if (RETRYABLE_STATUSES.has(resp.status) && attempt < 2) {
      await new Promise((r) => setTimeout(r, 350 * (attempt + 1)));
      continue;
    }

    throw new Error('Failed to upload file chunk to Google Drive.');
  }

  throw new Error('Upload failed after retries.');
}

export async function downloadDriveFileMedia(driveFileId: string): Promise<Response> {
  const url = `https://www.googleapis.com/drive/v3/files/${encodeURIComponent(driveFileId)}?alt=media`;
  return driveFetchWithRetry(url, { method: 'GET' });
}

export async function setDriveFileTrashed(driveFileId: string, trashed: boolean): Promise<void> {
  const resp = await driveFetchWithRetry(
    `https://www.googleapis.com/drive/v3/files/${encodeURIComponent(driveFileId)}`,
    {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ trashed })
    }
  );
  if (!resp.ok) {
    throw new Error(`Failed to ${trashed ? 'trash' : 'restore'} file in Google Drive.`);
  }
}

export async function moveDriveFileToFolder(
  driveFileId: string,
  newParentId: string,
  oldParentId: string
): Promise<void> {
  const url = `https://www.googleapis.com/drive/v3/files/${encodeURIComponent(
    driveFileId
  )}?addParents=${encodeURIComponent(newParentId)}&removeParents=${encodeURIComponent(
    oldParentId
  )}&fields=id,parents`;
  const resp = await driveFetchWithRetry(url, { method: 'PATCH' });
  if (!resp.ok) {
    throw new Error('Failed to move invoice file to target year folder in Google Drive.');
  }
}

export async function deleteDriveFilePermanently(driveFileId: string): Promise<void> {
  const resp = await driveFetchWithRetry(
    `https://www.googleapis.com/drive/v3/files/${encodeURIComponent(driveFileId)}`,
    { method: 'DELETE' }
  );
  if (!resp.ok && resp.status !== 404) {
    throw new Error('Failed to permanently remove file from Google Drive.');
  }
}
