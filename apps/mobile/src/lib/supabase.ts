import { createClient } from '@supabase/supabase-js';
import * as FileSystem from 'expo-file-system';

const supabaseUrl = process.env.EXPO_PUBLIC_SUPABASE_URL || 'https://placeholder.supabase.co';
const supabaseAnonKey = process.env.EXPO_PUBLIC_SUPABASE_ANON_KEY || 'placeholder-anon-key';

const AUTH_STORAGE_FILE = FileSystem.documentDirectory
  ? `${FileSystem.documentDirectory}buttercup_supabase_auth.json`
  : null;

let memoryStore: Record<string, string> = {};
let hydrated = false;
let writeChain: Promise<void> = Promise.resolve();

async function ensureHydrated(): Promise<void> {
  if (hydrated) return;
  hydrated = true;
  if (!AUTH_STORAGE_FILE) return;
  try {
    const info = await FileSystem.getInfoAsync(AUTH_STORAGE_FILE);
    if (info.exists) {
      const raw = await FileSystem.readAsStringAsync(AUTH_STORAGE_FILE);
      const parsed = JSON.parse(raw);
      if (parsed && typeof parsed === 'object') {
        memoryStore = parsed;
      }
    }
  } catch {
    // Keep empty memoryStore fallback if read fails
  }
}

function persistToDisk(): Promise<void> {
  if (!AUTH_STORAGE_FILE) return Promise.resolve();
  writeChain = writeChain.then(async () => {
    try {
      await FileSystem.writeAsStringAsync(AUTH_STORAGE_FILE, JSON.stringify(memoryStore));
    } catch {
      // Ignore storage write errors
    }
  });
  return writeChain;
}

/**
 * Persistent auth storage adapter so Mobile users remain logged in across app restarts
 * and long idle periods until they explicitly log out.
 */
const mobileAuthStorage = {
  getItem: async (key: string): Promise<string | null> => {
    await ensureHydrated();
    return Object.prototype.hasOwnProperty.call(memoryStore, key) ? memoryStore[key] : null;
  },
  setItem: async (key: string, value: string): Promise<void> => {
    await ensureHydrated();
    memoryStore[key] = value;
    await persistToDisk();
  },
  removeItem: async (key: string): Promise<void> => {
    await ensureHydrated();
    delete memoryStore[key];
    await persistToDisk();
  }
};

export const supabase = createClient(supabaseUrl, supabaseAnonKey, {
  auth: {
    storage: mobileAuthStorage,
    autoRefreshToken: true,
    persistSession: true,
    detectSessionInUrl: false
  }
});

export const isLiveSupabase = Boolean(
  process.env.EXPO_PUBLIC_SUPABASE_URL &&
  !process.env.EXPO_PUBLIC_SUPABASE_URL.includes('placeholder')
);
