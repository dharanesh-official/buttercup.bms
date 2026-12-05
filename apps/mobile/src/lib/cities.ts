import { useQuery } from '@tanstack/react-query';
import * as FileSystem from 'expo-file-system';
import { mergeCityNames, normalizeCity } from '@buttercup/shared';
import { isLiveSupabase, supabase } from './supabase';
import { mobileStore } from './mobileStore';

const LIVE_CITY_CACHE_FILE = FileSystem.documentDirectory
  ? `${FileSystem.documentDirectory}buttercup_saved_cities.json`
  : null;

let memoryCityCache: string[] = [];

async function readLiveCityCache(): Promise<string[]> {
  if (!LIVE_CITY_CACHE_FILE) return memoryCityCache;
  try {
    const info = await FileSystem.getInfoAsync(LIVE_CITY_CACHE_FILE);
    if (!info.exists) return memoryCityCache;
    const raw = await FileSystem.readAsStringAsync(LIVE_CITY_CACHE_FILE);
    const parsed = JSON.parse(raw);
    if (Array.isArray(parsed)) {
      memoryCityCache = mergeCityNames(memoryCityCache, parsed);
    }
  } catch {
    // Fallback to in-memory cache
  }
  return memoryCityCache;
}

async function writeLiveCityCache(city: string): Promise<void> {
  memoryCityCache = mergeCityNames(memoryCityCache, [city]);
  if (!LIVE_CITY_CACHE_FILE) return;
  try {
    await FileSystem.writeAsStringAsync(LIVE_CITY_CACHE_FILE, JSON.stringify(memoryCityCache));
  } catch {
    // Ignore file system errors
  }
}

function extractEventCity(row: { city?: string | null; location?: string | null; event_type?: string | null }): string {
  if (row.city) return row.city;
  if (row.event_type !== 'TICKETED' && row.location) {
    return row.location.includes(',') ? row.location.split(',').pop() || '' : row.location;
  }
  return '';
}

/**
 * Fetches all saved & used uppercase city names across Cities, Artists, Venues, and Events.
 */
export async function fetchMobileSavedCities(): Promise<string[]> {
  if (!isLiveSupabase) {
    return mergeCityNames(
      mobileStore.getCities().map((c) => c.name),
      mobileStore.getArtists().map((a) => a.city),
      mobileStore.getVenues().map((v) => v.city),
      mobileStore.getEvents().map(extractEventCity)
    );
  }

  const [cachedCities, citiesRes, artistsRes, venuesRes, eventsRes] = await Promise.all([
    readLiveCityCache(),
    supabase.from('cities').select('name').order('name', { ascending: true }),
    supabase.from('artists').select('city'),
    supabase.from('venues').select('city'),
    supabase.from('events').select('city, location, event_type')
  ]);

  const savedTableCities = !citiesRes.error ? (citiesRes.data || []).map((r: any) => r.name) : [];
  const artistCities = !artistsRes.error ? (artistsRes.data || []).map((r: any) => r.city) : [];
  const venueCities = !venuesRes.error ? (venuesRes.data || []).map((r: any) => r.city) : [];
  const eventCities = !eventsRes.error ? (eventsRes.data || []).map(extractEventCity) : [];

  return mergeCityNames(
    cachedCities,
    savedTableCities,
    artistCities,
    venueCities,
    eventCities
  );
}

/**
 * Automatically normalizes (uppercase) and persists any newly entered city name.
 */
export async function saveMobileCityName(rawCity: string): Promise<string | null> {
  const clean = normalizeCity(rawCity);
  if (!clean) return null;

  if (!isLiveSupabase) {
    mobileStore.saveCity(clean);
    return clean;
  }

  await writeLiveCityCache(clean);

  try {
    const { error } = await supabase
      .from('cities')
      .upsert([{ name: clean }], { onConflict: 'name' });

    if (error) {
      const msg = String(error.message || '').toLowerCase();
      const isMissingTable =
        error.code === '42P01' ||
        error.code === 'PGRST205' ||
        msg.includes('schema cache') ||
        msg.includes('does not exist');
      if (!isMissingTable && !msg.includes('duplicate')) {
        console.warn('Note on saving city name:', error.message);
      }
    }
  } catch {
    // Local cache fallback already saved cleanly
  }

  return clean;
}

/**
 * Shared React Query hook providing saved city names across all Mobile screens.
 */
export function useMobileSavedCities() {
  return useQuery({
    queryKey: ['mobile-cities'],
    queryFn: fetchMobileSavedCities
  });
}
