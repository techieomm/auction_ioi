import { useCallback, useEffect, useState } from 'react';
import { isSupabaseConfigured, supabase } from '../lib/supabase';
import { DEFAULT_SETTINGS } from '../lib/defaultSettings';

export function useAuctionData({ includeAdminData = false } = {}) {
  const [loading, setLoading] = useState(Boolean(isSupabaseConfigured && supabase));
  const [error, setError] = useState('');
  const [settings, setSettings] = useState(DEFAULT_SETTINGS);
  const [auctionState, setAuctionState] = useState(null);
  const [teams, setTeams] = useState([]);
  const [players, setPlayers] = useState([]);
  const [contactsMap, setContactsMap] = useState({});
  const [profiles, setProfiles] = useState([]);
  const [bids, setBids] = useState([]);
  const [serverOffsetMs, setServerOffsetMs] = useState(0);

  const refresh = useCallback(async () => {
    if (!isSupabaseConfigured || !supabase) {
      setLoading(false);
      return;
    }

    setError('');
    try {
      const t0 = Date.now();
      const queries = [
        supabase.rpc('get_server_time'),
        supabase.from('auction_settings').select('*').eq('id', 1).maybeSingle(),
        supabase.from('auction_state').select('*').eq('id', 1).maybeSingle(),
        supabase.from('teams').select('*').order('display_order', { ascending: true }),
        supabase.from('players').select('*').order('created_at', { ascending: true }),
        supabase
          .from('bids')
          .select('*')
          .eq('is_undone', false)
          .order('created_at', { ascending: false })
          .limit(30),
      ];

      if (includeAdminData) {
        queries.push(supabase.from('player_contacts').select('player_id, phone, email'));
        queries.push(supabase.from('profiles').select('id, email, role, team_id').order('email'));
      }

      const results = await Promise.all(queries);
      const t1 = Date.now();

      const [timeRes, settingsRes, stateRes, teamsRes, playersRes, bidsRes, contactsRes, profilesRes] =
        results;

      if (timeRes.data) {
        const midpoint = (t0 + t1) / 2;
        setServerOffsetMs(new Date(timeRes.data).getTime() - midpoint);
      }

      if (settingsRes.error) throw settingsRes.error;
      if (stateRes.error) throw stateRes.error;
      if (teamsRes.error) throw teamsRes.error;
      if (playersRes.error) throw playersRes.error;
      if (bidsRes.error) throw bidsRes.error;

      if (settingsRes.data) setSettings(settingsRes.data);
      if (stateRes.data) setAuctionState(stateRes.data);
      if (teamsRes.data) setTeams(teamsRes.data);
      if (playersRes.data) setPlayers(playersRes.data);
      if (bidsRes.data) setBids(bidsRes.data);

      if (includeAdminData && contactsRes?.data) {
        const map = {};
        for (const row of contactsRes.data) {
          map[row.player_id] = { phone: row.phone || '', email: row.email || '' };
        }
        setContactsMap(map);
      }
      if (includeAdminData && profilesRes?.data) {
        setProfiles(profilesRes.data);
      }
    } catch (err) {
      setError(err.message || 'Failed to load auction data.');
    } finally {
      setLoading(false);
    }
  }, [includeAdminData]);

  useEffect(() => {
    if (!isSupabaseConfigured || !supabase) return;

    let active = true;
    Promise.resolve().then(() => {
      if (active) refresh();
    });

    const channelName = includeAdminData ? 'auction-admin-sync' : 'auction-public-sync';
    const channel = supabase
      .channel(channelName)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'auction_state' }, refresh)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'teams' }, refresh)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'players' }, refresh)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'bids' }, refresh)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'auction_settings' }, refresh);

    if (includeAdminData) {
      channel.on('postgres_changes', { event: '*', schema: 'public', table: 'profiles' }, refresh);
      channel.on('postgres_changes', { event: '*', schema: 'public', table: 'player_contacts' }, refresh);
    }

    channel.subscribe((status) => {
      if (status === 'SUBSCRIBED' && active) {
        refresh();
      }
    });

    const onReconnect = () => {
      if (active) refresh();
    };
    const onVisibility = () => {
      if (document.visibilityState === 'visible' && active) refresh();
    };

    window.addEventListener('online', onReconnect);
    document.addEventListener('visibilitychange', onVisibility);

    return () => {
      active = false;
      window.removeEventListener('online', onReconnect);
      document.removeEventListener('visibilitychange', onVisibility);
      supabase.removeChannel(channel);
    };
  }, [includeAdminData, refresh]);

  return {
    loading,
    error,
    settings,
    auctionState,
    teams,
    players,
    contactsMap,
    profiles,
    bids,
    serverOffsetMs,
    refresh,
  };
}
