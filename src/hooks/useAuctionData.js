import { useCallback, useEffect, useState } from 'react';
import { isSupabaseConfigured, supabase } from '../lib/supabase';
import { DEFAULT_SETTINGS } from '../lib/defaultSettings';

function normalizeTournamentSettings(tournament) {
  if (!tournament) return DEFAULT_SETTINGS;
  return {
    ...tournament,
    tournament_name: tournament.name || tournament.tournament_name || DEFAULT_SETTINGS.tournament_name,
  };
}

export function useAuctionData({ includeAdminData = false, tournamentId = null } = {}) {
  const [loading, setLoading] = useState(Boolean(isSupabaseConfigured && supabase));
  const [error, setError] = useState('');
  const [multiTournamentReady, setMultiTournamentReady] = useState(true);
  const [tournaments, setTournaments] = useState([]);
  const [activeTournament, setActiveTournament] = useState(null);
  const [settings, setSettings] = useState(DEFAULT_SETTINGS);
  const [auctionState, setAuctionState] = useState(null);
  const [teams, setTeams] = useState([]);
  const [players, setPlayers] = useState([]);
  const [contactsMap, setContactsMap] = useState({});
  const [profiles, setProfiles] = useState([]);
  const [teamOwners, setTeamOwners] = useState([]);
  const [bids, setBids] = useState([]);
  const [auctionLogs, setAuctionLogs] = useState([]);
  const [serverOffsetMs, setServerOffsetMs] = useState(0);

  const refresh = useCallback(async () => {
    if (!isSupabaseConfigured || !supabase) {
      setLoading(false);
      return;
    }

    setError('');
    try {
      const t0 = Date.now();
      const [timeRes, tournamentsRes] = await Promise.all([
        supabase.rpc('get_server_time'),
        supabase.from('tournaments').select('*').order('created_at', { ascending: true }),
      ]);
      const t1 = Date.now();

      if (timeRes.data) {
        const midpoint = (t0 + t1) / 2;
        setServerOffsetMs(new Date(timeRes.data).getTime() - midpoint);
      }

      const isMultiReady = !tournamentsRes.error;
      setMultiTournamentReady(isMultiReady);

      if (isMultiReady) {
        const list = tournamentsRes.data || [];
        setTournaments(list);

        const resolved =
          (tournamentId && list.find((t) => t.id === tournamentId)) ||
          list.find((t) => t.is_active) ||
          list[0] ||
          null;

        setActiveTournament(resolved);
        setSettings(normalizeTournamentSettings(resolved));

        if (!resolved) {
          setAuctionState(null);
          setTeams([]);
          setPlayers([]);
          setBids([]);
          setAuctionLogs([]);
          setTeamOwners([]);
          setLoading(false);
          return;
        }

        const queries = [
          supabase.from('auction_state').select('*').eq('tournament_id', resolved.id).maybeSingle(),
          supabase
            .from('teams')
            .select('*')
            .eq('tournament_id', resolved.id)
            .order('display_order', { ascending: true }),
          supabase
            .from('players')
            .select('*')
            .eq('tournament_id', resolved.id)
            .order('created_at', { ascending: true }),
          supabase
            .from('bids')
            .select('*')
            .eq('tournament_id', resolved.id)
            .eq('is_undone', false)
            .order('created_at', { ascending: false })
            .limit(40),
          supabase
            .from('auction_logs')
            .select('*')
            .eq('tournament_id', resolved.id)
            .eq('is_undone', false)
            .order('created_at', { ascending: false })
            .limit(30),
        ];

        if (includeAdminData) {
          queries.push(supabase.from('player_contacts').select('player_id, phone, email'));
          queries.push(supabase.from('profiles').select('id, email, role, team_id').order('email'));
          queries.push(
            supabase
              .from('team_owners')
              .select('user_id, tournament_id, team_id')
              .eq('tournament_id', resolved.id)
          );
        }

        const [
          stateRes,
          teamsRes,
          playersRes,
          bidsRes,
          logsRes,
          contactsRes,
          profilesRes,
          ownersRes,
        ] = await Promise.all(queries);

        if (stateRes.error) throw stateRes.error;
        if (teamsRes.error) throw teamsRes.error;
        if (playersRes.error) throw playersRes.error;
        if (bidsRes.error) throw bidsRes.error;

        setAuctionState(stateRes.data || null);
        setTeams(teamsRes.data || []);
        setPlayers(playersRes.data || []);
        setBids(bidsRes.data || []);
        setAuctionLogs(!logsRes.error && logsRes.data ? logsRes.data : []);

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
        if (includeAdminData && ownersRes && !ownersRes.error) {
          setTeamOwners(ownersRes.data || []);
        }
      } else {
        // Legacy fallback before 07_multi_tournament_and_logos.sql is executed
        setTournaments([]);
        setActiveTournament(null);

        const queries = [
          supabase.from('auction_settings').select('*').eq('id', 1).maybeSingle(),
          supabase.from('auction_state').select('*').eq('id', 1).maybeSingle(),
          supabase.from('teams').select('*').order('display_order', { ascending: true }),
          supabase.from('players').select('*').order('created_at', { ascending: true }),
          supabase
            .from('bids')
            .select('*')
            .eq('is_undone', false)
            .order('created_at', { ascending: false })
            .limit(40),
          supabase
            .from('auction_logs')
            .select('*')
            .eq('is_undone', false)
            .order('created_at', { ascending: false })
            .limit(30),
        ];

        if (includeAdminData) {
          queries.push(supabase.from('player_contacts').select('player_id, phone, email'));
          queries.push(supabase.from('profiles').select('id, email, role, team_id').order('email'));
        }

        const [
          settingsRes,
          stateRes,
          teamsRes,
          playersRes,
          bidsRes,
          logsRes,
          contactsRes,
          profilesRes,
        ] = await Promise.all(queries);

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
        setAuctionLogs(!logsRes.error && logsRes.data ? logsRes.data : []);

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
      }
    } catch (err) {
      setError(err.message || 'Failed to load auction data.');
    } finally {
      setLoading(false);
    }
  }, [includeAdminData, tournamentId]);

  useEffect(() => {
    if (!isSupabaseConfigured || !supabase) return;

    let active = true;
    Promise.resolve().then(() => {
      if (active) refresh();
    });

    const channelName = `${includeAdminData ? 'auction-admin' : 'auction-public'}-${tournamentId || 'active'}`;
    const channel = supabase
      .channel(channelName)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'tournaments' }, refresh)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'auction_state' }, refresh)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'teams' }, refresh)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'players' }, refresh)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'bids' }, refresh)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'auction_logs' }, refresh)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'auction_settings' }, refresh);

    if (includeAdminData) {
      channel.on('postgres_changes', { event: '*', schema: 'public', table: 'profiles' }, refresh);
      channel.on('postgres_changes', { event: '*', schema: 'public', table: 'team_owners' }, refresh);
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
  }, [includeAdminData, tournamentId, refresh]);

  return {
    loading,
    error,
    multiTournamentReady,
    tournaments,
    activeTournament,
    settings,
    auctionState,
    teams,
    players,
    contactsMap,
    profiles,
    teamOwners,
    bids,
    auctionLogs,
    serverOffsetMs,
    refresh,
  };
}
