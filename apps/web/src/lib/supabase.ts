import { createClient } from '@supabase/supabase-js';
import { isLiveSupabase, localStore } from './localStore';

const supabaseUrl = import.meta.env.VITE_SUPABASE_URL || 'https://placeholder.supabase.co';
const supabaseAnonKey = import.meta.env.VITE_SUPABASE_ANON_KEY || 'placeholder-anon-key';

export const supabase = createClient(supabaseUrl, supabaseAnonKey);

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
    console.log(`[Audit Log] ${actionType} on ${moduleName}`, { recordId, details });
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
  } catch (err) {
    console.error('Failed to write activity log:', err);
  }
}

