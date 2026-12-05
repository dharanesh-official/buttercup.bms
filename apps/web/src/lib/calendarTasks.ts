import { CalendarTask, CalendarTaskSchema } from '@buttercup/shared';
import { isLiveSupabase, localStore, supabase } from './supabase';

const FALLBACK_TASKS_KEY = 'buttercup_live_calendar_tasks_fallback';

function isMissingTableError(err: any): boolean {
  const code = String(err?.code || '');
  const msg = String(err?.message || '').toLowerCase();
  return (
    code === '42P01' ||
    code === 'PGRST205' ||
    msg.includes('schema cache') ||
    msg.includes('does not exist')
  );
}

function readFallbackTasks(): CalendarTask[] {
  try {
    const raw = localStorage.getItem(FALLBACK_TASKS_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

function writeFallbackTasks(tasks: CalendarTask[]): void {
  try {
    localStorage.setItem(FALLBACK_TASKS_KEY, JSON.stringify(tasks));
  } catch {
    // Ignore quota errors
  }
}

export async function fetchCalendarTasks(): Promise<CalendarTask[]> {
  if (!isLiveSupabase) {
    return localStore.getCalendarTasks();
  }

  const { data, error } = await supabase
    .from('calendar_tasks')
    .select('*')
    .order('task_date', { ascending: true })
    .order('created_at', { ascending: true });

  if (error) {
    if (isMissingTableError(error)) {
      return readFallbackTasks();
    }
    throw error;
  }

  const dbTasks = (data || []) as CalendarTask[];
  const fallback = readFallbackTasks();
  if (fallback.length === 0) return dbTasks;
  return [...dbTasks, ...fallback];
}

export async function createCalendarTask(input: { task_date: string; description: string }): Promise<CalendarTask> {
  const validated = CalendarTaskSchema.parse(input);

  if (!isLiveSupabase) {
    return localStore.saveCalendarTask(validated);
  }

  const { data, error } = await supabase
    .from('calendar_tasks')
    .insert([validated])
    .select('*')
    .single();

  if (error) {
    if (isMissingTableError(error)) {
      const fallbackTask: CalendarTask = {
        id: 'ct_local_' + Date.now(),
        task_date: validated.task_date,
        description: validated.description,
        created_at: new Date().toISOString(),
        updated_at: new Date().toISOString()
      };
      writeFallbackTasks([...readFallbackTasks(), fallbackTask]);
      return fallbackTask;
    }
    throw error;
  }

  return data as CalendarTask;
}

export async function deleteCalendarTask(id: string): Promise<void> {
  if (!isLiveSupabase) {
    localStore.deleteCalendarTask(id);
    return;
  }

  if (id.startsWith('ct_local_')) {
    writeFallbackTasks(readFallbackTasks().filter((t) => t.id !== id));
    return;
  }

  const { error } = await supabase.from('calendar_tasks').delete().eq('id', id);
  if (error && !isMissingTableError(error)) {
    throw error;
  }
}
