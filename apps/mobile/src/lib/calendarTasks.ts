import * as FileSystem from 'expo-file-system';
import { CalendarTask, CalendarTaskSchema } from '@buttercup/shared';
import { isLiveSupabase, supabase } from './supabase';
import { mobileStore } from './mobileStore';

const FALLBACK_TASKS_FILE = FileSystem.documentDirectory
  ? `${FileSystem.documentDirectory}buttercup_calendar_tasks.json`
  : null;

let memoryFallbackTasks: CalendarTask[] = [];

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

async function readFallbackTasks(): Promise<CalendarTask[]> {
  if (!FALLBACK_TASKS_FILE) return memoryFallbackTasks;
  try {
    const info = await FileSystem.getInfoAsync(FALLBACK_TASKS_FILE);
    if (!info.exists) return memoryFallbackTasks;
    const raw = await FileSystem.readAsStringAsync(FALLBACK_TASKS_FILE);
    const parsed = JSON.parse(raw);
    if (Array.isArray(parsed)) {
      memoryFallbackTasks = parsed;
    }
  } catch {
    // Fallback to in-memory cache
  }
  return memoryFallbackTasks;
}

async function writeFallbackTasks(tasks: CalendarTask[]): Promise<void> {
  memoryFallbackTasks = tasks;
  if (!FALLBACK_TASKS_FILE) return;
  try {
    await FileSystem.writeAsStringAsync(FALLBACK_TASKS_FILE, JSON.stringify(tasks));
  } catch {
    // Ignore file write errors
  }
}

export async function fetchMobileCalendarTasks(): Promise<CalendarTask[]> {
  if (!isLiveSupabase) {
    return mobileStore.getCalendarTasks();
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
  const fallback = await readFallbackTasks();
  if (fallback.length === 0) return dbTasks;
  return [...dbTasks, ...fallback];
}

export async function createMobileCalendarTask(input: {
  task_date: string;
  description: string;
}): Promise<CalendarTask> {
  const validated = CalendarTaskSchema.parse(input);

  if (!isLiveSupabase) {
    return mobileStore.saveCalendarTask(validated);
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
      const existing = await readFallbackTasks();
      await writeFallbackTasks([...existing, fallbackTask]);
      return fallbackTask;
    }
    throw error;
  }

  return data as CalendarTask;
}

export async function deleteMobileCalendarTask(id: string): Promise<void> {
  if (!isLiveSupabase) {
    mobileStore.deleteCalendarTask(id);
    return;
  }

  if (id.startsWith('ct_local_')) {
    const existing = await readFallbackTasks();
    await writeFallbackTasks(existing.filter((t) => t.id !== id));
    return;
  }

  const { error } = await supabase.from('calendar_tasks').delete().eq('id', id);
  if (error && !isMissingTableError(error)) {
    throw error;
  }
}
