import type { IncomingMessage, ServerResponse } from 'node:http';
import {
  DriveUploadKindSchema,
  InvoiceMetadataSchema,
  VenuePhotoMetadataSchema,
  DRIVE_UPLOAD_CHUNK_BYTES,
  buildUniqueDriveFileName,
  getInvoiceYearFromDate,
  validateUploadFileSpec
} from '../../packages/shared/src/validations/drive';
import {
  handlePreflight,
  PayloadTooLargeError,
  readRawBody,
  sendError,
  sendJson
} from '../_lib/http';
import {
  checkRateLimit,
  isAdminRole,
  supabaseServiceFetch,
  verifyCallerFromRequest,
  writeAuditLog
} from '../_lib/supabaseAdmin';
import {
  ensureInvoiceYearFolder,
  ensureVenueSubfolder,
  initiateResumableUpload,
  putResumableChunk
} from '../_lib/googleDrive';
import { encryptUploadSession } from '../_lib/cryptoTokens';
import {
  findExistingByIdempotency,
  persistCompletedDriveUpload
} from '../_lib/finalizeRecord';

export const config = {
  api: {
    bodyParser: false
  }
};

interface UploadMetaHeader {
  kind: 'VENUE_PHOTO' | 'INVOICE';
  file_name: string;
  mime_type?: string | null;
  total_size_bytes: number;
  idempotency_key: string;
  venue_id?: string | null;
  width?: number | null;
  height?: number | null;
  title?: string | null;
  invoice_date?: string | null;
  notes?: string | null;
}

