import { QueryClient } from '@tanstack/react-query';
import { supabase, isLiveSupabase } from './supabase';

/**
 * Initializes continuous real-time WebSocket synchronization with Supabase on the web.
 * Listens to all PostgreSQL changes and instantly triggers cache invalidation.
 */
export function setupRealtimeSync(queryClient: QueryClient) {
  if (!isLiveSupabase) {
    return () => {};
  }

  const channel = supabase
    .channel('buttercup-web-sync')
    .on(
      'postgres_changes',
      {
        event: '*',
        schema: 'public'
      },
      (payload) => {
        console.log('[Web Realtime Sync] Table changed:', payload.table, payload.eventType);
        // Instantly invalidate queries so all views refresh immediately
        queryClient.invalidateQueries();
      }
    )
    .subscribe((status, err) => {
      if (status === 'SUBSCRIBED') {
        console.log('[Web Realtime Sync] Subscribed to Supabase PostgreSQL changes');
      }
      if (err) {
        console.warn('[Web Realtime Sync] Subscription warning:', err);
      }
    });

  return () => {
    supabase.removeChannel(channel);
  };
}
