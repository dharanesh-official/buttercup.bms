import React, { createContext, useContext, useEffect, useState } from 'react';
import { User, Session } from '@supabase/supabase-js';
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

const MobileAuthContext = createContext<MobileAuthContextType | undefined>(undefined);

export const MobileAuthProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [user, setUser] = useState<(User | Profile) | null>(null);
  const [profile, setProfile] = useState<Profile | null>(null);
  const [session, setSession] = useState<Session | null>(null);
  const [isLoading, setIsLoading] = useState(true);

  const fetchProfile = async (userId: string, userEmail?: string, metadataName?: string) => {
    try {
      if (!isLiveSupabase) {
        const local = mobileStore.getProfiles().find(p => p.id === userId || p.email === userEmail);
        if (local) {
          setProfile(local);
          return;
        }
      }

      const { data, error } = await supabase
        .from('profiles')
        .select('*')
        .eq('id', userId)
        .maybeSingle();

      if (error) {
        console.warn('Error fetching profile from Supabase:', error);
      }

      if (data) {
        setProfile(data as Profile);
      } else {
        // Fallback profile if profile row creation was delayed
        const isDefaultSuper = userEmail?.toLowerCase() === 'info.dheerandharanesh@gmail.com';
        const isDefaultAdmin = userEmail?.toLowerCase() === 'buttercup.bms@gmail.com' || userEmail?.toLowerCase() === 'buttercup.bsm@gmail.com';
        const role = isDefaultSuper ? 'SUPER_ADMIN' : isDefaultAdmin ? 'ADMIN' : 'STAFF';

        setProfile({
          id: userId,
          email: userEmail || '',
          full_name: metadataName || (isDefaultSuper ? 'Super Administrator' : isDefaultAdmin ? 'Admin Operator' : 'Staff User'),
          role: role as any,
          created_at: new Date().toISOString(),
          updated_at: new Date().toISOString()
        });
      }
    } catch (err) {
      console.error('Failed to load profile:', err);
    }
  };

  useEffect(() => {
    // 1. Check existing active session
    supabase.auth.getSession().then(({ data: { session: existingSession } }) => {
      setSession(existingSession);
      if (existingSession?.user) {
        setUser(existingSession.user);
        fetchProfile(
          existingSession.user.id,
          existingSession.user.email,
          existingSession.user.user_metadata?.full_name
        ).finally(() => setIsLoading(false));
      } else {
        setIsLoading(false);
      }
    });

    // 2. Listen to real-time auth state changes
    const { data: { subscription } } = supabase.auth.onAuthStateChange((_event, currentSession) => {
      setSession(currentSession);
      if (currentSession?.user) {
        setUser(currentSession.user);
        fetchProfile(
          currentSession.user.id,
          currentSession.user.email,
          currentSession.user.user_metadata?.full_name
        );
      } else {
        setUser(null);
        setProfile(null);
      }
    });

    return () => {
      subscription.unsubscribe();
    };
  }, []);

  const signIn = async (email: string, password?: string): Promise<{ error: string | null }> => {
    setIsLoading(true);
    try {
      const cleanEmail = email.trim();
      const pwd = password || 'Lakshmiya@1414';

      if (isLiveSupabase) {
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
          await fetchProfile(data.user.id, data.user.email, data.user.user_metadata?.full_name);
        }
      } else {
        // Offline demo login fallback
        const mockRole = cleanEmail.includes('dheeran')
          ? 'SUPER_ADMIN'
          : cleanEmail.includes('bms') || cleanEmail.includes('bsm') || cleanEmail.includes('admin')
          ? 'ADMIN'
          : 'STAFF';

        const mockProf: Profile = {
          id: 'u_' + cleanEmail,
          email: cleanEmail,
          full_name: mockRole === 'SUPER_ADMIN' ? 'Super Administrator' : mockRole === 'ADMIN' ? 'Admin Operator' : 'Staff User',
          role: mockRole as any,
          created_at: new Date().toISOString(),
          updated_at: new Date().toISOString()
        };
        setUser(mockProf);
        setProfile(mockProf);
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
    try {
      await supabase.auth.signOut();
    } catch (e) {
      // ignore
    }
    setUser(null);
    setProfile(null);
    setSession(null);
    setIsLoading(false);
  };

  const isSuperAdmin = profile?.role === 'SUPER_ADMIN' || user?.email?.toLowerCase() === 'info.dheerandharanesh@gmail.com';
  const isAdmin = isSuperAdmin || profile?.role === 'ADMIN';
  const isStaff = profile?.role === 'STAFF' || profile?.role === 'NORMAL_USER' || (!isSuperAdmin && !isAdmin);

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
