import React, { useState, useEffect } from 'react';
import { useNavigate } from 'react-router-dom';
import { useAuth } from '../context/AuthContext';
import { supabase, logUserActivity, isLiveSupabase } from '../lib/supabase';
import { rateLimiter, formatFriendlyError } from '../lib/security';
import { Lock, Mail, AlertCircle, ArrowRight, ShieldCheck } from 'lucide-react';

export const SignInPage: React.FC = () => {
  const { user } = useAuth();
  const navigate = useNavigate();

  useEffect(() => {
    if (user) {
      navigate('/', { replace: true });
    }
    const expiredNotice = sessionStorage.getItem('buttercup_session_expired');
    if (expiredNotice) {
      setErrorMsg(expiredNotice);
      sessionStorage.removeItem('buttercup_session_expired');
    }
  }, [user, navigate]);

  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);

  const handleSignIn = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);

    // Rate Limiting Protection (Max 5 attempts per minute)
    const rateCheck = rateLimiter.checkLimit('login_attempt', 5, 60000);
    if (!rateCheck.allowed) {
      setErrorMsg(`Too many login attempts. Please wait ${Math.ceil(rateCheck.retryAfterMs / 1000)} seconds before trying again.`);
      return;
    }

    if (!isLiveSupabase) {
      setErrorMsg('Database connection is not configured for this environment. Please contact your administrator.');
      return;
    }

    setIsSubmitting(true);

    try {
      const { data, error } = await supabase.auth.signInWithPassword({
        email: email.trim(),
        password
      });

      if (error) {
        setErrorMsg(formatFriendlyError(error, 'Invalid login credentials.'));
      } else if (data.user) {
        rateLimiter.resetLimit('login_attempt');
        await logUserActivity('LOGIN', 'AUTH', data.user.id);
      }
    } catch (err: any) {
      setErrorMsg(formatFriendlyError(err, 'An error occurred during authentication.'));
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <div className="min-h-screen bg-[#F8F8F8] flex flex-col justify-center py-12 sm:px-6 lg:px-8">
      <div className="sm:mx-auto sm:w-full sm:max-w-md">
        {/* Brand Header */}
        <div className="flex flex-col justify-center items-center gap-2 mb-2">
          <img
            src="/logo.png"
            alt="Buttercup Events Logo"
            className="w-24 h-24 object-contain rounded-md"
          />
          <span className="text-xl font-bold tracking-tight text-[#222222]">
            Buttercup Events
          </span>
        </div>
        <h2 className="text-center text-sm font-medium text-[#6B7280]">
          Business Management System
        </h2>
      </div>

      <div className="mt-6 sm:mx-auto sm:w-full sm:max-w-md">
        <div className="bg-white py-8 px-6 border border-[#E5E7EB] rounded-sm sm:px-10">
          {errorMsg && (
            <div className="mb-4 p-3 bg-red-50 border border-red-200 text-[#C62828] text-xs flex items-center gap-2 rounded-sm">
              <AlertCircle className="w-4 h-4 shrink-0" />
              <span>{errorMsg}</span>
            </div>
          )}

          <form onSubmit={handleSignIn} className="space-y-4">
            <div>
              <label className="block text-xs font-medium text-[#222222] mb-1">
                Email Address
              </label>
              <div className="relative">
                <div className="absolute inset-y-0 left-0 pl-3 flex items-center pointer-events-none text-gray-400">
                  <Mail className="w-4 h-4" />
                </div>
                <input
                  type="email"
                  required
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  className="block w-full pl-9 pr-3 py-2 border border-[#E5E7EB] text-sm rounded-sm focus:outline-none focus:border-[#C62828]"
                  placeholder="user@buttercupevents.com"
                />
              </div>
            </div>

            <div>
              <label className="block text-xs font-medium text-[#222222] mb-1">
                Password
              </label>
              <div className="relative">
                <div className="absolute inset-y-0 left-0 pl-3 flex items-center pointer-events-none text-gray-400">
                  <Lock className="w-4 h-4" />
                </div>
                <input
                  type="password"
                  required
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  className="block w-full pl-9 pr-3 py-2 border border-[#E5E7EB] text-sm rounded-sm focus:outline-none focus:border-[#C62828]"
                  placeholder="••••••••"
                />
              </div>
            </div>

            <button
              type="submit"
              disabled={isSubmitting}
              className="w-full flex items-center justify-center gap-2 py-2 px-4 border border-transparent rounded-sm text-sm font-medium text-white bg-[#C62828] hover:bg-[#B71C1C] focus:outline-none disabled:opacity-50 transition-colors"
            >
              <span>{isSubmitting ? 'Authenticating...' : 'Sign In'}</span>
              <ArrowRight className="w-4 h-4" />
            </button>
          </form>
        </div>
      </div>
    </div>
  );
};
