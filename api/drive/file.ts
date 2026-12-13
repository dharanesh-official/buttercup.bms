import type { IncomingMessage, ServerResponse } from 'node:http';
import { DriveUploadKindSchema, sanitizeDriveFileName } from '../../packages/shared/src/validations/drive';
import { getQueryParams, handlePreflight, sendError, setCorsHeaders } from '../_lib/http';
import { verifyViewToken } from '../_lib/cryptoTokens';
import {
  isAdminRole,
  supabaseServiceFetch,
  verifyCallerFromRequest,
  writeAuditLog
} from '../_lib/supabaseAdmin';
import { downloadDriveFileMedia } from '../_lib/googleDrive';

export default async function handler(req: IncomingMessage, res: ServerResponse) {
  if (handlePreflight(req, res)) return;

  if (req.method !== 'GET') {
    return sendError(res, 405, 'Method not allowed.');
  }

  try {
    const params = getQueryParams(req);
    const signedTokenRaw = params.get('st');
    const downloadFlag = params.get('download') === '1';

    let kind: 'VENUE_PHOTO' | 'INVOICE';
    let recordId: string;
    let userId: string | null = null;
    let userEmail: string | null = null;
    let userIsAdmin = false;
    let viaSignedToken = false;

    if (signedTokenRaw) {
      const verified = verifyViewToken(signedTokenRaw);
      if (!verified) {
        return sendError(res, 401, 'File access link expired or invalid. Please refresh.');
      }
      kind = verified.kind;
      recordId = verified.recordId;
      userId = verified.userId;
      viaSignedToken = true;
    } else {
      const caller = await verifyCallerFromRequest(req);
      if (!caller) {
        return sendError(res, 401, 'Unauthorized. Please sign in again.');
      }
      const kindRes = DriveUploadKindSchema.safeParse(params.get('kind'));
      const rawId = String(params.get('id') || '').trim();
      if (!kindRes.success || !rawId) {
        return sendError(res, 400, 'Missing file kind or identifier.');
      }
      kind = kindRes.data;
      recordId = rawId;
      userId = caller.id;
      userEmail = caller.email;
      userIsAdmin = isAdminRole(caller.role);

      if (kind === 'INVOICE' && !userIsAdmin) {
        await writeAuditLog({
          userId: caller.id,
          userEmail: caller.email,
          actionType: 'ACCESS_DENIED',
          moduleName: 'INVOICES',
          recordId,
          details: { attempted_action: downloadFlag ? 'DOWNLOAD' : 'VIEW' }
        });
        return sendError(res, 403, 'Access denied. Only Admin and Super Admin can access invoices.');
      }
    }

    const table = kind === 'VENUE_PHOTO' ? 'venue_photos' : 'invoices';
    const recordResp = await supabaseServiceFetch(
      `/rest/v1/${table}?id=eq.${encodeURIComponent(recordId)}&limit=1`
    );

    if (!recordResp.ok) {
      return sendError(res, 500, 'Failed to look up requested file.');
    }

    const rows = (await recordResp.json()) as Array<{
      id: string;
      drive_file_id: string;
      file_name: string;
      original_name?: string | null;
      mime_type: string;
      deleted_at?: string | null;
    }>;

    const record = rows?.[0];
    if (!record) {
      return sendError(res, 404, 'Requested file not found.');
    }

    // Re-check role for signed tokens if file was soft-deleted after token issuance
    if (record.deleted_at) {
      if (viaSignedToken && userId) {
        const profResp = await supabaseServiceFetch(
          `/rest/v1/profiles?id=eq.${encodeURIComponent(userId)}&select=role&limit=1`
        );
        const profRows = profResp.ok
          ? ((await profResp.json()) as Array<{ role?: string }>)
          : [];
        const role = String(profRows?.[0]?.role || '').toUpperCase();
        userIsAdmin = role === 'ADMIN' || role === 'SUPER_ADMIN';
      }
      if (!userIsAdmin) {
        return sendError(res, 404, 'File is no longer available.');
      }
    }

    const driveResp = await downloadDriveFileMedia(record.drive_file_id);
    if (!driveResp.ok) {
      return sendError(res, 502, 'Could not retrieve file from Google Drive.');
    }

    const bytes = Buffer.from(await driveResp.arrayBuffer());
    const safeDownloadName = sanitizeDriveFileName(
      record.original_name || record.file_name,
      kind === 'VENUE_PHOTO' ? 'venue_photo.jpg' : 'invoice'
    );

    // Log explicit direct downloads or invoice views (Bearer mode)
    if (!viaSignedToken && userId && (downloadFlag || kind === 'INVOICE')) {
      await writeAuditLog({
        userId,
        userEmail,
        actionType: downloadFlag ? 'DOWNLOAD' : 'VIEW',
        moduleName: kind === 'VENUE_PHOTO' ? 'VENUE_PHOTOS' : 'INVOICES',
        recordId: record.id,
        details: {
          file_name: safeDownloadName,
          drive_file_id: record.drive_file_id
        }
      });
    }

    setCorsHeaders(res);
    res.statusCode = 200;
    res.setHeader('Content-Type', record.mime_type || 'application/octet-stream');
    res.setHeader('Content-Length', String(bytes.length));
    res.setHeader('Cache-Control', 'private, max-age=300');
    res.setHeader(
      'Content-Disposition',
      `${downloadFlag ? 'attachment' : 'inline'}; filename="${safeDownloadName}"`
    );
    res.end(bytes);
  } catch {
    return sendError(res, 500, 'Failed to stream file safely.');
  }
}
