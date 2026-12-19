import React, { createContext, useContext, useEffect, useRef, useState } from 'react';
import { AppState, AppStateStatus } from 'react-native';
import { User, Session } from '@supabase/supabase-js';
import * as FileSystem from 'expo-file-system';
import { supabase, isLiveSupabase } from '../lib/supabase';
import { mobileStore } from '../lib/mobileStore';
import { Profile } from '@buttercup/shared';

interface MobileAuthContextType {
  user: (User | Profile) | null;
  profile: Profile | null;
  session: Session | null;
  isLoading: boolean;
  isSuperAdmin: boolean;
  isAdmin: boolean;
  isStaff: boolean;
  signIn: (email: string, password?: string) => Promise<{ error: string | null }>;
  signOut: () => Promise<void>;
}

const PERSISTED_USER_FILE = FileSystem.documentDirectory
  ? `${FileSystem.documentDirectory}buttercup_mobile_user_session.json`
  : null;

interface PersistedMobileSession {
  user: User | Profile;
  profile: Profile;
}

async function readPersistedUser(): Promise<PersistedMobileSession | null> {
  if (!PERSISTED_USER_FILE) return null;
  try {
    const info = await FileSystem.getInfoAsync(PERSISTED_USER_FILE);
    if (!info.exists) return null;
    const raw = await FileSystem.readAsStringAsync(PERSISTED_USER_FILE);
    const parsed = JSON.parse(raw);
    if (parsed && parsed.user && parsed.profile) {
      return parsed as PersistedMobileSession;
    }
  } catch {
    // Ignore corrupt file
  }
  return null;
}

async function writePersistedUser(payload: PersistedMobileSession): Promise<void> {
  if (!PERSISTED_USER_FILE) return;
  try {
    await FileSystem.writeAsStringAsync(PERSISTED_USER_FILE, JSON.stringify(payload));
  } catch {
    // Ignore storage errors
  }
}

async function clearPersistedUser(): Promise<void> {
  if (!PERSISTED_USER_FILE) return;
  try {
    const info = await FileSystem.getInfoAsync(PERSISTED_USER_FILE);
    if (info.exists) {
      await FileSystem.deleteAsync(PERSISTED_USER_FILE, { idempotent: true });
    }
  } catch {
    // Ignore storage errors
  }
}

const MobileAuthContext = createContext<MobileAuthContextType | undefined>(undefined);

