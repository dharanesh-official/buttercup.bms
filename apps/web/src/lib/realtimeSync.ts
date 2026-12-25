import { QueryClient } from '@tanstack/react-query';
import { supabase, isLiveSupabase } from './supabase';

/**
 * Initializes continuous real-time WebSocket synchronization with Supabase on the web.
 * Only starts for authenticated sessions and avoids printing schema/endpoint details to Console.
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
