import type { IncomingMessage, ServerResponse } from 'node:http';
import {
  DriveUploadKindSchema,
  InvoiceMetadataSchema,
  getInvoiceYearFromDate
} from '../../packages/shared/src/validations/drive';
import {
  handlePreflight,
  readRawBody,
  sendError,
  sendJson
} from '../_lib/http';
import { signViewToken } from '../_lib/cryptoTokens';
import {
  isAdminRole,
  supabaseServiceFetch,
  verifyCallerFromRequest,
  writeAuditLog
} from '../_lib/supabaseAdmin';
import {
  deleteDriveFilePermanently,
  ensureInvoiceYearFolder,
  moveDriveFileToFolder,
  setDriveFileTrashed
} from '../_lib/googleDrive';

const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

type ManageAction =
  | 'sign-view'
  | 'update-invoice'
  | 'soft-delete'
  | 'restore'
  | 'delete-forever';

interface ManageBody {
  action: ManageAction;
  kind?: 'VENUE_PHOTO' | 'INVOICE';
  id: string;
  download?: boolean;
  title?: string;
  invoice_date?: string;
  notes?: string | null;
}

export const config = {
  api: {
    bodyParser: false
  }
};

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

    const rawBody = await readRawBody(req, 128 * 1024);
    let body: ManageBody;
    try {
      body = JSON.parse(rawBody.toString('utf8')) as ManageBody;
    } catch {
      return sendError(res, 400, 'Invalid JSON request body.');
    }

    const action = body.action;
    const recordId = String(body.id || '').trim();
    if (!action || !recordId) {
      return sendError(res, 400, 'Missing action or record ID.');
    }
    if (!UUID_REGEX.test(recordId)) {
      return sendError(res, 400, 'Invalid record ID format.');
    }

    if (action === 'sign-view') {
      const kindRes = DriveUploadKindSchema.safeParse(body.kind);
      if (!kindRes.success) {
        return sendError(res, 400, 'Invalid file category.');
      }
      const kind = kindRes.data;

      if (kind === 'INVOICE' && !isAdminRole(caller.role)) {
        await writeAuditLog({
          userId: caller.id,
          userEmail: caller.email,
          actionType: 'ACCESS_DENIED',
          moduleName: 'INVOICES',
          recordId,
          details: { attempted_action: body.download ? 'DOWNLOAD' : 'VIEW' }
        });
        return sendError(res, 403, 'Access denied. Only Admin and Super Admin can access invoices.');
      }

      const table = kind === 'VENUE_PHOTO' ? 'venue_photos' : 'invoices';
      const recResp = await supabaseServiceFetch(
        `/rest/v1/${table}?id=eq.${encodeURIComponent(recordId)}&limit=1`
      );
      const rows = recResp.ok
        ? ((await recResp.json()) as Array<{
            id: string;
            drive_file_id: string;
            file_name: string;
            deleted_at?: string | null;
          }>)
        : [];
      const record = rows?.[0];
      if (!record) {
        return sendError(res, 404, 'File record not found.');
      }
      if (record.deleted_at && !isAdminRole(caller.role)) {
        return sendError(res, 404, 'File is no longer available.');
      }

      const token = signViewToken(
        {
          userId: caller.id,
          kind,
          recordId: record.id,
          driveFileId: record.drive_file_id,
          download: Boolean(body.download)
        },
        300
      );

      await writeAuditLog({
        userId: caller.id,
        userEmail: caller.email,
        actionType: body.download ? 'DOWNLOAD' : 'VIEW',
        moduleName: kind === 'VENUE_PHOTO' ? 'VENUE_PHOTOS' : 'INVOICES',
        recordId: record.id,
        details: {
          file_name: record.file_name,
          drive_file_id: record.drive_file_id
        }
      });

      const downloadParam = body.download ? '&download=1' : '';
      return sendJson(res, 200, {
        signedPath: `/api/drive/file?st=${encodeURIComponent(token)}${downloadParam}`,
        expiresInSeconds: 300
      });
    }

    // All modification actions require Admin or Super Admin
    if (!isAdminRole(caller.role)) {
      await writeAuditLog({
        userId: caller.id,
        userEmail: caller.email,
        actionType: 'ACCESS_DENIED',
        moduleName: body.kind === 'VENUE_PHOTO' ? 'VENUE_PHOTOS' : 'INVOICES',
        recordId,
        details: { attempted_action: action }
      });
      return sendError(res, 403, 'Access denied. Only Admin and Super Admin can modify or delete files.');
    }

    if (action === 'update-invoice') {
      const invMeta = InvoiceMetadataSchema.safeParse({
        title: body.title,
        invoice_date: body.invoice_date,
        notes: body.notes
      });
      if (!invMeta.success) {
        return sendError(res, 400, invMeta.error.errors[0]?.message || 'Invalid invoice details.');
      }

      const curResp = await supabaseServiceFetch(
        `/rest/v1/invoices?id=eq.${encodeURIComponent(recordId)}&limit=1`
      );
      const curRows = curResp.ok
        ? ((await curResp.json()) as Array<{
            id: string;
            drive_file_id: string;
            drive_folder_id: string;
            invoice_year: number;
          }>)
        : [];
      const current = curRows?.[0];
      if (!current) {
        return sendError(res, 404, 'Invoice not found.');
      }

      const nextYear = getInvoiceYearFromDate(invMeta.data.invoice_date);
      let nextFolderId = current.drive_folder_id;
      let movedFolder = false;
      if (nextYear !== current.invoice_year) {
        nextFolderId = await ensureInvoiceYearFolder(nextYear);
        if (nextFolderId !== current.drive_folder_id) {
          await moveDriveFileToFolder(current.drive_file_id, nextFolderId, current.drive_folder_id);
          movedFolder = true;
        }
      }

      const updResp = await supabaseServiceFetch(
        `/rest/v1/invoices?id=eq.${encodeURIComponent(recordId)}`,
        {
          method: 'PATCH',
          headers: { Prefer: 'return=representation' },
          body: JSON.stringify({
            title: invMeta.data.title,
            invoice_date: invMeta.data.invoice_date,
            invoice_year: nextYear,
            drive_folder_id: nextFolderId,
            notes: invMeta.data.notes || null,
            updated_at: new Date().toISOString()
          })
        }
      );

      if (!updResp.ok) {
        if (movedFolder && nextFolderId !== current.drive_folder_id) {
          await moveDriveFileToFolder(current.drive_file_id, current.drive_folder_id, nextFolderId).catch(() => {});
        }
        return sendError(res, 500, 'Failed to update invoice details.');
      }

      const updatedRows = (await updResp.json()) as Array<Record<string, unknown>>;
      await writeAuditLog({
        userId: caller.id,
        userEmail: caller.email,
        actionType: 'UPDATE',
        moduleName: 'INVOICES',
        recordId,
        details: {
          title: invMeta.data.title,
          invoice_date: invMeta.data.invoice_date,
          invoice_year: nextYear
        }
      });

      return sendJson(res, 200, { record: updatedRows?.[0] || null });
    }

    // soft-delete, restore, delete-forever
    const kindRes = DriveUploadKindSchema.safeParse(body.kind);
    if (!kindRes.success) {
      return sendError(res, 400, 'Invalid file category.');
    }
    const kind = kindRes.data;
    const table = kind === 'VENUE_PHOTO' ? 'venue_photos' : 'invoices';
    const moduleName = kind === 'VENUE_PHOTO' ? 'VENUE_PHOTOS' : 'INVOICES';

    const lookupResp = await supabaseServiceFetch(
      `/rest/v1/${table}?id=eq.${encodeURIComponent(recordId)}&limit=1`
    );
    const lookupRows = lookupResp.ok
      ? ((await lookupResp.json()) as Array<{
          id: string;
          drive_file_id: string;
          file_name: string;
          title?: string;
          venue_id?: string;
          deleted_at?: string | null;
        }>)
      : [];
    const target = lookupRows?.[0];
    if (!target) {
      return sendError(res, 404, 'File record not found.');
    }

    if (action === 'soft-delete') {
      await setDriveFileTrashed(target.drive_file_id, true);
      const now = new Date().toISOString();
      const updResp = await supabaseServiceFetch(
        `/rest/v1/${table}?id=eq.${encodeURIComponent(recordId)}`,
        {
          method: 'PATCH',
          headers: { Prefer: 'return=minimal' },
          body: JSON.stringify({
            deleted_at: now,
            deleted_by: caller.id,
            updated_at: now
          })
        }
      );
      if (!updResp.ok) {
        await setDriveFileTrashed(target.drive_file_id, false).catch(() => {});
        return sendError(res, 500, 'Could not move item to Trash.');
      }

      await writeAuditLog({
        userId: caller.id,
        userEmail: caller.email,
        actionType: 'SOFT_DELETE',
        moduleName,
        recordId,
        details: {
          file_name: target.file_name,
          drive_file_id: target.drive_file_id,
          title: target.title || null,
          venue_id: target.venue_id || null
        }
      });

      return sendJson(res, 200, { success: true, deleted_at: now });
    }

    if (action === 'restore') {
      await setDriveFileTrashed(target.drive_file_id, false);
      const now = new Date().toISOString();
      const updResp = await supabaseServiceFetch(
        `/rest/v1/${table}?id=eq.${encodeURIComponent(recordId)}`,
        {
          method: 'PATCH',
          headers: { Prefer: 'return=minimal' },
          body: JSON.stringify({
            deleted_at: null,
            deleted_by: null,
            updated_at: now
          })
        }
      );
      if (!updResp.ok) {
        return sendError(res, 500, 'Could not restore item from Trash.');
      }

      await writeAuditLog({
        userId: caller.id,
        userEmail: caller.email,
        actionType: 'RESTORE',
        moduleName,
        recordId,
        details: {
          file_name: target.file_name,
          drive_file_id: target.drive_file_id
        }
      });

      return sendJson(res, 200, { success: true });
    }

    if (action === 'delete-forever') {
      await deleteDriveFilePermanently(target.drive_file_id);
      const delResp = await supabaseServiceFetch(
        `/rest/v1/${table}?id=eq.${encodeURIComponent(recordId)}`,
        { method: 'DELETE' }
      );
      if (!delResp.ok) {
        return sendError(res, 500, 'Could not permanently delete record.');
      }

      await writeAuditLog({
        userId: caller.id,
        userEmail: caller.email,
        actionType: 'DELETE',
        moduleName,
        recordId,
        details: {
          file_name: target.file_name,
          drive_file_id: target.drive_file_id,
          title: target.title || null,
          venue_id: target.venue_id || null,
          permanent: true
        }
      });

      return sendJson(res, 200, { success: true });
    }

    return sendError(res, 400, 'Unsupported action.');
  } catch {
    return sendError(res, 500, 'Operation failed cleanly.');
  }
}
