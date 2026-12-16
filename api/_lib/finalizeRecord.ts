import { DriveUploadKind } from '../../packages/shared/src/types';
import { deleteDriveFilePermanently } from './googleDrive';
import { supabaseServiceFetch, writeAuditLog } from './supabaseAdmin';

export interface FinalizeUploadInput {
  kind: DriveUploadKind;
  driveFileId: string;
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
}

export async function findExistingByIdempotency(
  kind: DriveUploadKind,
  idempotencyKey: string,
  userId?: string
): Promise<Record<string, unknown> | null> {
  if (!idempotencyKey) return null;
  const table = kind === 'VENUE_PHOTO' ? 'venue_photos' : 'invoices';
  const ownerClause = userId ? `&uploaded_by=eq.${encodeURIComponent(userId)}` : '';
  const resp = await supabaseServiceFetch(
    `/rest/v1/${table}?idempotency_key=eq.${encodeURIComponent(idempotencyKey)}${ownerClause}&limit=1`
  );
  if (!resp.ok) return null;
  const rows = (await resp.json()) as Array<Record<string, unknown>>;
  return rows?.[0] || null;
}

export async function persistCompletedDriveUpload(
  input: FinalizeUploadInput
): Promise<Record<string, unknown>> {
  const table = input.kind === 'VENUE_PHOTO' ? 'venue_photos' : 'invoices';

  const rowPayload =
    input.kind === 'VENUE_PHOTO'
      ? {
          venue_id: input.venueId,
          file_name: input.uniqueFileName,
          original_name: input.originalFileName,
          drive_file_id: input.driveFileId,
          drive_folder_id: input.folderId,
          mime_type: input.detectedMime,
          file_size_bytes: input.totalBytes,
          width: input.width || null,
          height: input.height || null,
          idempotency_key: input.idempotencyKey,
          uploaded_by: input.userId,
          uploaded_by_email: input.userEmail
        }
      : {
          title: input.title,
          invoice_date: input.invoiceDate,
          invoice_year: input.invoiceYear,
          file_name: input.uniqueFileName,
          original_name: input.originalFileName,
          drive_file_id: input.driveFileId,
          drive_folder_id: input.folderId,
          mime_type: input.detectedMime,
          file_size_bytes: input.totalBytes,
          notes: input.notes || null,
          idempotency_key: input.idempotencyKey,
          uploaded_by: input.userId,
          uploaded_by_email: input.userEmail
        };

  const insertResp = await supabaseServiceFetch(`/rest/v1/${table}`, {
    method: 'POST',
    headers: { Prefer: 'return=representation' },
    body: JSON.stringify(rowPayload)
  });

  if (!insertResp.ok) {
    // Check if an identical concurrent retry already persisted the record
    const existing = await findExistingByIdempotency(input.kind, input.idempotencyKey, input.userId);
    if (existing) {
      await deleteDriveFilePermanently(input.driveFileId).catch(() => {});
      return existing;
    }
    // Roll back Drive file so incomplete DB writes leave zero orphan Drive files
    await deleteDriveFilePermanently(input.driveFileId).catch(() => {});
    throw new Error('Failed to save file metadata to database.');
  }

  const rows = (await insertResp.json()) as Array<Record<string, unknown>>;
  const created = rows?.[0];
  if (!created) {
    await deleteDriveFilePermanently(input.driveFileId).catch(() => {});
    throw new Error('Database did not confirm created file record.');
  }

  await writeAuditLog({
    userId: input.userId,
    userEmail: input.userEmail,
    actionType: 'UPLOAD',
    moduleName: input.kind === 'VENUE_PHOTO' ? 'VENUE_PHOTOS' : 'INVOICES',
    recordId: String(created.id || ''),
    details: {
      file_name: input.uniqueFileName,
      original_name: input.originalFileName,
      drive_file_id: input.driveFileId,
      venue_id: input.venueId || null,
      invoice_title: input.title || null,
      invoice_year: input.invoiceYear || null
    }
  });

  return created;
}
