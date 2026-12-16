import type { IncomingMessage, ServerResponse } from 'node:http';
import { getQueryParams, handlePreflight, sendError, sendJson } from '../_lib/http';
import { getAccessToken } from '../_lib/googleDrive';
import { isAdminRole, supabaseServiceFetch, verifyCallerFromRequest } from '../_lib/supabaseAdmin';

export default async function handler(req: IncomingMessage, res: ServerResponse) {
  if (handlePreflight(req, res)) return;

  if (req.method !== 'GET') {
    return sendError(res, 405, 'Method not allowed.');
  }

  const caller = await verifyCallerFromRequest(req).catch(() => null);
  const deep = getQueryParams(req).get('deep') === '1';

  // Unauthenticated callers receive only minimal liveness without probing secrets or OAuth refresh
  if (!caller || !isAdminRole(caller.role)) {
    if (deep) {
      return sendError(res, caller ? 403 : 401, caller ? 'Admin access required for deep diagnostics.' : 'Unauthorized.');
    }
    return sendJson(res, 200, { ok: true, status: 'up' });
  }

  const hasSupabaseUrl = Boolean(
    process.env.SUPABASE_URL ||
      process.env.VITE_SUPABASE_URL ||
      process.env.EXPO_PUBLIC_SUPABASE_URL
  );
  const hasSupabaseServiceKey = Boolean(process.env.SUPABASE_SERVICE_ROLE_KEY);
  const hasGoogleClientId = Boolean(process.env.GOOGLE_CLIENT_ID);
  const hasGoogleClientSecret = Boolean(process.env.GOOGLE_CLIENT_SECRET);
  const hasGoogleRefreshToken = Boolean(process.env.GOOGLE_OAUTH_REFRESH_TOKEN);
  const hasSigningSecret = Boolean(
    process.env.DRIVE_SIGNED_URL_SECRET ||
      process.env.SUPABASE_SERVICE_ROLE_KEY ||
      process.env.GOOGLE_CLIENT_SECRET
  );

  const basicReady =
    hasSupabaseUrl &&
    hasSupabaseServiceKey &&
    hasGoogleClientId &&
    hasGoogleClientSecret &&
    hasGoogleRefreshToken &&
    hasSigningSecret;

  if (!deep) {
    return sendJson(res, 200, {
      ok: true,
      ready: basicReady,
      checks: {
        supabaseUrl: hasSupabaseUrl,
        supabaseServiceRoleKey: hasSupabaseServiceKey,
        googleClientId: hasGoogleClientId,
        googleClientSecret: hasGoogleClientSecret,
        googleRefreshToken: hasGoogleRefreshToken,
        signingSecret: hasSigningSecret
      }
    });
  }

  let dbStatus = 0;
  let dbOk = false;
  let dbHint = '';
  try {
    const dbResp = await supabaseServiceFetch('/rest/v1/invoices?select=id&limit=1');
    dbStatus = dbResp.status;
    dbOk = dbResp.ok;
    if (!dbResp.ok) {
      const errTxt = await dbResp.text().catch(() => '');
      if (errTxt.includes('42P01') || errTxt.includes('does not exist') || dbResp.status === 404) {
        dbHint = 'Run upgrade_v8_drive_venues_invoices.sql in Supabase SQL Editor.';
      } else if (dbResp.status === 401 || dbResp.status === 403) {
        dbHint = 'Check SUPABASE_SERVICE_ROLE_KEY validity.';
      } else {
        dbHint = `HTTP ${dbResp.status}`;
      }
    }
  } catch {
    dbHint = 'Supabase unreachable';
  }

  let oauthOk = false;
  let oauthHint = '';
  let driveApiOk = false;
  let driveApiHint = '';
  try {
    const token = await getAccessToken(true);
    oauthOk = true;
    const driveResp = await fetch(
      'https://www.googleapis.com/drive/v3/about?fields=user(emailAddress)',
      {
        headers: { Authorization: `Bearer ${token}` }
      }
    );
    driveApiOk = driveResp.ok;
    if (!driveResp.ok) {
      const dJson = (await driveResp.json().catch(() => ({}))) as {
        error?: { message?: string; status?: string };
      };
      driveApiHint = dJson?.error?.status || `HTTP ${driveResp.status}`;
    }
  } catch (err: unknown) {
    oauthHint = err instanceof Error ? err.message : 'OAuth check failed';
  }

  return sendJson(res, 200, {
    ok: true,
    ready: basicReady && dbOk && oauthOk && driveApiOk,
    checks: {
      supabaseUrl: hasSupabaseUrl,
      supabaseServiceRoleKey: hasSupabaseServiceKey,
      googleClientId: hasGoogleClientId,
      googleClientSecret: hasGoogleClientSecret,
      googleRefreshToken: hasGoogleRefreshToken,
      signingSecret: hasSigningSecret,
      dbOk,
      dbStatus,
      dbHint,
      oauthOk,
      oauthHint,
      driveApiOk,
      driveApiHint
    }
  });
}
