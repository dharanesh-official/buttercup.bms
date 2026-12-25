import { QueryClient } from '@tanstack/react-query';
import { supabase, isLiveSupabase } from './supabase';

/**
 * Initializes continuous two-way real-time WebSocket synchronization with Supabase.
 * Any INSERT, UPDATE, or DELETE on any table in the public schema immediately
 * invalidates React Query caches, re-rendering UI on both Mobile and Web in real-time.
 */
export function setupRealtimeSync(queryClient: QueryClient) {
  if (!isLiveSupabase) {
    return () => {};
  }

  const channel = supabase
    .channel('buttercup-mobile-sync')
    .on(
      'postgres_changes',
      {
        event: '*',
        schema: 'public'
      },
      () => {
        // Instantly invalidate queries so all views refresh immediately
        queryClient.invalidateQueries();
      }
    )
    .subscribe((status) => {
      if (status === 'CHANNEL_ERROR' || status === 'TIMED_OUT') {
        supabase.removeChannel(channel);
      }
    });

  return () => {
    supabase.removeChannel(channel);
  };
}
