import { useQuery } from '@tanstack/react-query';
import { mergeCityNames, normalizeCity } from '@buttercup/shared';
import { isLiveSupabase, localStore, supabase } from './supabase';

const LIVE_CITY_CACHE_KEY = 'buttercup_live_saved_cities';

function readLiveCityCache(): string[] {
  try {
    const raw = localStorage.getItem(LIVE_CITY_CACHE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

function writeLiveCityCache(city: string): void {
  try {
    const merged = mergeCityNames(readLiveCityCache(), [city]);
    localStorage.setItem(LIVE_CITY_CACHE_KEY, JSON.stringify(merged));
  } catch {
    // Ignore storage quota errors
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
export async function fetchSavedCities(): Promise<string[]> {
  if (!isLiveSupabase) {
    return mergeCityNames(
      localStore.getCities().map((c) => c.name),
      localStore.getArtists().map((a) => a.city),
      localStore.getVenues().map((v) => v.city),
      localStore.getEvents().map(extractEventCity)
    );
  }

  const [citiesRes, artistsRes, venuesRes, eventsRes] = await Promise.all([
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
    readLiveCityCache(),
    savedTableCities,
    artistCities,
    venueCities,
    eventCities
  );
}

/**
 * Automatically normalizes (uppercase) and persists any newly entered city name.
 */
export async function saveCityName(rawCity: string): Promise<string | null> {
  const clean = normalizeCity(rawCity);
  if (!clean) return null;

  if (!isLiveSupabase) {
    localStore.saveCity(clean);
    return clean;
  }

  writeLiveCityCache(clean);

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
    // Cache fallback already saved cleanly
  }

  return clean;
}

/**
 * Shared React Query hook providing saved city names across all Web modules.
 */
export function useSavedCities() {
  return useQuery({
    queryKey: ['cities'],
    queryFn: fetchSavedCities
  });
}
