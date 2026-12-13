import type { IncomingMessage } from 'node:http';

export type UserRole = 'SUPER_ADMIN' | 'ADMIN' | 'STAFF';

export interface AuthenticatedCaller {
  id: string;
  email: string;
  role: UserRole;
  fullName: string;
}

function getSupabaseConfig(): { url: string; serviceKey: string } {
  const url =
    process.env.SUPABASE_URL ||
    process.env.VITE_SUPABASE_URL ||
    process.env.EXPO_PUBLIC_SUPABASE_URL ||
    '';
  const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY || '';
  if (!url || !serviceKey) {
    throw new Error('Backend Supabase configuration is missing.');
  }
  return { url: url.replace(/\/+$/, ''), serviceKey };
}

export async function supabaseServiceFetch(
  path: string,
  init: RequestInit = {}
): Promise<Response> {
  const { url, serviceKey } = getSupabaseConfig();
  const headers = new Headers(init.headers);
  headers.set('apikey', serviceKey);
  if (!serviceKey.startsWith('sb_secret_')) {
    headers.set('Authorization', `Bearer ${serviceKey}`);
  }
  if (!headers.has('Content-Type') && init.body) {
    headers.set('Content-Type', 'application/json');
  }
  return fetch(`${url}${path}`, { ...init, headers });
}

export async function verifyCallerFromRequest(
  req: IncomingMessage
): Promise<AuthenticatedCaller | null> {
  const authHeader = req.headers.authorization || '';
  const match = authHeader.match(/^Bearer\s+(.+)$/i);
  if (!match) return null;

  const accessToken = match[1].trim();
  if (!accessToken) return null;

  const { url, serviceKey } = getSupabaseConfig();
  const userResp = await fetch(`${url}/auth/v1/user`, {
    method: 'GET',
    headers: {
      apikey: serviceKey,
      Authorization: `Bearer ${accessToken}`
    }
  });

  if (!userResp.ok) {
    return null;
  }

  const userData = (await userResp.json()) as {
    id?: string;
    email?: string;
    user_metadata?: { full_name?: string };
  };
  if (!userData?.id || !userData?.email) {
    return null;
  }

  // Fetch authoritative RBAC role from public.profiles
  const profResp = await supabaseServiceFetch(
    `/rest/v1/profiles?id=eq.${encodeURIComponent(userData.id)}&select=role,full_name&limit=1`
  );

  let role: UserRole = 'STAFF';
  let fullName = userData.user_metadata?.full_name || userData.email.split('@')[0];

  if (profResp.ok) {
    const rows = (await profResp.json()) as Array<{ role?: string; full_name?: string }>;
    if (rows?.[0]) {
      const rawRole = String(rows[0].role || '').toUpperCase();
      if (rawRole === 'SUPER_ADMIN' || rawRole === 'ADMIN') {
        role = rawRole;
      }
      if (rows[0].full_name) {
        fullName = rows[0].full_name;
      }
    }
  }

  return {
    id: userData.id,
    email: userData.email,
    role,
    fullName
  };
}

export function isAdminRole(role: UserRole): boolean {
  return role === 'ADMIN' || role === 'SUPER_ADMIN';
}

export async function checkRateLimit(
  rateKey: string,
  maxHits: number,
  windowSeconds: number
): Promise<{ allowed: boolean; retryAfterSeconds: number }> {
  try {
    const resp = await supabaseServiceFetch('/rest/v1/rpc/check_rate_limit', {
      method: 'POST',
      body: JSON.stringify({
        p_key: rateKey,
        p_max_hits: maxHits,
        p_window_seconds: windowSeconds
      })
    });
    if (!resp.ok) {
      // Allow if rate limiter RPC hasn't been installed in DB yet
      return { allowed: true, retryAfterSeconds: 0 };
    }
    const data = (await resp.json()) as {
      allowed?: boolean;
      retry_after_seconds?: number;
    };
    return {
      allowed: data?.allowed !== false,
      retryAfterSeconds: Number(data?.retry_after_seconds) || 0
    };
  } catch {
    return { allowed: true, retryAfterSeconds: 0 };
  }
}

export async function writeAuditLog(params: {
  userId: string;
  userEmail?: string | null;
  actionType: string;
  moduleName: string;
  recordId?: string | null;
  details?: Record<string, unknown> | null;
}): Promise<void> {
  try {
    await supabaseServiceFetch('/rest/v1/activity_logs', {
      method: 'POST',
      headers: {
        Prefer: 'return=minimal'
      },
      body: JSON.stringify({
        user_id: params.userId,
        user_email: params.userEmail || null,
        action_type: params.actionType,
        module_name: params.moduleName,
        record_id: params.recordId || null,
        details: params.details || null
      })
    });
  } catch {
    // Non-fatal logging fallback
  }
}

export async function getDriveSetting(key: string): Promise<string | null> {
  try {
    const resp = await supabaseServiceFetch(
      `/rest/v1/drive_app_settings?key=eq.${encodeURIComponent(key)}&select=value&limit=1`
    );
    if (!resp.ok) return null;
    const rows = (await resp.json()) as Array<{ value?: string }>;
    return rows?.[0]?.value || null;
  } catch {
    return null;
  }
}

export async function saveDriveSetting(key: string, value: string): Promise<void> {
  try {
    await supabaseServiceFetch('/rest/v1/drive_app_settings?on_conflict=key', {
      method: 'POST',
      headers: {
        Prefer: 'resolution=merge-duplicates,return=minimal'
      },
      body: JSON.stringify({
        key,
        value,
        updated_at: new Date().toISOString()
      })
    });
  } catch {
    // Non-fatal cache write
  }
}
