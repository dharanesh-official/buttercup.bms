import { createClient } from '@supabase/supabase-js';
import * as FileSystem from 'expo-file-system';

function cleanEnvValue(raw: unknown): string {
  return String(raw || '')
    .trim()
    .replace(/^['"]+|['"]+$/g, '');
}

function isValidSupabaseUrl(url: string): boolean {
  if (!url) return false;
  const lower = url.toLowerCase();
  if (lower.includes('placeholder') || lower.includes('your-project') || lower.includes('demo')) {
    return false;
  }
  try {
    const parsed = new URL(url);
    return parsed.protocol === 'https:' || parsed.hostname === 'localhost' || parsed.hostname === '127.0.0.1';
  } catch {
    return false;
  }
}

const rawMobileUrl = cleanEnvValue(process.env.EXPO_PUBLIC_SUPABASE_URL).replace(/\/+$/, '');
const rawMobileAnonKey = cleanEnvValue(process.env.EXPO_PUBLIC_SUPABASE_ANON_KEY);

export const isLiveSupabase = Boolean(
  isValidSupabaseUrl(rawMobileUrl) &&
  rawMobileAnonKey.length >= 20 &&
  !rawMobileAnonKey.toLowerCase().includes('placeholder') &&
  !rawMobileAnonKey.toLowerCase().includes('your-anon-key')
);

const supabaseUrl = isLiveSupabase ? rawMobileUrl : 'https://offline.buttercup.invalid';
const supabaseAnonKey = isLiveSupabase ? rawMobileAnonKey : 'offline-anon-key';

const offlineFetchGuard: typeof fetch = async () =>
  new Response(
    JSON.stringify({ message: 'Live database connection is not configured.' }),
    { status: 503, headers: { 'Content-Type': 'application/json' } }
  );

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
    autoRefreshToken: isLiveSupabase,
    persistSession: isLiveSupabase,
    detectSessionInUrl: false
  },
  ...(isLiveSupabase ? {} : { global: { fetch: offlineFetchGuard } })
});