export default async function handler(req: IncomingMessage, res: ServerResponse) {
  if (handlePreflight(req, res)) return;

  if (req.method !== 'POST') {
    return sendError(res, 405, 'Method not allowed.');
  }

  try {
    const caller = await verifyCallerFromRequest(req);
    if (!caller) {
      return sendError(res, 401, 'Unauthorized. Please sign in again.');
    }

    const rawBody = await readRawBody(req, 3.8 * 1024 * 1024);
    const contentType = String(req.headers['content-type'] || '').toLowerCase();

    let meta: UploadMetaHeader;
    let chunkBuffer: Buffer;

    if (contentType.includes('application/json')) {
      let jsonBody: { meta?: UploadMetaHeader; chunk_base64?: string };
      try {
        jsonBody = JSON.parse(rawBody.toString('utf8')) as {
          meta?: UploadMetaHeader;
          chunk_base64?: string;
        };
      } catch {
        return sendError(res, 400, 'Malformed JSON upload payload.');
      }
      if (!jsonBody.meta || !jsonBody.chunk_base64) {
        return sendError(res, 400, 'Missing upload metadata or file chunk.');
      }
      meta = jsonBody.meta;
      chunkBuffer = Buffer.from(jsonBody.chunk_base64, 'base64');
    } else {
      const rawMetaHeader = String(req.headers['x-upload-meta'] || '').trim();
      if (!rawMetaHeader) {
        return sendError(res, 400, 'Missing upload metadata header.');
      }
      try {
        const decoded = Buffer.from(rawMetaHeader, 'base64').toString('utf8');
        meta = JSON.parse(decoded) as UploadMetaHeader;
      } catch {
        return sendError(res, 400, 'Malformed upload metadata.');
      }
      chunkBuffer = rawBody;
    }

    const kindParsed = DriveUploadKindSchema.safeParse(meta.kind);
    if (!kindParsed.success) {
      return sendError(res, 400, 'Invalid upload category.');
    }
    const kind = kindParsed.data;

    // RBAC Check: Invoices are strictly Admin & Super Admin only
    if (kind === 'INVOICE' && !isAdminRole(caller.role)) {
      await writeAuditLog({
        userId: caller.id,
        userEmail: caller.email,
        actionType: 'ACCESS_DENIED',
        moduleName: 'INVOICES',
        details: { attempted_action: 'UPLOAD', file_name: meta.file_name || null }
      });
      return sendError(res, 403, 'Access denied. Only Admin and Super Admin can upload invoices.');
    }

    const rate = await checkRateLimit(`drive_upload_${caller.id}`, 40, 60);
    if (!rate.allowed) {
      return sendError(
        res,
        429,
        `Too many upload requests. Please wait ${rate.retryAfterSeconds}s and retry.`
      );
    }

    const totalBytes = Number(meta.total_size_bytes);
    const idempotencyKey = String(meta.idempotency_key || '').trim();
    if (!idempotencyKey || idempotencyKey.length < 8) {
      return sendError(res, 400, 'Missing upload idempotency key.');
    }

    // Check idempotency scoped to caller before touching Drive so retries never create duplicates
    const existing = await findExistingByIdempotency(kind, idempotencyKey, caller.id);
    if (existing) {
      return sendJson(res, 200, { completed: true, record: existing, deduplicated: true });
    }

    if (chunkBuffer.length === 0 || chunkBuffer.length > totalBytes) {
      return sendError(res, 400, 'Invalid upload payload size.');
    }
    if (chunkBuffer.length < totalBytes && chunkBuffer.length % (256 * 1024) !== 0) {
      return sendError(
        res,
        400,
        'Intermediate upload chunks must be aligned to 256 KiB boundaries.'
      );
    }

    // Security check on extension, max size, and true magic bytes
    const fileSpec = validateUploadFileSpec({
      kind,
      fileName: meta.file_name,
      claimedMime: meta.mime_type,
      sizeBytes: totalBytes,
      headerBytes: chunkBuffer
    });
    if (!fileSpec.ok) {
      await writeAuditLog({
        userId: caller.id,
        userEmail: caller.email,
        actionType: 'ACCESS_DENIED',
        moduleName: kind === 'VENUE_PHOTO' ? 'VENUE_PHOTOS' : 'INVOICES',
        details: {
          reason: fileSpec.error,
          file_name: meta.file_name
        }
      });
      return sendError(res, 400, fileSpec.error);
    }

    // Resolve destination Google Drive folder & validate business metadata
    let targetFolderId = '';
    let venueId: string | null = null;
    let width: number | null = null;
    let height: number | null = null;
    let title: string | null = null;
    let invoiceDate: string | null = null;
    let invoiceYear: number | null = null;
    let notes: string | null = null;

    if (kind === 'VENUE_PHOTO') {
      const vpMeta = VenuePhotoMetadataSchema.safeParse({
        venue_id: meta.venue_id,
        width: meta.width,
        height: meta.height
      });
      if (!vpMeta.success) {
        return sendError(res, 400, vpMeta.error.errors[0]?.message || 'Invalid venue photo details.');
      }
      venueId = vpMeta.data.venue_id;
      width = vpMeta.data.width || null;
      height = vpMeta.data.height || null;

      const vResp = await supabaseServiceFetch(
        `/rest/v1/venues?id=eq.${encodeURIComponent(venueId)}&select=id,name,drive_folder_id&limit=1`
      );
      if (!vResp.ok) {
        return sendError(res, 400, 'Unable to verify selected venue.');
      }
      const venues = (await vResp.json()) as Array<{
        id: string;
        name: string;
        drive_folder_id?: string | null;
      }>;
      if (!venues?.[0]) {
        return sendError(res, 404, 'Venue not found.');
      }
      targetFolderId = await ensureVenueSubfolder(
        venues[0].id,
        venues[0].name,
        venues[0].drive_folder_id
      );
    } else {
      const todayStr = new Date().toISOString().split('T')[0];
      const invMeta = InvoiceMetadataSchema.safeParse({
        title: meta.title,
        invoice_date: meta.invoice_date || todayStr,
        notes: meta.notes
      });
      if (!invMeta.success) {
        return sendError(res, 400, invMeta.error.errors[0]?.message || 'Invalid invoice metadata.');
      }
      title = invMeta.data.title;
      invoiceDate = invMeta.data.invoice_date;
      invoiceYear = getInvoiceYearFromDate(invoiceDate);
      notes = invMeta.data.notes || null;
      targetFolderId = await ensureInvoiceYearFolder(invoiceYear);
    }

    const uniqueFileName = buildUniqueDriveFileName(fileSpec.safeFileName, idempotencyKey);
    const uploadUrl = await initiateResumableUpload({
      fileName: uniqueFileName,
      mimeType: fileSpec.detectedMime,
      folderId: targetFolderId,
      totalBytes
    });

    const chunkResult = await putResumableChunk({
      uploadUrl,
      chunkBuffer,
      startByte: 0,
      totalBytes,
      mimeType: fileSpec.detectedMime
    });

    if (chunkResult.done) {
      const record = await persistCompletedDriveUpload({
        kind,
        driveFileId: chunkResult.driveFileId,
        folderId: targetFolderId,
        venueId,
        title,
        invoiceDate,
        invoiceYear,
        notes,
        uniqueFileName,
        originalFileName: fileSpec.safeFileName,
        detectedMime: fileSpec.detectedMime,
        totalBytes,
        width,
        height,
        idempotencyKey,
        userId: caller.id,
        userEmail: caller.email
      });
      return sendJson(res, 201, { completed: true, record });
    }

    const uploadSessionToken = encryptUploadSession({
      uploadUrl,
      kind,
      folderId: targetFolderId,
      venueId,
      title,
      invoiceDate,
      invoiceYear,
      notes,
      uniqueFileName,
      originalFileName: fileSpec.safeFileName,
      detectedMime: fileSpec.detectedMime,
      totalBytes,
      width,
      height,
      idempotencyKey,
      userId: caller.id,
      userEmail: caller.email,
      nextOffset: chunkResult.nextExpectedOffset
    });

    return sendJson(res, 200, {
      completed: false,
      uploadSessionToken,
      nextOffset: chunkResult.nextExpectedOffset,
      chunkSize: DRIVE_UPLOAD_CHUNK_BYTES
    });
  } catch (err: unknown) {
    if (err instanceof PayloadTooLargeError) {
      return sendError(res, 413, err.message);
    }
    const safeMsg =
      err instanceof Error &&
      (err.message.startsWith('Google Drive') ||
        err.message.startsWith('Could not prepare Google Drive') ||
        err.message.startsWith('Could not initialize Google Drive') ||
        err.message.startsWith('Failed to save file metadata') ||
        err.message.includes('configured') ||
        err.message.includes('missing'))
        ? err.message
        : 'Upload could not be completed. Please try again.';
    return sendError(res, 500, safeMsg);
  }
}
