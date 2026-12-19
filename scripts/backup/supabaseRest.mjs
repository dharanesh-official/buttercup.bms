import fs from 'node:fs';
import path from 'node:path';

export const DEFAULT_BACKUP_REPO = 'https://github.com/dharanesh-official/bce_backup.git';

/**
 * Loads .env files from workspace roots when running restore locally without exported env vars.
 */
export function loadLocalEnvFallback(rootDir) {
  const candidates = [
    path.join(rootDir, '.env'),
    path.join(rootDir, 'apps', 'web', '.env'),
    path.join(rootDir, 'apps', 'mobile', '.env')
  ];
  for (const file of candidates) {
    if (!fs.existsSync(file)) continue;
    const raw = fs.readFileSync(file, 'utf8');
    for (const line of raw.split(/\r?\n/)) {
      const trimmed = line.trim();
      if (!trimmed || trimmed.startsWith('#')) continue;
      const eq = trimmed.indexOf('=');
      if (eq <= 0) continue;
      const key = trimmed.slice(0, eq).trim();
      let val = trimmed.slice(eq + 1).trim();
      if (
        (val.startsWith('"') && val.endsWith('"')) ||
        (val.startsWith("'") && val.endsWith("'"))
      ) {
        val = val.slice(1, -1);
      }
      if (!process.env[key] && val) {
        process.env[key] = val;
      }
    }
  }
}

export function getSupabaseAdminEnv() {
  const url = (
    process.env.SUPABASE_URL ||
    process.env.VITE_SUPABASE_URL ||
    process.env.EXPO_PUBLIC_SUPABASE_URL ||
    ''
  )
    .trim()
    .replace(/\/+$/, '');
  const serviceKey = (process.env.SUPABASE_SERVICE_ROLE_KEY || '').trim();
  if (!url || !serviceKey) {
    throw new Error(
      'Missing SUPABASE_URL or SUPABASE_SERVICE_ROLE_KEY environment variable.'
    );
  }
  return { url, serviceKey };
}

export async function supabaseAdminRequest(url, serviceKey, apiPath, init = {}) {
  const headers = new Headers(init.headers || {});
  headers.set('apikey', serviceKey);
  if (!serviceKey.startsWith('sb_secret_')) {
    headers.set('Authorization', `Bearer ${serviceKey}`);
  }
  if (init.body && !headers.has('Content-Type')) {
    headers.set('Content-Type', 'application/json');
  }
  return fetch(`${url}${apiPath}`, { ...init, headers });
}

export async function fetchTableRowsPaginated(url, serviceKey, table, primaryKey) {
  const pageSize = 1000;
  let offset = 0;
  const all = [];

  while (true) {
    const resp = await supabaseAdminRequest(
      url,
      serviceKey,
      `/rest/v1/${table}?select=*&order=${encodeURIComponent(primaryKey)}.asc`,
      {
        method: 'GET',
        headers: {
          Range: `${offset}-${offset + pageSize - 1}`,
          'Range-Unit': 'items'
        }
      }
    );

    if (!resp.ok) {
      const errText = await resp.text().catch(() => '');
      if (
        resp.status === 404 ||
        errText.includes('42P01') ||
        errText.includes('PGRST205') ||
        errText.includes('Could not find the table')
      ) {
        console.warn(`[backup] Skipping unmigrated table "${table}".`);
        return [];
      }
      throw new Error(`Failed to fetch table "${table}": HTTP ${resp.status} ${errText}`);
    }

    const batch = await resp.json();
    if (!Array.isArray(batch) || batch.length === 0) break;
    all.push(...batch);
    if (batch.length < pageSize) break;
    offset += pageSize;
  }

  return all;
}

export async function fetchAuthUsersSummary(url, serviceKey) {
  const users = [];
  let page = 1;
  while (true) {
    const resp = await supabaseAdminRequest(
      url,
      serviceKey,
      `/auth/v1/admin/users?page=${page}&per_page=1000`,
      { method: 'GET' }
    );
    if (!resp.ok) {
      console.warn(`[backup] Could not list auth.users (HTTP ${resp.status}); profiles still backed up.`);
      return users;
    }
    const payload = await resp.json();
    const list = Array.isArray(payload?.users) ? payload.users : [];
    for (const u of list) {
      users.push({
        id: u.id,
        email: u.email || null,
        full_name: u.user_metadata?.full_name || null,
        created_at: u.created_at || null
      });
    }
    if (list.length < 1000) break;
    page++;
  }
  return users.sort((a, b) => String(a.id).localeCompare(String(b.id)));
}

/**
 * Normalizes owner/repo or https://github.com/owner/repo into an authenticated clone URL cleanly.
 */
export function buildGitCloneSpec(repoInput, token = '') {
  const clean = String(repoInput || '').trim().replace(/\.git$/i, '');
  if (!clean) {
    throw new Error('Missing BACKUP_REPO (expected "owner/repo" or HTTPS GitHub URL).');
  }
  let httpsUrl = clean;
  if (!/^https?:\/\//i.test(clean)) {
    httpsUrl = `https://github.com/${clean.replace(/^\/+/, '')}`;
  }
  const urlObj = new URL(httpsUrl);
  if (token) {
    urlObj.username = 'x-access-token';
    urlObj.password = token;
  }
  return {
    authenticatedUrl: `${urlObj.toString()}.git`,
    displayUrl: `${urlObj.origin}${urlObj.pathname}.git`
  };
}

export function sanitizeSecretError(err, secrets = []) {
  let msg = err instanceof Error ? err.message : String(err || 'Unknown error');
  for (const s of secrets) {
    if (s && s.length >= 6) {
      msg = msg.split(s).join('[REDACTED]');
    }
  }
  return msg;
}
