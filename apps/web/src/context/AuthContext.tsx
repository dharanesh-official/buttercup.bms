import React, { createContext, useContext, useEffect, useState } from 'react';
import { User, Session } from '@supabase/supabase-js';
import { supabase, logUserActivity, isLiveSupabase } from '../lib/supabase';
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

const WEB_LAST_ACTIVITY_KEY = 'buttercup_web_last_activity';
const INACTIVITY_TIMEOUT_MS = 30 * 60 * 1000; // 30 minutes of inactivity (Web only)

const AuthContext = createContext<AuthContextType | undefined>(undefined);

export const AuthProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [user, setUser] = useState<User | null>(null);
  const [session, setSession] = useState<Session | null>(null);
  const [profile, setProfile] = useState<Profile | null>(null);
  const [isLoading, setIsLoading] = useState(true);

  // Check if offline/demo session was saved locally (only permitted when live Supabase is unconfigured)
  useEffect(() => {
    const savedDemo = localStorage.getItem('buttercup_demo_profile');
    if (savedDemo && !isLiveSupabase) {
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
    } else if (savedDemo && isLiveSupabase) {
      localStorage.removeItem('buttercup_demo_profile');
    }

    if (!isLiveSupabase) {
      setIsLoading(false);
      return;
    }

    supabase.auth
      .getSession()
      .then(({ data: { session }, error }) => {
        if (error) {
          supabase.auth.signOut({ scope: 'local' }).catch(() => {});
          setSession(null);
          setUser(null);
          setProfile(null);
          setIsLoading(false);
          return;
        }
        setSession(session);
        setUser(session?.user ?? null);
        if (session?.user) {
          fetchProfile(session.user.id, session.user).finally(() => setIsLoading(false));
        } else {
          setIsLoading(false);
        }
      })
      .catch(() => {
        setIsLoading(false);
      });

    const { data: { subscription } } = supabase.auth.onAuthStateChange((event, session) => {
      setSession(session);
      setUser(session?.user ?? null);
      if (event === 'SIGNED_IN' || event === 'TOKEN_REFRESHED') {
        localStorage.setItem(WEB_LAST_ACTIVITY_KEY, String(Date.now()));
      }
      if (session?.user) {
        fetchProfile(session.user.id, session.user).finally(() => setIsLoading(false));
      } else if (isLiveSupabase || !localStorage.getItem('buttercup_demo_profile')) {
        setProfile(null);
        setIsLoading(false);
      }
    });

    return () => {
      subscription.unsubscribe();
    };
  }, []);

  // Session Inactivity Auto-Logout Security Guard (Web only: 30 minutes)
  useEffect(() => {
    if (!user) return;

    let timeoutId: ReturnType<typeof setTimeout>;

    const triggerTimeoutLogout = () => {
      sessionStorage.setItem(
        'buttercup_session_expired',
        'Your session expired due to inactivity. Please sign in again.'
      );
      signOut();
    };

    const scheduleCheck = (elapsedMs = 0) => {
      clearTimeout(timeoutId);
      const remaining = Math.max(0, INACTIVITY_TIMEOUT_MS - elapsedMs);
      if (remaining === 0) {
        triggerTimeoutLogout();
        return;
      }
      timeoutId = setTimeout(triggerTimeoutLogout, remaining);
    };

    const savedLastRaw = localStorage.getItem(WEB_LAST_ACTIVITY_KEY);
    const savedLast = savedLastRaw ? Number(savedLastRaw) : NaN;
    if (!isNaN(savedLast) && Date.now() - savedLast >= INACTIVITY_TIMEOUT_MS) {
      triggerTimeoutLogout();
      return;
    }

    const recordActivity = () => {
      localStorage.setItem(WEB_LAST_ACTIVITY_KEY, String(Date.now()));
      scheduleCheck(0);
    };

    const checkOnWake = () => {
      if (document.visibilityState === 'hidden') return;
      const raw = localStorage.getItem(WEB_LAST_ACTIVITY_KEY);
      const last = raw ? Number(raw) : Date.now();
      const elapsed = Date.now() - last;
      if (elapsed >= INACTIVITY_TIMEOUT_MS) {
        triggerTimeoutLogout();
      } else {
        scheduleCheck(elapsed);
      }
    };

    if (!savedLastRaw || isNaN(savedLast)) {
      localStorage.setItem(WEB_LAST_ACTIVITY_KEY, String(Date.now()));
      scheduleCheck(0);
    } else {
      scheduleCheck(Date.now() - savedLast);
    }

    const events = ['mousedown', 'mousemove', 'keydown', 'scroll', 'touchstart'];
    events.forEach((evt) => window.addEventListener(evt, recordActivity, { passive: true }));
    document.addEventListener('visibilitychange', checkOnWake);
    window.addEventListener('focus', checkOnWake);

    return () => {
      clearTimeout(timeoutId);
      events.forEach((evt) => window.removeEventListener(evt, recordActivity));
      document.removeEventListener('visibilitychange', checkOnWake);
      window.removeEventListener('focus', checkOnWake);
    };
  }, [user]);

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
    } catch {
      // Fallback safely to STAFF on RPC failure
    }
    return 'STAFF';
  };

  const fetchProfile = async (userId: string, authUser?: User | null) => {
    const resolvedUser = authUser ?? user;
    try {
      const { data, error } = await supabase
        .from('profiles')
        .select('*')
        .eq('id', userId)
        .maybeSingle();

      if (data && !error) {
        const typed = data as Profile;
        setProfile({
          ...typed,
          role: normalizeRole(typed.role)
        });
        return;
      }

      const rpcRole = await resolveRoleViaServerRpc();
      setProfile({
        id: userId,
        email: resolvedUser?.email || '',
        full_name: resolvedUser?.user_metadata?.full_name || 'Authorized User',
        role: rpcRole,
        created_at: new Date().toISOString(),
        updated_at: new Date().toISOString()
      });
    } catch {
      const rpcRole = await resolveRoleViaServerRpc();
      setProfile({
        id: userId,
        email: resolvedUser?.email || '',
        full_name: resolvedUser?.user_metadata?.full_name || 'Authorized User',
        role: rpcRole,
        created_at: new Date().toISOString(),
        updated_at: new Date().toISOString()
      });
    }
  };

  const loginDemoUser = (role: 'SUPER_ADMIN' | 'ADMIN' | 'STAFF' = 'SUPER_ADMIN') => {
    if (isLiveSupabase) return;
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
    localStorage.setItem(WEB_LAST_ACTIVITY_KEY, String(Date.now()));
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
      await fetchProfile(user.id, user);
    }
  };

  const signOut = async () => {
    localStorage.removeItem('buttercup_demo_profile');
    localStorage.removeItem(WEB_LAST_ACTIVITY_KEY);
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

  const normalizedRole = normalizeRole(profile?.role);
  const isSuperAdmin = normalizedRole === 'SUPER_ADMIN';
  const isAdmin = normalizedRole === 'ADMIN' || normalizedRole === 'SUPER_ADMIN';
  const isStaff = normalizedRole === 'STAFF';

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
