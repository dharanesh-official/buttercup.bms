import type { IncomingMessage, ServerResponse } from 'node:http';
import { handlePreflight, sendJson } from '../_lib/http';

export default function handler(req: IncomingMessage, res: ServerResponse) {
  if (handlePreflight(req, res)) return;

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

  return sendJson(res, 200, {
    ok: true,
    ready:
      hasSupabaseUrl &&
      hasSupabaseServiceKey &&
      hasGoogleClientId &&
      hasGoogleClientSecret &&
      hasGoogleRefreshToken &&
      hasSigningSecret,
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
