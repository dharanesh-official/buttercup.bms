import type { IncomingMessage, ServerResponse } from 'node:http';

export function setCorsHeaders(res: ServerResponse): void {
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
  res.setHeader(
    'Access-Control-Allow-Headers',
    'Authorization, Content-Type, X-Upload-Meta, X-Upload-Session, X-Chunk-Offset'
  );
  res.setHeader('X-Content-Type-Options', 'nosniff');
}

export function handlePreflight(req: IncomingMessage, res: ServerResponse): boolean {
  setCorsHeaders(res);
  if (req.method === 'OPTIONS') {
    res.statusCode = 204;
    res.end();
    return true;
  }
  return false;
}

export function sendJson(res: ServerResponse, statusCode: number, payload: unknown): void {
  setCorsHeaders(res);
  res.statusCode = statusCode;
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  res.setHeader('Cache-Control', 'no-store');
  res.end(JSON.stringify(payload));
}

export function sendError(res: ServerResponse, statusCode: number, message: string): void {
  sendJson(res, statusCode, { error: message });
}

export class PayloadTooLargeError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'PayloadTooLargeError';
  }
}

export async function readRawBody(
  req: IncomingMessage,
  maxBytes: number = 4 * 1024 * 1024
): Promise<Buffer> {
  const preParsedBody = (req as unknown as { body?: unknown }).body;
  if (Buffer.isBuffer(preParsedBody)) {
    if (preParsedBody.length > maxBytes) {
      throw new PayloadTooLargeError('Request payload exceeds maximum limit.');
    }
    return preParsedBody;
  }
  if (typeof preParsedBody === 'string') {
    const buf = Buffer.from(preParsedBody, 'utf8');
    if (buf.length > maxBytes) {
      throw new PayloadTooLargeError('Request payload exceeds maximum limit.');
    }
    return buf;
  }
  if (preParsedBody && typeof preParsedBody === 'object') {
    const buf = Buffer.from(JSON.stringify(preParsedBody), 'utf8');
    if (buf.length > maxBytes) {
      throw new PayloadTooLargeError('Request payload exceeds maximum limit.');
    }
    return buf;
  }

  const chunks: Buffer[] = [];
  let total = 0;

  for await (const raw of req) {
    const buf = Buffer.isBuffer(raw) ? raw : Buffer.from(raw);
    total += buf.length;
    if (total > maxBytes) {
      throw new PayloadTooLargeError('Request payload exceeds maximum allowed size.');
    }
    chunks.push(buf);
  }

  return Buffer.concat(chunks, total);
}

export function getQueryParams(req: IncomingMessage): URLSearchParams {
  const url = req.url || '/';
  const qIndex = url.indexOf('?');
  if (qIndex === -1) return new URLSearchParams();
  return new URLSearchParams(url.slice(qIndex + 1));
}
