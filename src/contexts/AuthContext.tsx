import React, { createContext, useContext, useEffect, useState, useCallback, useRef } from 'react';
import { supabase } from '@/lib/supabase';
import type { User } from '@supabase/supabase-js';

export interface Profile {
  id: string;
  username: string;
  email: string;
  first_name: string | null;
  last_name: string | null;
  phone: string | null;
  avatar_url: string | null;
  banner_url: string | null;
  bio: string | null;
  discord_username: string | null;
  twitter_username: string | null;
  role: 'USER' | 'MODERATOR' | 'ADMIN' | 'SUPER_ADMIN';
  is_banned: boolean;
  created_at: string;
  updated_at: string;
}

/** The only profile fields a user may change themselves (the database enforces this too). */
export type EditableProfileFields = Partial<Pick<Profile,
  'username' | 'first_name' | 'last_name' | 'phone' | 'avatar_url' | 'banner_url' |
  'bio' | 'discord_username' | 'twitter_username'>>;

interface AuthContextType {
  user: User | null;
  profile: Profile | null;
  isLoading: boolean;
  /** True while a signed-in user's profile (role, ban state) has not been resolved yet. */
  isProfileLoading: boolean;
  isAuthenticated: boolean;
  isAdmin: boolean;
  signIn: (email: string, password: string) => Promise<{ error: Error | null }>;
  signUp: (email: string, password: string, metadata: {
    username: string;
    first_name?: string;
    last_name?: string;
    phone?: string;
    terms_accepted_at?: string;
  }) => Promise<{ error: Error | null }>;
  signInWithOAuth: (provider: 'google' | 'twitter' | 'discord' | 'facebook') => Promise<{ error: Error | null }>;
  signOut: () => Promise<void>;
  resetPassword: (email: string) => Promise<{ error: Error | null }>;
  updatePassword: (password: string) => Promise<{ error: Error | null }>;
  refreshProfile: () => Promise<void>;
  updateProfile: (data: EditableProfileFields) => Promise<{ error: Error | null }>;
  isBanned: boolean;
  canParticipate: boolean;
  isModerator: boolean;
}

