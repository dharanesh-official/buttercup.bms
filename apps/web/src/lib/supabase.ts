import { createClient } from '@supabase/supabase-js';
import { isLiveSupabase, localStore } from './localStore';

function cleanEnvValue(raw: unknown): string {
  return String(raw || '')
    .trim()
    .replace(/^['"]+|['"]+$/g, '')
    .replace(/\/+$/, '');
}

const supabaseUrl = isLiveSupabase
  ? cleanEnvValue(import.meta.env.VITE_SUPABASE_URL)
  : 'https://offline.buttercup.invalid';
const supabaseAnonKey = isLiveSupabase
  ? cleanEnvValue(import.meta.env.VITE_SUPABASE_ANON_KEY)
  : 'offline-anon-key';

const offlineFetchGuard: typeof fetch = async () =>
  new Response(
    JSON.stringify({ message: 'Live database connection is not configured.' }),
    { status: 503, headers: { 'Content-Type': 'application/json' } }
  );

export const supabase = createClient(
  supabaseUrl,
  supabaseAnonKey,
  isLiveSupabase
    ? undefined
    : {
        auth: {
          persistSession: false,
          autoRefreshToken: false,
          detectSessionInUrl: false
        },
        global: {
          fetch: offlineFetchGuard
        }
      }
);

export { isLiveSupabase, localStore };

/**
 * Audit log helper: Records safe actions to public.activity_logs
 */
export async function logUserActivity(
  actionType: 'CREATE' | 'UPDATE' | 'DELETE' | 'LOGIN' | 'LOGOUT',
  moduleName: string,
  recordId?: string | null,
  details?: Record<string, unknown> | null
) {
  if (!isLiveSupabase) {
    return;
  }
  try {
    const { data: { user } } = await supabase.auth.getUser();
    if (!user) return;

    await supabase.from('activity_logs').insert([
      {
        user_id: user.id,
        user_email: user.email,
        action_type: actionType,
        module_name: moduleName,
        record_id: recordId || null,
        details: details || null
      }
    ]);
  } catch {
    // Non-blocking audit trail write
  }
}

