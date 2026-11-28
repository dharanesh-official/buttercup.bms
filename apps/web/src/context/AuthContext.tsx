import React, { createContext, useContext, useEffect, useState } from 'react';
import { User, Session } from '@supabase/supabase-js';
import { supabase, logUserActivity } from '../lib/supabase';
import { Profile } from '@buttercup/shared';

interface AuthContextType {
  user: User | null;
  profile: Profile | null;
  session: Session | null;
  isLoading: boolean;
  isSuperAdmin: boolean;
  isAdmin: boolean;
  isStaff: boolean;
  signOut: () => Promise<void>;
  refreshProfile: () => Promise<void>;
  loginDemoUser: (role?: 'SUPER_ADMIN' | 'ADMIN' | 'STAFF') => void;
}

const AuthContext = createContext<AuthContextType | undefined>(undefined);

export const AuthProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [user, setUser] = useState<User | null>(null);
  const [session, setSession] = useState<Session | null>(null);
  const [profile, setProfile] = useState<Profile | null>(null);
  const [isLoading, setIsLoading] = useState(true);

  // Check if offline/demo session was saved locally
  useEffect(() => {
    const savedDemo = localStorage.getItem('buttercup_demo_profile');
    if (savedDemo) {
      try {
        const parsedProfile = JSON.parse(savedDemo) as Profile;
        setProfile(parsedProfile);
        setUser({
          id: parsedProfile.id,
          email: parsedProfile.email,
          app_metadata: {},
          user_metadata: { full_name: parsedProfile.full_name },
          aud: 'authenticated',
          created_at: parsedProfile.created_at
        } as unknown as User);
        setIsLoading(false);
        return;
      } catch (e) {
        localStorage.removeItem('buttercup_demo_profile');
      }
    }

    supabase.auth.getSession().then(({ data: { session } }) => {
      setSession(session);
      setUser(session?.user ?? null);
      if (session?.user) {
        fetchProfile(session.user.id).finally(() => setIsLoading(false));
      } else {
        setIsLoading(false);
      }
    });

    const { data: { subscription } } = supabase.auth.onAuthStateChange((_event, session) => {
      setSession(session);
      setUser(session?.user ?? null);
      if (session?.user) {
        fetchProfile(session.user.id).finally(() => setIsLoading(false));
      } else if (!localStorage.getItem('buttercup_demo_profile')) {
        setProfile(null);
        setIsLoading(false);
      }
    });

    return () => {
      subscription.unsubscribe();
    };
  }, []);

  // Session Inactivity Auto-Logout Security Guard (30 minutes)
  useEffect(() => {
    if (!user) return;

    const INACTIVITY_TIMEOUT_MS = 30 * 60 * 1000;
    let timeoutId: NodeJS.Timeout;

    const resetTimer = () => {
      clearTimeout(timeoutId);
      timeoutId = setTimeout(() => {
        sessionStorage.setItem(
          'buttercup_session_expired',
          'Your session expired due to inactivity. Please sign in again.'
        );
        signOut();
      }, INACTIVITY_TIMEOUT_MS);
    };

    const events = ['mousedown', 'mousemove', 'keydown', 'scroll', 'touchstart'];
    events.forEach((evt) => window.addEventListener(evt, resetTimer, { passive: true }));
    resetTimer();

    return () => {
      clearTimeout(timeoutId);
      events.forEach((evt) => window.removeEventListener(evt, resetTimer));
    };
  }, [user]);

  const fetchProfile = async (userId: string) => {
    try {
      const { data, error } = await supabase
        .from('profiles')
        .select('*')
        .eq('id', userId)
        .single();

      if (error) {
        setProfile({
          id: userId,
          email: user?.email || '',
          full_name: user?.user_metadata?.full_name || 'Authorized User',
          role: 'ADMIN',
          created_at: new Date().toISOString(),
          updated_at: new Date().toISOString()
        });
      } else {
        setProfile(data as Profile);
      }
    } catch (err) {
      console.error('Error fetching profile:', err);
    }
  };

  const loginDemoUser = (role: 'SUPER_ADMIN' | 'ADMIN' | 'STAFF' = 'SUPER_ADMIN') => {
    let email = 'info.dheerandharanesh@gmail.com';
    let full_name = 'Super Administrator';
    if (role === 'ADMIN') {
      email = 'buttercup.bsm@gmail.com';
      full_name = 'Admin Operator';
    } else if (role === 'STAFF') {
      email = 'staff@buttercupevents.com';
      full_name = 'Event Coordinator';
    }

    const demoProf: Profile = {
      id: role === 'SUPER_ADMIN' ? '00000000-0000-0000-0000-000000000001' : (role === 'ADMIN' ? '00000000-0000-0000-0000-000000000002' : '00000000-0000-0000-0000-000000000003'),
      email,
      full_name,
      role,
      created_at: new Date().toISOString(),
      updated_at: new Date().toISOString()
    };
    localStorage.setItem('buttercup_demo_profile', JSON.stringify(demoProf));
    setProfile(demoProf);
    setUser({
      id: demoProf.id,
      email: demoProf.email,
      app_metadata: {},
      user_metadata: { full_name: demoProf.full_name },
      aud: 'authenticated',
      created_at: demoProf.created_at
    } as unknown as User);
  };

  const refreshProfile = async () => {
    if (user) {
      await fetchProfile(user.id);
    }
  };

  const signOut = async () => {
    localStorage.removeItem('buttercup_demo_profile');
    try {
      await logUserActivity('LOGOUT', 'AUTH', user?.id);
    } catch (e) {
      // ignore
    }
    await supabase.auth.signOut();
    setUser(null);
    setProfile(null);
    setSession(null);
  };

  // --------------------------------------------------------------------------
  // WEB INACTIVITY AUTO-LOGOUT (Security feature: Auto-logout after 30 min idle)
  // --------------------------------------------------------------------------
  useEffect(() => {
    if (!user) return;

    const INACTIVITY_TIMEOUT_MS = 30 * 60 * 1000; // 30 minutes of inactivity
    let timer: NodeJS.Timeout;

    const resetTimer = () => {
      clearTimeout(timer);
      timer = setTimeout(() => {
        console.warn('User logged out due to inactivity.');
        signOut();
      }, INACTIVITY_TIMEOUT_MS);
    };

    // Listen to standard user activity events
    const activityEvents = ['mousedown', 'mousemove', 'keydown', 'touchstart', 'scroll'];
    activityEvents.forEach((evt) => window.addEventListener(evt, resetTimer));

    resetTimer(); // Initialize timer

    return () => {
      clearTimeout(timer);
      activityEvents.forEach((evt) => window.removeEventListener(evt, resetTimer));
    };
  }, [user]);

  const isSuperAdmin = profile?.role === 'SUPER_ADMIN';
  const isAdmin = profile?.role === 'ADMIN' || profile?.role === 'SUPER_ADMIN';
  const isStaff = profile?.role === 'STAFF' || profile?.role === 'NORMAL_USER';

  return (
    <AuthContext.Provider value={{ user, profile, session, isLoading, isSuperAdmin, isAdmin, isStaff, signOut, refreshProfile, loginDemoUser }}>
      {children}
    </AuthContext.Provider>
  );
};

export const useAuth = () => {
  const context = useContext(AuthContext);
  if (!context) {
    throw new Error('useAuth must be used within an AuthProvider');
  }
  return context;
};