export const MobileAuthProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [user, setUser] = useState<(User | Profile) | null>(null);
  const [profile, setProfile] = useState<Profile | null>(null);
  const [session, setSession] = useState<Session | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const manualSignOutRef = useRef(false);

  const normalizeRole = (rawRole?: string | null): Profile['role'] => {
    const upper = String(rawRole || '').trim().toUpperCase();
    if (upper === 'SUPER_ADMIN') return 'SUPER_ADMIN';
    if (upper === 'ADMIN') return 'ADMIN';
    return 'STAFF';
  };

  const resolveRoleViaServerRpc = async (): Promise<Profile['role']> => {
    try {
      const [{ data: isSuper }, { data: isAdm }] = await Promise.all([
        supabase.rpc('is_super_admin'),
        supabase.rpc('is_admin')
      ]);
      if (isSuper === true) return 'SUPER_ADMIN';
      if (isAdm === true) return 'ADMIN';
    } catch (rpcErr) {
      console.warn('Error checking role via server RPC:', rpcErr);
    }
    return 'STAFF';
  };

  const buildFallbackProfile = (
    userId: string,
    userEmail?: string,
    metadataName?: string,
    role: Profile['role'] = 'STAFF'
  ): Profile => {
    return {
      id: userId,
      email: userEmail || '',
      full_name: metadataName || userEmail?.split('@')[0] || 'Staff User',
      role,
      created_at: new Date().toISOString(),
      updated_at: new Date().toISOString()
    };
  };

  const fetchProfile = async (
    authUser: User,
    userEmail?: string,
    metadataName?: string
  ): Promise<Profile> => {
    try {
      if (!isLiveSupabase) {
        const local = mobileStore
          .getProfiles()
          .find((p) => p.id === authUser.id || p.email === userEmail);
        if (local) {
          setProfile(local);
          await writePersistedUser({ user: authUser, profile: local });
          return local;
        }
      }

      const { data, error } = await supabase
        .from('profiles')
        .select('*')
        .eq('id', authUser.id)
        .maybeSingle();

      if (error) {
        console.warn('Error fetching profile from Supabase:', error);
      }

      let resolvedProfile: Profile;
      if (data && !error) {
        const typed = data as Profile;
        resolvedProfile = {
          ...typed,
          role: normalizeRole(typed.role)
        };
      } else {
        const rpcRole = isLiveSupabase ? await resolveRoleViaServerRpc() : 'STAFF';
        resolvedProfile = buildFallbackProfile(authUser.id, userEmail, metadataName, rpcRole);
      }

      setProfile(resolvedProfile);
      await writePersistedUser({ user: authUser, profile: resolvedProfile });
      return resolvedProfile;
    } catch (err) {
      console.error('Failed to load profile:', err);
      const rpcRole = isLiveSupabase ? await resolveRoleViaServerRpc() : 'STAFF';
      const fallback = buildFallbackProfile(authUser.id, userEmail, metadataName, rpcRole);
      setProfile(fallback);
      await writePersistedUser({ user: authUser, profile: fallback });
      return fallback;
    }
  };

  useEffect(() => {
    let mounted = true;

    const initializeSession = async () => {
      try {
        // 1. Restore existing persistent Supabase session if present
        const {
          data: { session: existingSession }
        } = await supabase.auth.getSession();

        if (!mounted) return;

        if (existingSession?.user) {
          setSession(existingSession);
          setUser(existingSession.user);
          await fetchProfile(
            existingSession.user,
            existingSession.user.email,
            existingSession.user.user_metadata?.full_name
          );
          if (mounted) setIsLoading(false);
          return;
        }

        // 2. Fallback to persisted user session so Mobile users stay logged in
        // regardless of inactivity or app restarts until they manually log out.
        const saved = await readPersistedUser();
        if (saved && mounted) {
          setUser(saved.user);
          setProfile(saved.profile);
        }
      } finally {
        if (mounted) setIsLoading(false);
      }
    };

    initializeSession();

    // Keep Supabase token refreshed seamlessly while app is active; never force auto-logout
    if (isLiveSupabase) {
      supabase.auth.startAutoRefresh();
    }

    const appStateSub = AppState.addEventListener('change', (nextState: AppStateStatus) => {
      if (!isLiveSupabase) return;
      if (nextState === 'active') {
        supabase.auth.startAutoRefresh();
      } else {
        supabase.auth.stopAutoRefresh();
      }
    });

    // Listen to auth state changes, ignoring passive sign-out unless manually triggered
    const {
      data: { subscription }
    } = supabase.auth.onAuthStateChange((event, currentSession) => {
      if (!mounted) return;

      if (currentSession?.user) {
        manualSignOutRef.current = false;
        setSession(currentSession);
        setUser(currentSession.user);
        fetchProfile(
          currentSession.user,
          currentSession.user.email,
          currentSession.user.user_metadata?.full_name
        );
      } else if (event === 'SIGNED_OUT' && manualSignOutRef.current) {
        setSession(null);
        setUser(null);
        setProfile(null);
      }
    });

    return () => {
      mounted = false;
      appStateSub.remove();
      subscription.unsubscribe();
      if (isLiveSupabase) {
        supabase.auth.stopAutoRefresh();
      }
    };
  }, []);

  const signIn = async (email: string, password?: string): Promise<{ error: string | null }> => {
    setIsLoading(true);
    manualSignOutRef.current = false;
    try {
      const cleanEmail = email.trim();
      const pwd = (password || '').trim();

      if (isLiveSupabase) {
        if (!pwd) {
          setIsLoading(false);
          return { error: 'Please enter both email and password.' };
        }
        const { data, error } = await supabase.auth.signInWithPassword({
          email: cleanEmail,
          password: pwd
        });

        if (error) {
          setIsLoading(false);
          return { error: error.message };
        }

        if (data.user) {
          setUser(data.user);
          setSession(data.session);
          await fetchProfile(data.user, data.user.email, data.user.user_metadata?.full_name);
        }
      } else {
        const mockRole = cleanEmail.includes('dheeran')
          ? 'SUPER_ADMIN'
          : cleanEmail.includes('bms') || cleanEmail.includes('bsm') || cleanEmail.includes('admin')
            ? 'ADMIN'
            : 'STAFF';

        const mockProf: Profile = {
          id: 'u_' + cleanEmail,
          email: cleanEmail,
          full_name:
            mockRole === 'SUPER_ADMIN'
              ? 'Super Administrator'
              : mockRole === 'ADMIN'
                ? 'Admin Operator'
                : 'Staff User',
          role: mockRole as any,
          created_at: new Date().toISOString(),
          updated_at: new Date().toISOString()
        };
        setUser(mockProf);
        setProfile(mockProf);
        await writePersistedUser({ user: mockProf, profile: mockProf });
      }

      setIsLoading(false);
      return { error: null };
    } catch (err: any) {
      setIsLoading(false);
      return { error: err.message || 'An unexpected error occurred during sign in.' };
    }
  };

  const signOut = async () => {
    setIsLoading(true);
    manualSignOutRef.current = true;
    await clearPersistedUser();
    try {
      await supabase.auth.signOut();
    } catch {
      // Ignore network errors during manual sign out
    }
    setUser(null);
    setProfile(null);
    setSession(null);
    setIsLoading(false);
  };

  const normalizedRole = normalizeRole(profile?.role);
  const isSuperAdmin = normalizedRole === 'SUPER_ADMIN';
  const isAdmin = isSuperAdmin || normalizedRole === 'ADMIN';
  const isStaff = !isSuperAdmin && !isAdmin;

  return (
    <MobileAuthContext.Provider
      value={{
        user,
        profile,
        session,
        isLoading,
        isSuperAdmin,
        isAdmin,
        isStaff,
        signIn,
        signOut
      }}
    >
      {children}
    </MobileAuthContext.Provider>
  );
};

export const useMobileAuth = () => {
  const ctx = useContext(MobileAuthContext);
  if (!ctx) throw new Error('useMobileAuth must be used within MobileAuthProvider');
  return ctx;
};