const AuthContext = createContext<AuthContextType | undefined>(undefined);

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const [user, setUser] = useState<User | null>(null);
  const [profile, setProfile] = useState<Profile | null>(null);
  const [profileResolved, setProfileResolved] = useState(false);
  // isLoading only tracks whether we know the *auth state* yet — NOT profile loading.
  const [isLoading, setIsLoading] = useState(true);
  // Guard against double-fetch: init() and onAuthStateChange both fire on mount.
  const initDone = useRef(false);
  // Latest request wins; sign-out bumps it so a late response can't resurrect the old user's profile.
  const profileSeq = useRef(0);

  const fetchProfile = useCallback(async (userId: string): Promise<Profile | null> => {
    const seq = ++profileSeq.current;
    try {
      // `my_profile` is the only place the owner's email/phone can be read —
      // direct SELECTs on `profiles` only expose public columns.
      const { data, error } = await supabase
        .from('my_profile')
        .select('*')
        .eq('id', userId)
        .single();
      if (error) {
        console.error('[Auth] fetchProfile error:', error.message, error.code);
        return null;
      }
      if (seq !== profileSeq.current) return null;
      const p = data as Profile;
      setProfile(p);
      return p;
    } catch (err) {
      console.error('[Auth] fetchProfile threw:', err);
      return null;
    } finally {
      if (seq === profileSeq.current) setProfileResolved(true);
    }
  }, []);

  useEffect(() => {
    let mounted = true;

    // ── FIX 1: Hard timeout — unblock the app even if Supabase is slow/offline ──
    const loadingTimeout = setTimeout(() => {
      if (mounted) {
        if (import.meta.env.DEV) console.warn('[Auth] Loading timeout — unblocking app render');
        setIsLoading(false);
        initDone.current = true;
      }
    }, 4000);

    // ── FIX 2: Unblock the UI right after getSession() — don't wait for profile ──
    // The auth state (logged in / not) is all that routing logic needs.
    // Profile data loads in the background; pages that need it show their own skeletons.
    const init = async () => {
      try {
        const { data: { session } } = await supabase.auth.getSession();
        if (!mounted) return;
        clearTimeout(loadingTimeout);

        if (session?.user) {
          setUser(session.user);
          setIsLoading(false);       // ← unblock UI immediately
          initDone.current = true;
          fetchProfile(session.user.id); // ← profile loads in background
        } else {
          setIsLoading(false);
          initDone.current = true;
        }
      } catch (err) {
        console.error('[Auth] init error:', err);
        clearTimeout(loadingTimeout);
        if (mounted) setIsLoading(false);
        initDone.current = true;
      }
    };

    init();

    // ── FIX 3: Skip the initial onAuthStateChange fire (init() already handles it) ──
    // Without this guard, both init() AND onAuthStateChange call fetchProfile()
    // for the same session simultaneously — causing two parallel Supabase queries
    // and a potential state flicker.
    const { data: { subscription } } = supabase.auth.onAuthStateChange(async (_event, session) => {
      if (!mounted) return;
      if (!initDone.current) return; // let init() handle the first check

      if (session?.user) {
        setUser(session.user);
        fetchProfile(session.user.id);
      } else {
        profileSeq.current++;
        setUser(null);
        setProfile(null);
        setProfileResolved(false);
      }
      if (mounted) setIsLoading(false);
    });

    // Keep the profile (role, ban status) fresh without a global realtime channel on
    // `profiles` (which would broadcast every user's row). Refresh when the tab regains focus.
    const refreshOnFocus = () => {
      if (document.visibilityState !== 'visible' || !mounted) return;
      supabase.auth.getSession().then(({ data: { session } }) => {
        if (session?.user && mounted) fetchProfile(session.user.id);
      });
    };
    document.addEventListener('visibilitychange', refreshOnFocus);
    window.addEventListener('focus', refreshOnFocus);

    return () => {
      mounted = false;
      clearTimeout(loadingTimeout);
      subscription.unsubscribe();
      document.removeEventListener('visibilitychange', refreshOnFocus);
      window.removeEventListener('focus', refreshOnFocus);
    };
  }, [fetchProfile]);

  const refreshProfile = async () => {
    if (user?.id) await fetchProfile(user.id);
  };

  const updateProfile = async (data: EditableProfileFields): Promise<{ error: Error | null }> => {
    if (!user?.id) return { error: new Error('Not authenticated') };
    const { error } = await supabase
      .from('profiles')
      .update(data as never)
      .eq('id', user.id);
    if (!error) await fetchProfile(user.id);
    return { error: error as Error | null };
  };

  const signIn = async (email: string, password: string) => {
    const { error } = await supabase.auth.signInWithPassword({ email, password });
    return { error: error as Error | null };
  };

  const signUp = async (email: string, password: string, metadata: {
    username: string;
    first_name?: string;
    last_name?: string;
    phone?: string;
    terms_accepted_at?: string;
  }) => {
    const { error } = await supabase.auth.signUp({ email, password, options: { data: metadata, emailRedirectTo: window.location.origin + '/auth/callback' } });
    return { error: error as Error | null };
  };

  const signInWithOAuth = async (provider: 'google' | 'twitter' | 'discord' | 'facebook') => {
    const { error } = await supabase.auth.signInWithOAuth({
      provider,
      options: { redirectTo: window.location.origin + '/auth/callback' },
    });
    return { error: error as Error | null };
  };

  const resetPassword = async (email: string) => {
    const { error } = await supabase.auth.resetPasswordForEmail(email, {
      redirectTo: window.location.origin + '/reset-password',
    });
    return { error: error as Error | null };
  };

  const updatePassword = async (password: string) => {
    const { error } = await supabase.auth.updateUser({ password });
    return { error: error as Error | null };
  };

  const handleSignOut = async () => {
    await supabase.auth.signOut();
    profileSeq.current++;
    setUser(null);
    setProfile(null);
  };

  return (
    <AuthContext.Provider value={{
      user,
      profile,
      isLoading,
      isProfileLoading: !!user && !profileResolved,
      isAuthenticated: !!user,
      isAdmin: profile?.role === 'ADMIN' || profile?.role === 'SUPER_ADMIN' || profile?.role === 'MODERATOR',
  isBanned: profile?.is_banned ?? false,
  canParticipate: !!user && !profile?.is_banned,
  isModerator: profile?.role === 'MODERATOR' || profile?.role === 'ADMIN' || profile?.role === 'SUPER_ADMIN',
      signIn,
      signUp,
      signInWithOAuth,
      signOut: handleSignOut,
      resetPassword,
      updatePassword,
      refreshProfile,
      updateProfile,
    }}>
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth() {
  const context = useContext(AuthContext);
  if (context === undefined) {
    throw new Error('useAuth must be used within an AuthProvider');
  }
  return context;
}
