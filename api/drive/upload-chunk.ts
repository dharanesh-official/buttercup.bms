import type { IncomingMessage, ServerResponse } from 'node:http';
import {
  handlePreflight,
  PayloadTooLargeError,
  readRawBody,
  sendError,
  sendJson
} from '../_lib/http';
import { verifyCallerFromRequest } from '../_lib/supabaseAdmin';
import { decryptUploadSession, encryptUploadSession } from '../_lib/cryptoTokens';
import { putResumableChunk } from '../_lib/googleDrive';
import {
  findExistingByIdempotency,
  persistCompletedDriveUpload
} from '../_lib/finalizeRecord';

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

    const rawBody = await readRawBody(req, 3.8 * 1024 * 1024);
    const contentType = String(req.headers['content-type'] || '').toLowerCase();

    let sessionToken = String(req.headers['x-upload-session'] || '').trim();
    let offsetHeader = Number(req.headers['x-chunk-offset']);
    let chunkBuffer: Buffer;

    if (contentType.includes('application/json')) {
      let jsonBody: {
        upload_session_token?: string;
        chunk_offset?: number;
        chunk_base64?: string;
      };
      try {
        jsonBody = JSON.parse(rawBody.toString('utf8'));
      } catch {
        return sendError(res, 400, 'Malformed JSON chunk payload.');
      }
      sessionToken = String(jsonBody.upload_session_token || sessionToken).trim();
      offsetHeader = Number(jsonBody.chunk_offset ?? offsetHeader);
      chunkBuffer = Buffer.from(String(jsonBody.chunk_base64 || ''), 'base64');
    } else {
      chunkBuffer = rawBody;
    }

    const session = decryptUploadSession(sessionToken);
    if (!session || session.userId !== caller.id) {
      return sendError(res, 401, 'Invalid or expired upload session. Please retry the upload.');
    }

    if (!Number.isFinite(offsetHeader) || offsetHeader !== session.nextOffset) {
      return sendError(res, 409, 'Upload chunk offset mismatch.');
    }

    const existing = await findExistingByIdempotency(
      session.kind,
      session.idempotencyKey,
      caller.id
    );
    if (existing) {
      return sendJson(res, 200, { completed: true, record: existing, deduplicated: true });
    }

    const remaining = session.totalBytes - session.nextOffset;
    if (chunkBuffer.length === 0 || chunkBuffer.length > remaining) {
      return sendError(res, 400, 'Invalid chunk length.');
    }

    const isFinalChunk = chunkBuffer.length === remaining;
    if (!isFinalChunk && chunkBuffer.length % (256 * 1024) !== 0) {
      return sendError(res, 400, 'Intermediate chunk must align to 256 KiB.');
    }

    const chunkResult = await putResumableChunk({
      uploadUrl: session.uploadUrl,
      chunkBuffer,
      startByte: session.nextOffset,
      totalBytes: session.totalBytes,
      mimeType: session.detectedMime
    });

    if (chunkResult.done) {
      const record = await persistCompletedDriveUpload({
        kind: session.kind,
        driveFileId: chunkResult.driveFileId,
        folderId: session.folderId,
        venueId: session.venueId,
        title: session.title,
        invoiceDate: session.invoiceDate,
        invoiceYear: session.invoiceYear,
        notes: session.notes,
        uniqueFileName: session.uniqueFileName,
        originalFileName: session.originalFileName,
        detectedMime: session.detectedMime,
        totalBytes: session.totalBytes,
        width: session.width,
        height: session.height,
        idempotencyKey: session.idempotencyKey,
        userId: session.userId,
        userEmail: session.userEmail
      });
      return sendJson(res, 201, { completed: true, record });
    }

    const nextSessionToken = encryptUploadSession({
      uploadUrl: session.uploadUrl,
      kind: session.kind,
      folderId: session.folderId,
      venueId: session.venueId,
      title: session.title,
      invoiceDate: session.invoiceDate,
      invoiceYear: session.invoiceYear,
      notes: session.notes,
      uniqueFileName: session.uniqueFileName,
      originalFileName: session.originalFileName,
      detectedMime: session.detectedMime,
      totalBytes: session.totalBytes,
      width: session.width,
      height: session.height,
      idempotencyKey: session.idempotencyKey,
      userId: session.userId,
      userEmail: session.userEmail,
      nextOffset: chunkResult.nextExpectedOffset
    });

    return sendJson(res, 200, {
      completed: false,
      uploadSessionToken: nextSessionToken,
      nextOffset: chunkResult.nextExpectedOffset
    });
  } catch (err: unknown) {
    if (err instanceof PayloadTooLargeError) {
      return sendError(res, 413, err.message);
    }
    return sendError(res, 500, 'Failed to process upload chunk.');
  }
}
