import { createContext, useCallback, useContext, useEffect, useState } from 'react';
import { isSupabaseConfigured, supabase } from '../lib/supabase';

const AuthContext = createContext(null);

export function AuthProvider({ children }) {
  const [session, setSession] = useState(null);
  const [profile, setProfile] = useState(null);
  const [teamOwners, setTeamOwners] = useState([]);
  const [loading, setLoading] = useState(Boolean(isSupabaseConfigured && supabase));

  const fetchProfile = useCallback(async (userId) => {
    if (!supabase || !userId) {
      setProfile(null);
      setTeamOwners([]);
      return null;
    }

    const [profileRes, ownersRes] = await Promise.all([
      supabase
        .from('profiles')
        .select('id, email, role, team_id')
        .eq('id', userId)
        .maybeSingle(),
      supabase
        .from('team_owners')
        .select('tournament_id, team_id')
        .eq('user_id', userId),
    ]);

    if (profileRes.error) {
      console.error('Error fetching profile:', profileRes.error.message);
      setProfile(null);
      setTeamOwners([]);
      return null;
    }

    setProfile(profileRes.data);
    setTeamOwners(!ownersRes.error && Array.isArray(ownersRes.data) ? ownersRes.data : []);
    return profileRes.data;
  }, []);

  useEffect(() => {
    if (!isSupabaseConfigured || !supabase) {
      return;
    }

    let mounted = true;

    supabase.auth.getSession().then(async ({ data: { session: currentSession } }) => {
      if (!mounted) return;
      setSession(currentSession);
      if (currentSession?.user) {
        await fetchProfile(currentSession.user.id);
      }
      if (mounted) setLoading(false);
    });

    const { data: authListener } = supabase.auth.onAuthStateChange(async (_event, nextSession) => {
      if (!mounted) return;
      setSession(nextSession);
      if (nextSession?.user) {
        await fetchProfile(nextSession.user.id);
      } else {
        setProfile(null);
        setTeamOwners([]);
      }
      setLoading(false);
    });

    return () => {
      mounted = false;
      authListener.subscription.unsubscribe();
    };
  }, [fetchProfile]);

  const signIn = async (email, password) => {
    if (!supabase) throw new Error('Supabase is not configured yet.');
    const { data, error } = await supabase.auth.signInWithPassword({ email, password });
    if (error) throw error;
    let fetchedProfile = null;
    if (data.user) {
      fetchedProfile = await fetchProfile(data.user.id);
    }
    return { ...data, profile: fetchedProfile };
  };

  const signUp = async (email, password) => {
    if (!supabase) throw new Error('Supabase is not configured yet.');
    const { data, error } = await supabase.auth.signUp({ email, password });
    if (error) throw error;
    return data;
  };

  const signOut = async () => {
    if (!supabase) return;
    await supabase.auth.signOut();
    setSession(null);
    setProfile(null);
    setTeamOwners([]);
  };

  const getTeamIdForTournament = useCallback(
    (tournamentId, tournamentTeams = []) => {
      if (tournamentId) {
        const mapped = teamOwners.find((o) => o.tournament_id === tournamentId);
        if (mapped?.team_id) return mapped.team_id;
      }
      if (profile?.team_id) {
        if (!tournamentId || tournamentTeams.length === 0) return profile.team_id;
        const belongsHere = tournamentTeams.some((t) => t.id === profile.team_id);
        if (belongsHere) return profile.team_id;
      }
      return null;
    },
    [teamOwners, profile]
  );

  const value = {
    session,
    user: session?.user ?? null,
    profile,
    teamOwners,
    role: profile?.role ?? null,
    isAdmin: profile?.role === 'admin',
    isOwner: profile?.role === 'owner',
    loading,
    signIn,
    signUp,
    signOut,
    getTeamIdForTournament,
    refreshProfile: () => fetchProfile(session?.user?.id),
  };

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth() {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('useAuth must be used inside AuthProvider');
  return ctx;
}
