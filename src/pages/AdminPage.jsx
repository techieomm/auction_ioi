import { useEffect, useMemo, useState } from 'react';
import { supabase } from '../lib/supabase';
import { useAuctionData } from '../hooks/useAuctionData';
import {
  computeRemainingMs,
  formatPoints,
  getNextBidAmount,
  getTeamReserveInfo,
} from '../lib/auctionHelpers';
import {
  downloadPlayersTemplate,
  exportAuctionResults,
  parsePlayersWorkbook,
} from '../lib/excelHelpers';
import BroadcastHero from '../components/broadcast/BroadcastHero';
import TeamCrest from '../components/broadcast/TeamCrest';
import CircularTimer from '../components/broadcast/CircularTimer';
import PlayerCoverCard from '../components/broadcast/PlayerCoverCard';
import { EmptyState, ErrorState, LoadingState } from '../components/broadcast/StatusState';
import './AdminPage.css';

const TABS = [
  { id: 'overview', label: 'Command Overview' },
  { id: 'live', label: 'Live Auction' },
  { id: 'teams', label: 'Teams, Logos & Budgets' },
  { id: 'players', label: 'Players & Approvals' },
  { id: 'tournaments', label: 'Tournaments' },
  { id: 'excel', label: 'Excel Import / Export' },
  { id: 'settings', label: 'Rules & Settings' },
];

const MAX_LOGO_BYTES = 2 * 1024 * 1024;
const ALLOWED_LOGO_TYPES = ['image/jpeg', 'image/png', 'image/webp'];

function createDefaultTournamentForm() {
  return {
    name: '',
    currency_label: 'Pts',
    default_budget: 100000,
    starter_teams: 6,
    min_squad_size: 11,
    max_squad_size: 15,
    default_base_price: 100,
    increment_threshold: 500,
    increment_low: 50,
    increment_high: 100,
    initial_timer_seconds: 30,
    bid_reset_seconds: 15,
    allow_owner_bidding: true,
    activate: true,
  };
}

export default function AdminPage() {
  const [selectedTournamentId, setSelectedTournamentId] = useState(null);

  const {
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
  } = useAuctionData({ includeAdminData: true, tournamentId: selectedTournamentId });

  const [tab, setTab] = useState('overview');
  const [busy, setBusy] = useState(false);
  const [logoUploading, setLogoUploading] = useState(false);
  const [toast, setToast] = useState({ type: '', text: '' });
  const [nowTick, setNowTick] = useState(() => Date.now());

  // Live Console Controls
  const [manualPlayerId, setManualPlayerId] = useState('');

  // Players Filter & Modal
  const [playerFilter, setPlayerFilter] = useState('all');
  const [playerSearch, setPlayerSearch] = useState('');
  const [editingPlayer, setEditingPlayer] = useState(null);

  // Teams & Users
  const [allBudgetInput, setAllBudgetInput] = useState('');
  const [editingTeam, setEditingTeam] = useState(null);
  const [captainModal, setCaptainModal] = useState(null);
  const [assignEmail, setAssignEmail] = useState('');
  const [assignRole, setAssignRole] = useState('owner');
  const [assignTeamId, setAssignTeamId] = useState('');

  // Tournaments Modal
  const [newTournamentModal, setNewTournamentModal] = useState(null);

  // Excel Import preview
  const [importPreview, setImportPreview] = useState(null);

  // Settings Form
  const [settingsForm, setSettingsForm] = useState(null);

  // Confirmation Modal for Risky Actions
  const [confirmModal, setConfirmModal] = useState(null);
  const [confirmTypedText, setConfirmTypedText] = useState('');

  useEffect(() => {
    const id = window.setInterval(() => setNowTick(Date.now()), 150);
    return () => window.clearInterval(id);
  }, []);

  const currency = settings?.currency_label || 'Pts';
  const effectiveAllBudget = allBudgetInput || String(settings?.default_budget || 100000);

  const withTournament = (params = {}) => {
    if (multiTournamentReady && activeTournament?.id) {
      return { ...params, p_tournament_id: activeTournament.id };
    }
    return params;
  };

  const currentPlayer = useMemo(
    () => players.find((p) => p.id === auctionState?.current_player_id) || null,
    [players, auctionState?.current_player_id]
  );

  const leadingTeam = useMemo(
    () => teams.find((t) => t.id === auctionState?.leading_team_id) || null,
    [teams, auctionState?.leading_team_id]
  );

  const remainingMs = useMemo(() => {
    void nowTick;
    return computeRemainingMs(auctionState, serverOffsetMs);
  }, [auctionState, serverOffsetMs, nowTick]);

  const nextBid = getNextBidAmount(auctionState, currentPlayer, settings);

  const approvedAvailable = useMemo(
    () =>
      players.filter(
        (p) => p.approval_status === 'approved' && p.auction_status === 'available'
      ),
    [players]
  );

  const soldPlayers = useMemo(
    () => players.filter((p) => p.auction_status === 'sold'),
    [players]
  );

  const unsoldPlayers = useMemo(
    () => players.filter((p) => p.approval_status === 'approved' && p.auction_status === 'unsold'),
    [players]
  );

  const pendingCount = useMemo(
    () => players.filter((p) => p.approval_status === 'pending').length,
    [players]
  );

  const budgetSummary = useMemo(() => {
    const totalInitial = teams.reduce((sum, t) => sum + Number(t.initial_budget || 0), 0);
    const totalRemaining = teams.reduce((sum, t) => sum + Number(t.budget_remaining || 0), 0);
    const totalSpent = Math.max(0, totalInitial - totalRemaining);
    return { totalInitial, totalRemaining, totalSpent };
  }, [teams]);

  const ownerEmailsByTeamId = useMemo(() => {
    const map = {};
    if (multiTournamentReady && teamOwners.length > 0) {
      for (const link of teamOwners) {
        const pr = profiles.find((p) => p.id === link.user_id);
        if (pr?.email) {
          if (!map[link.team_id]) map[link.team_id] = [];
          map[link.team_id].push(pr.email);
        }
      }
    }
    for (const pr of profiles) {
      if (pr.role === 'owner' && pr.team_id) {
        const belongsHere = teams.some((t) => t.id === pr.team_id);
        if (belongsHere) {
          if (!map[pr.team_id]) map[pr.team_id] = [];
          if (!map[pr.team_id].includes(pr.email)) {
            map[pr.team_id].push(pr.email);
          }
        }
      }
    }
    return map;
  }, [multiTournamentReady, teamOwners, profiles, teams]);

  const filteredPlayers = useMemo(() => {
    const q = playerSearch.trim().toLowerCase();
    return players.filter((p) => {
      if (playerFilter === 'pending' && p.approval_status !== 'pending') return false;
      if (playerFilter === 'approved' && p.approval_status !== 'approved') return false;
      if (playerFilter === 'rejected' && p.approval_status !== 'rejected') return false;
      if (playerFilter === 'marquee' && !p.is_marquee) return false;
      if (playerFilter === 'sold' && p.auction_status !== 'sold') return false;
      if (playerFilter === 'unsold' && p.auction_status !== 'unsold') return false;
      if (q) {
        const contact = contactsMap[p.id];
        const contactStr = `${contact?.phone || ''} ${contact?.email || ''}`;
        const hay = `${p.full_name} ${p.department} ${p.year_of_study} ${p.role} ${contactStr}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [players, playerFilter, playerSearch, contactsMap]);

  const runRpc = async (fnName, params = {}, successMessage = '') => {
    setBusy(true);
    setToast({ type: '', text: '' });
    try {
      const { data, error: rpcError } = await supabase.rpc(fnName, params);
      if (rpcError) throw rpcError;
      if (successMessage) {
        setToast({ type: 'success', text: successMessage });
      }
      await refresh();
      return data;
    } catch (err) {
      setToast({ type: 'error', text: err.message || 'Action failed.' });
      return null;
    } finally {
      setBusy(false);
    }
  };

  const openConfirm = ({ title, body, requireText = '', dangerLabel = 'Confirm', onConfirm }) => {
    setConfirmTypedText('');
    setConfirmModal({ title, body, requireText, dangerLabel, onConfirm });
  };

  const activeSettings = settingsForm || settings;
  const updateSettingField = (key, value) => {
    setSettingsForm((prev) => ({ ...(prev || settings), [key]: value }));
  };

  const handleSavePlayer = async (e) => {
    e.preventDefault();
    if (!editingPlayer) return;
    const res = await runRpc(
      'admin_save_player',
      withTournament({
        p_player_id: editingPlayer.id || null,
        p_full_name: editingPlayer.full_name,
        p_department: editingPlayer.department || '',
        p_year_of_study: editingPlayer.year_of_study || '',
        p_role: editingPlayer.role || 'Batsman',
        p_batting_style: editingPlayer.batting_style || '',
        p_bowling_style: editingPlayer.bowling_style || '',
        p_base_price: Number(editingPlayer.base_price) || 100,
        p_approval_status: editingPlayer.approval_status || 'approved',
        p_phone: editingPlayer.phone || null,
        p_photo_url: editingPlayer.photo_url || null,
        p_email: editingPlayer.email || null,
        p_skill_rating: editingPlayer.skill_rating ? Number(editingPlayer.skill_rating) : null,
        p_legal_bowling_action: editingPlayer.legal_bowling_action || 'N/A',
        p_is_marquee: Boolean(editingPlayer.is_marquee),
      }),
      editingPlayer.id ? 'Player updated.' : 'Player added.'
    );
    if (res) setEditingPlayer(null);
  };

  const handleTeamLogoUpload = async (e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setToast({ type: '', text: '' });

    if (!ALLOWED_LOGO_TYPES.includes(file.type)) {
      setToast({ type: 'error', text: 'Logo must be a JPG, PNG, or WebP image.' });
      e.target.value = '';
      return;
    }
    if (file.size > MAX_LOGO_BYTES) {
      setToast({ type: 'error', text: 'Logo file must be under 2 MB.' });
      e.target.value = '';
      return;
    }

    setLogoUploading(true);
    try {
      const ext = file.name.split('.').pop()?.toLowerCase() || 'png';
      const uniqueName =
        typeof crypto !== 'undefined' && crypto.randomUUID
          ? `${crypto.randomUUID()}.${ext}`
          : `${Date.now()}-${Math.random().toString(36).slice(2)}.${ext}`;
      const storagePath = `team-logos/${uniqueName}`;

      const { error: uploadError } = await supabase.storage
        .from('player-photos')
        .upload(storagePath, file, { cacheControl: '3600', upsert: false });

      if (uploadError) {
        throw new Error(
          uploadError.message.includes('row-level security')
            ? 'Run supabase/07_multi_tournament_and_logos.sql in Supabase first to enable team logo uploads (or paste an image URL below).'
            : uploadError.message
        );
      }

      const { data: publicUrlData } = supabase.storage
        .from('player-photos')
        .getPublicUrl(storagePath);

      if (publicUrlData?.publicUrl) {
        setEditingTeam((t) => (t ? { ...t, logo_url: publicUrlData.publicUrl } : t));
        setToast({ type: 'success', text: 'Logo uploaded! Click Save Team to apply.' });
      }
    } catch (err) {
      setToast({ type: 'error', text: err.message || 'Could not upload logo.' });
    } finally {
      setLogoUploading(false);
      e.target.value = '';
    }
  };

  const handleSaveTeam = async (e) => {
    e.preventDefault();
    if (!editingTeam) return;
    const baseParams = {
      p_team_id: editingTeam.id || null,
      p_name: editingTeam.name,
      p_short_code: editingTeam.short_code,
      p_color_hex: editingTeam.color_hex || '#F5C400',
      p_initial_budget: Number(editingTeam.initial_budget) || 100000,
      p_budget_remaining: Number(editingTeam.budget_remaining),
      p_display_order: Number(editingTeam.display_order) || 1,
    };

    const params = multiTournamentReady
      ? {
          ...baseParams,
          p_logo_url: editingTeam.logo_url?.trim() || null,
          p_tournament_id: activeTournament?.id || null,
        }
      : baseParams;

    const res = await runRpc(
      'admin_save_team',
      params,
      editingTeam.id ? 'Team updated.' : 'Team created.'
    );
    if (res) setEditingTeam(null);
  };

  const openCaptainModal = (team) => {
    const existingPlayer = players.find((p) => p.id === team.captain_player_id);
    setCaptainModal({
      team,
      playerId: team.captain_player_id || '',
      customName: team.captain_name || existingPlayer?.full_name || '',
      price: existingPlayer?.sold_price ?? 0,
      lockInSquad: true,
      search: '',
    });
  };

  const handleSaveCaptain = async (e) => {
    e.preventDefault();
    if (!captainModal) return;
    const res = await runRpc(
      'admin_assign_captain',
      {
        p_team_id: captainModal.team.id,
        p_captain_player_id: captainModal.playerId || null,
        p_captain_name: captainModal.customName?.trim() || null,
        p_captain_price: Number(captainModal.price) || 0,
        p_lock_in_squad: Boolean(captainModal.lockInSquad),
      },
      `Captain updated for ${captainModal.team.name}!`
    );
    if (res) setCaptainModal(null);
  };

  const handleClearCaptain = async () => {
    if (!captainModal) return;
    const res = await runRpc(
      'admin_assign_captain',
      {
        p_team_id: captainModal.team.id,
        p_captain_player_id: null,
        p_captain_name: null,
        p_captain_price: 0,
        p_lock_in_squad: false,
      },
      `Cleared captain for ${captainModal.team.name}.`
    );
    if (res) setCaptainModal(null);
  };

  const handleCreateTournament = async (e) => {
    e.preventDefault();
    if (!newTournamentModal) return;
    const created = await runRpc(
      'admin_create_tournament',
      {
        p_name: newTournamentModal.name,
        p_currency_label: newTournamentModal.currency_label || 'Pts',
        p_default_budget: Number(newTournamentModal.default_budget) || 100000,
        p_min_squad_size: Number(newTournamentModal.min_squad_size) || 11,
        p_max_squad_size: Number(newTournamentModal.max_squad_size) || 15,
        p_default_base_price: Number(newTournamentModal.default_base_price) || 100,
        p_increment_threshold: Number(newTournamentModal.increment_threshold) || 500,
        p_increment_low: Number(newTournamentModal.increment_low) || 50,
        p_increment_high: Number(newTournamentModal.increment_high) || 100,
        p_initial_timer_seconds: Number(newTournamentModal.initial_timer_seconds) || 30,
        p_bid_reset_seconds: Number(newTournamentModal.bid_reset_seconds) || 15,
        p_allow_owner_bidding: Boolean(newTournamentModal.allow_owner_bidding),
        p_activate: Boolean(newTournamentModal.activate),
        p_starter_teams: Number(newTournamentModal.starter_teams) || 0,
      },
      `Tournament "${newTournamentModal.name}" created!`
    );
    if (created?.id) {
      setSelectedTournamentId(created.id);
      setNewTournamentModal(null);
      setTab('teams');
    }
  };

  const handleExcelUpload = async (e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setToast({ type: '', text: '' });
    try {
      const parsed = await parsePlayersWorkbook(file, settings?.default_base_price || 100);
      setImportPreview({ ...parsed, fileName: file.name });
    } catch (err) {
      setToast({ type: 'error', text: err.message || 'Could not read Excel file.' });
    } finally {
      e.target.value = '';
    }
  };

  if (loading) {
    return (
      <div className="container">
        <LoadingState message="Loading Admin Control Room..." />
      </div>
    );
  }

  if (error) {
    return (
      <div className="container">
        <ErrorState message={error} onRetry={refresh} />
      </div>
    );
  }

  const totalSec = leadingTeam
    ? settings?.bid_reset_seconds || 15
    : settings?.initial_timer_seconds || 30;

  return (
    <div className="container stack">
      <BroadcastHero
        eyebrow="Organizer Control Room"
        title={settings?.tournament_name || 'Tournament Control Room'}
        subtitle={`Full visibility across ${teams.length} team(s), purses, custom logos, live bids, and multiple tournaments.`}
        rightContent={
          <div className="row">
            <span className="badge badge-gold">Pending: {pendingCount}</span>
            <span className="badge badge-volt">Pool: {approvedAvailable.length}</span>
            <span className="badge badge-green">Sold: {soldPlayers.length}</span>
            <span className="badge badge-magenta">Unsold: {unsoldPlayers.length}</span>
          </div>
        }
      />

      {!multiTournamentReady && (
        <div className="alert alert-warning">
          <strong>Database Upgrade Needed for Multi-Tournament &amp; Team Logos:</strong> Run{' '}
          <code>supabase/07_multi_tournament_and_logos.sql</code> once in your Supabase SQL Editor
          to unlock creating multiple tournaments and uploading custom team logos.
        </div>
      )}

      {multiTournamentReady && tournaments.length > 0 && (
        <div className="card-dark cpl-admin-tournament-bar">
          <div className="row" style={{ flex: '1 1 320px' }}>
            <span className="badge badge-volt">Managing Tournament</span>
            <select
              className="select"
              style={{ maxWidth: 320 }}
              aria-label="Select tournament to manage"
              value={activeTournament?.id || ''}
              onChange={(e) => {
                setSelectedTournamentId(e.target.value);
                setSettingsForm(null);
                setAllBudgetInput('');
              }}
            >
              {tournaments.map((t) => (
                <option key={t.id} value={t.id}>
                  {t.name} {t.is_active ? '★ (ACTIVE LIVE)' : '(Standby)'}
                </option>
              ))}
            </select>
            {activeTournament && !activeTournament.is_active && (
              <button
                type="button"
                className="btn btn-volt btn-sm"
                disabled={busy}
                onClick={() =>
                  runRpc(
                    'admin_set_active_tournament',
                    { p_tournament_id: activeTournament.id },
                    `${activeTournament.name} is now the active live tournament!`
                  )
                }
              >
                Set Active Live
              </button>
            )}
          </div>

          <div className="row">
            <button
              type="button"
              className="btn btn-primary btn-sm"
              onClick={() => setNewTournamentModal(createDefaultTournamentForm())}
            >
              + New Tournament
            </button>
            <button
              type="button"
              className="btn btn-sm"
              onClick={() => setTab('tournaments')}
            >
              All Tournaments ({tournaments.length})
            </button>
          </div>
        </div>
      )}

      {toast.text && (
        <div className={`alert ${toast.type === 'error' ? 'alert-error' : 'alert-success'}`}>
          {toast.text}
        </div>
      )}

      <div className="cpl-admin-layout">
        {/* Clean Sidebar */}
        <aside className="card-dark cpl-admin-sidebar" aria-label="Admin sections">
          {TABS.map((item) => (
            <button
              key={item.id}
              type="button"
              className={`cpl-admin-nav-btn ${tab === item.id ? 'active' : ''}`}
              onClick={() => setTab(item.id)}
            >
              <span>{item.label}</span>
              {item.id === 'players' && pendingCount > 0 && (
                <span className="badge badge-gold">{pendingCount}</span>
              )}
              {item.id === 'teams' && (
                <span className="badge">{teams.length}</span>
              )}
            </button>
          ))}
        </aside>

        {/* Main Panel */}
        <div className="cpl-admin-content">
          {/* ======================== TAB 0: COMMAND OVERVIEW ======================== */}
          {tab === 'overview' && (
            <>
              <section className="cpl-admin-kpi-grid">
                <div className="cpl-admin-kpi-card">
                  <span className="cpl-admin-kpi-label">Franchise Teams</span>
                  <span className="cpl-admin-kpi-value" style={{ color: 'var(--cpl-volt)' }}>
                    {teams.length}
                  </span>
                  <span className="muted" style={{ fontSize: '0.8rem' }}>
                    {Object.keys(ownerEmailsByTeamId).length} with assigned owners
                  </span>
                </div>

                <div className="cpl-admin-kpi-card">
                  <span className="cpl-admin-kpi-label">League Purse Left</span>
                  <span className="cpl-admin-kpi-value" style={{ color: 'var(--cpl-gold)' }}>
                    {formatPoints(budgetSummary.totalRemaining, currency)}
                  </span>
                  <span className="muted" style={{ fontSize: '0.8rem' }}>
                    Spent {formatPoints(budgetSummary.totalSpent, currency)} of{' '}
                    {formatPoints(budgetSummary.totalInitial, currency)}
                  </span>
                </div>

                <div className="cpl-admin-kpi-card">
                  <span className="cpl-admin-kpi-label">Player Progress</span>
                  <span className="cpl-admin-kpi-value">
                    {soldPlayers.length}/{players.filter((p) => p.approval_status === 'approved').length}
                  </span>
                  <span className="muted" style={{ fontSize: '0.8rem' }}>
                    {approvedAvailable.length} available • {unsoldPlayers.length} unsold •{' '}
                    {pendingCount} pending
                  </span>
                </div>

                <div className="cpl-admin-kpi-card">
                  <span className="cpl-admin-kpi-label">Auction Engine</span>
                  <span
                    className="cpl-admin-kpi-value"
                    style={{
                      color:
                        auctionState?.status === 'live'
                          ? 'var(--cpl-volt)'
                          : auctionState?.status === 'paused'
                            ? 'var(--cpl-gold)'
                            : '#ffffff',
                    }}
                  >
                    {(auctionState?.status || 'idle').toUpperCase()}
                  </span>
                  <span className="muted" style={{ fontSize: '0.8rem' }}>
                    {currentPlayer
                      ? `${currentPlayer.full_name} • ${formatPoints(auctionState?.current_bid, currency)}`
                      : 'Ready for next player'}
                  </span>
                </div>
              </section>

              <section className="card-dark stack">
                <div className="row-between">
                  <div>
                    <h2 style={{ margin: 0 }}>All Teams, Purses &amp; Bought Squads</h2>
                    <p className="muted" style={{ margin: 0 }}>
                      Real-time overview of every team&apos;s logo, remaining purse, max safe bid,
                      assigned owner, and bought players.
                    </p>
                  </div>
                  <div className="row">
                    <button
                      type="button"
                      className="btn btn-primary btn-sm"
                      onClick={() => setTab('live')}
                    >
                      Open Live Auction →
                    </button>
                    <button
                      type="button"
                      className="btn btn-sm"
                      onClick={() => setTab('teams')}
                    >
                      Edit Teams &amp; Logos
                    </button>
                  </div>
                </div>

                {teams.length === 0 ? (
                  <EmptyState
                    title="No Teams Created Yet"
                    description="Create your 6 custom teams (or any count) with your own names, logos, and budgets."
                    action={
                      <div className="row">
                        {multiTournamentReady && (
                          <button
                            type="button"
                            className="btn btn-primary"
                            disabled={busy}
                            onClick={() =>
                              runRpc(
                                'admin_setup_default_teams',
                                withTournament({
                                  p_count: 6,
                                  p_budget: Number(settings?.default_budget) || 100000,
                                }),
                                'Created 6 starter teams! Now customize their names, logos, and budgets.'
                              )
                            }
                          >
                            + Quick Setup 6 Teams
                          </button>
                        )}
                        <button
                          type="button"
                          className="btn btn-volt"
                          onClick={() => setTab('teams')}
                        >
                          Manage Teams
                        </button>
                      </div>
                    }
                  />
                ) : (
                  <div className="grid-2">
                    {teams.map((t) => {
                      const squad = players.filter(
                        (p) => p.sold_team_id === t.id && p.auction_status === 'sold'
                      );
                      const spent = squad.reduce((sum, p) => sum + Number(p.sold_price || 0), 0);
                      const initialBudget = Math.max(1, Number(t.initial_budget || 1));
                      const remainingPct = Math.min(
                        100,
                        Math.max(0, Math.round((Number(t.budget_remaining || 0) / initialBudget) * 100))
                      );
                      const reserve = getTeamReserveInfo(t, squad.length, settings);
                      const owners = ownerEmailsByTeamId[t.id] || [];

                      return (
                        <div
                          key={t.id}
                          className="card stack"
                          style={{
                            borderColor: `${t.color_hex}66`,
                            boxShadow: `inset 0 2px 0 ${t.color_hex}`,
                          }}
                        >
                          <div className="row-between">
                            <div className="row">
                              <TeamCrest
                                shortCode={t.short_code}
                                colorHex={t.color_hex}
                                logoUrl={t.logo_url}
                                size="md"
                                title={t.name}
                              />
                              <div>
                                <h3 style={{ margin: 0 }}>{t.name}</h3>
                                <div className="muted" style={{ fontSize: '0.78rem' }}>
                                  Code: {t.short_code} • Squad: {squad.length}/
                                  {settings?.max_squad_size || 15} (min{' '}
                                  {settings?.min_squad_size || 11})
                                </div>
                              </div>
                            </div>

                            <div style={{ textAlign: 'right' }}>
                              <div className="cpl-money" style={{ fontSize: '1.45rem', lineHeight: 1 }}>
                                {formatPoints(t.budget_remaining, currency)}
                              </div>
                              <div className="muted" style={{ fontSize: '0.75rem' }}>
                                Spent: {formatPoints(spent, currency)}
                              </div>
                            </div>
                          </div>

                          <div className="cpl-purse-bar-track" title={`${remainingPct}% purse left`}>
                            <div
                              className="cpl-purse-bar-fill"
                              style={{
                                width: `${remainingPct}%`,
                                background: t.color_hex || 'var(--cpl-gold)',
                              }}
                            />
                          </div>

                          <div className="row-between" style={{ fontSize: '0.78rem' }}>
                            <span className="muted">
                              Captain:{' '}
                              <strong style={{ color: t.captain_name ? 'var(--cpl-gold)' : '#fff' }}>
                                {t.captain_name || 'Unassigned'}
                              </strong>
                            </span>
                            <span className="muted">
                              Max Safe Bid:{' '}
                              <strong style={{ color: 'var(--cpl-volt)' }}>
                                {formatPoints(reserve.maxSafeBid, currency)}
                              </strong>
                            </span>
                          </div>
                          <div className="muted" style={{ fontSize: '0.78rem' }}>
                            Owner Login:{' '}
                            <strong style={{ color: '#fff' }}>
                              {owners.length > 0 ? owners.join(', ') : 'Unassigned'}
                            </strong>
                          </div>

                          {squad.length === 0 ? (
                            <div className="muted" style={{ fontSize: '0.82rem' }}>
                              No players bought yet.
                            </div>
                          ) : (
                            <div className="cpl-overview-squad-list">
                              {squad.map((p, idx) => (
                                <div key={p.id} className="cpl-overview-squad-row">
                                  <span>
                                    <span className="muted">{idx + 1}.</span>{' '}
                                    <strong>{p.full_name}</strong>{' '}
                                    {(p.is_captain || p.id === t.captain_player_id) && (
                                      <span className="badge badge-gold" style={{ padding: '1px 6px', fontSize: '0.68rem' }}>
                                        C
                                      </span>
                                    )}{' '}
                                    <span className="muted">({p.role})</span>
                                  </span>
                                  <span className="cpl-money" style={{ fontSize: '1.05rem' }}>
                                    {formatPoints(p.sold_price, currency)}
                                  </span>
                                </div>
                              ))}
                            </div>
                          )}

                          <div className="row">
                            <button
                              type="button"
                              className="btn btn-sm btn-primary"
                              onClick={() => openCaptainModal(t)}
                            >
                              {t.captain_name ? 'Change Captain' : '+ Assign Captain'}
                            </button>
                            <button
                              type="button"
                              className="btn btn-sm"
                              onClick={() => {
                                setEditingTeam({ ...t });
                              }}
                            >
                              Edit Name / Logo / Purse
                            </button>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}
              </section>

              {/* Live Bid Ticker + Recent Auction Outcomes */}
              <div className="grid-2">
                <section className="card-dark stack">
                  <h3 style={{ margin: 0 }}>Recent Bids ({bids.length})</h3>
                  {bids.length === 0 ? (
                    <p className="muted" style={{ margin: 0 }}>
                      No bids placed in this tournament yet.
                    </p>
                  ) : (
                    <div className="cpl-overview-squad-list">
                      {bids.slice(0, 12).map((b) => {
                        const bTeam = teams.find((t) => t.id === b.team_id);
                        const bPlayer = players.find((p) => p.id === b.player_id);
                        return (
                          <div key={b.id} className="cpl-overview-squad-row">
                            <span className="row" style={{ gap: 8 }}>
                              {bTeam && (
                                <TeamCrest
                                  shortCode={bTeam.short_code}
                                  colorHex={bTeam.color_hex}
                                  logoUrl={bTeam.logo_url}
                                  size="sm"
                                />
                              )}
                              <span>
                                <strong>{bTeam?.name || 'Team'}</strong> →{' '}
                                <span className="muted">{bPlayer?.full_name || 'Player'}</span>
                              </span>
                            </span>
                            <span className="cpl-money" style={{ fontSize: '1.1rem' }}>
                              {formatPoints(b.amount, currency)}
                            </span>
                          </div>
                        );
                      })}
                    </div>
                  )}
                </section>

                <section className="card-dark stack">
                  <h3 style={{ margin: 0 }}>Recent Sales &amp; Unsold Log</h3>
                  {auctionLogs.length === 0 ? (
                    <p className="muted" style={{ margin: 0 }}>
                      Completed player rounds will appear here.
                    </p>
                  ) : (
                    <div className="cpl-overview-squad-list">
                      {auctionLogs.slice(0, 12).map((log) => {
                        const lPlayer = players.find((p) => p.id === log.player_id);
                        const lTeam = teams.find((t) => t.id === log.team_id);
                        return (
                          <div key={log.id} className="cpl-overview-squad-row">
                            <span className="row" style={{ gap: 8 }}>
                              <span
                                className={`badge ${
                                  log.action === 'sold' ? 'badge-green' : 'badge-magenta'
                                }`}
                              >
                                {log.action.toUpperCase()}
                              </span>
                              <span>
                                <strong>{lPlayer?.full_name || 'Player'}</strong>
                                {lTeam ? ` → ${lTeam.name}` : ''}
                              </span>
                            </span>
                            {log.action === 'sold' ? (
                              <span className="cpl-money" style={{ fontSize: '1.1rem' }}>
                                {formatPoints(log.amount, currency)}
                              </span>
                            ) : (
                              <span className="muted">—</span>
                            )}
                          </div>
                        );
                      })}
                    </div>
                  )}
                </section>
              </div>
            </>
          )}

          {/* ======================== TAB 1: LIVE AUCTION ======================== */}
          {tab === 'live' && (
            <>
              <section className="card-dark stack">
                <div className="row-between">
                  <h2 style={{ margin: 0 }}>Round Launcher</h2>
                  <span
                    className={`badge ${
                      auctionState?.status === 'live'
                        ? 'badge-volt'
                        : auctionState?.status === 'paused'
                          ? 'badge-gold'
                          : ''
                    }`}
                  >
                    State: {auctionState?.status?.toUpperCase() || 'IDLE'}
                  </span>
                </div>

                {!auctionState || auctionState?.status === 'idle' ? (
                  <div className="row">
                    <select
                      className="select"
                      style={{ flex: '1 1 260px' }}
                      value={manualPlayerId}
                      onChange={(e) => setManualPlayerId(e.target.value)}
                    >
                      <option value="">
                        -- Select next player manually ({approvedAvailable.length} ready) --
                      </option>
                      {approvedAvailable.map((p) => (
                        <option key={p.id} value={p.id}>
                          {p.is_marquee ? '★ ' : ''}
                          {p.full_name} ({p.role}
                          {p.skill_rating ? ` • ${p.skill_rating}/10` : ''}
                          {p.legal_bowling_action && p.legal_bowling_action !== 'N/A'
                            ? ` • No-Jerk: ${p.legal_bowling_action}`
                            : ''}
                          {` • Base ${p.base_price}`})
                        </option>
                      ))}
                    </select>
                    <button
                      type="button"
                      className="btn btn-primary"
                      disabled={busy || !manualPlayerId}
                      onClick={() =>
                        runRpc(
                          'admin_start_player',
                          withTournament({ p_player_id: manualPlayerId, p_random: false }),
                          'Player is now live on the block!'
                        )
                      }
                    >
                      Start Selected
                    </button>
                    <button
                      type="button"
                      className="btn btn-volt"
                      disabled={busy || approvedAvailable.length === 0}
                      onClick={() =>
                        runRpc(
                          'admin_start_player',
                          withTournament({ p_player_id: null, p_random: true }),
                          'Random player is now live!'
                        )
                      }
                    >
                      Pick Random Player
                    </button>
                    <button
                      type="button"
                      className="btn"
                      disabled={busy}
                      onClick={() =>
                        openConfirm({
                          title: 'Undo Last Sale / Unsold?',
                          body: 'This will revert the most recent Sold or Unsold decision, refund any deducted team purse, and return the player to the available pool.',
                          dangerLabel: 'Undo Last Result',
                          onConfirm: () =>
                            runRpc(
                              'admin_undo_last_outcome',
                              withTournament({}),
                              'Last result undone.'
                            ),
                        })
                      }
                    >
                      Undo Last Sale/Unsold
                    </button>
                  </div>
                ) : (
                  <div className="row">
                    {auctionState?.status === 'live' ? (
                      <button
                        type="button"
                        className="btn"
                        disabled={busy}
                        onClick={() =>
                          runRpc('admin_pause_auction', withTournament({}), 'Timer paused.')
                        }
                      >
                        Pause Timer
                      </button>
                    ) : (
                      <button
                        type="button"
                        className="btn btn-volt"
                        disabled={busy}
                        onClick={() =>
                          runRpc('admin_resume_auction', withTournament({}), 'Timer resumed.')
                        }
                      >
                        Resume Timer
                      </button>
                    )}

                    <button
                      type="button"
                      className="btn"
                      disabled={busy || !leadingTeam}
                      onClick={() =>
                        runRpc('admin_undo_last_bid', withTournament({}), 'Last bid undone.')
                      }
                    >
                      Undo Last Bid
                    </button>

                    <button
                      type="button"
                      className="btn btn-success"
                      disabled={busy || !leadingTeam}
                      onClick={() =>
                        runRpc('admin_mark_sold', withTournament({}), 'Player marked SOLD!')
                      }
                    >
                      Confirm SOLD ({formatPoints(auctionState?.current_bid, currency)})
                    </button>

                    <button
                      type="button"
                      className="btn btn-magenta"
                      disabled={busy}
                      onClick={() =>
                        runRpc('admin_mark_unsold', withTournament({}), 'Player marked UNSOLD.')
                      }
                    >
                      Mark UNSOLD
                    </button>

                    {!leadingTeam && (
                      <button
                        type="button"
                        className="btn"
                        disabled={busy}
                        onClick={() =>
                          runRpc(
                            'admin_cancel_round',
                            withTournament({}),
                            'Round cancelled; player returned to pool.'
                          )
                        }
                      >
                        Cancel Round
                      </button>
                    )}
                  </div>
                )}
              </section>

              {currentPlayer && auctionState?.status !== 'idle' && (
                <div className="cpl-admin-live-grid">
                  <PlayerCoverCard player={currentPlayer} currencyLabel={currency} compact />

                  <section className="card-dark stack">
                    <div className="row-between">
                      <div>
                        <div className="muted" style={{ fontSize: '0.78rem', textTransform: 'uppercase' }}>
                          {leadingTeam ? 'Current Highest Bid' : 'Base Price'}
                        </div>
                        <div className="cpl-money" style={{ fontSize: '3.2rem', lineHeight: 0.9 }}>
                          {formatPoints(auctionState.current_bid, currency)}
                        </div>
                        <div style={{ marginTop: 8 }}>
                          {leadingTeam ? (
                            <span className="badge badge-gold">
                              Leading: {leadingTeam.name} ({leadingTeam.short_code})
                            </span>
                          ) : (
                            <span className="badge">No bids yet</span>
                          )}
                        </div>
                      </div>

                      <CircularTimer
                        remainingMs={remainingMs}
                        totalSeconds={totalSec}
                        status={auctionState.status}
                        size={130}
                      />
                    </div>

                    <div>
                      <h3 style={{ marginBottom: 8 }}>
                        Auctioneer Floor Bid — Next: {formatPoints(nextBid, currency)}
                      </h3>
                      <div className="cpl-admin-paddle-grid">
                        {teams.map((t) => {
                          const count = players.filter(
                            (p) => p.sold_team_id === t.id && p.auction_status === 'sold'
                          ).length;
                          const info = getTeamReserveInfo(t, count, settings);
                          const isLead = leadingTeam?.id === t.id;
                          const disabled =
                            busy ||
                            auctionState.status !== 'live' ||
                            remainingMs <= 0 ||
                            isLead ||
                            info.isFull ||
                            nextBid > t.budget_remaining ||
                            nextBid > info.maxSafeBid;

                          return (
                            <button
                              key={t.id}
                              type="button"
                              className="cpl-admin-paddle-btn"
                              style={{ borderColor: isLead ? t.color_hex : undefined }}
                              disabled={disabled}
                              onClick={() =>
                                runRpc(
                                  'place_bid',
                                  withTournament({ p_team_id: t.id, p_bid_amount: nextBid }),
                                  `Bid ${formatPoints(nextBid, currency)} placed for ${t.name}`
                                )
                              }
                            >
                              <div className="row-between" style={{ width: '100%' }}>
                                <span className="row" style={{ gap: 8 }}>
                                  <TeamCrest
                                    shortCode={t.short_code}
                                    colorHex={t.color_hex}
                                    logoUrl={t.logo_url}
                                    size="sm"
                                  />
                                  <strong>{t.name}</strong>
                                </span>
                                <span className="muted" style={{ fontSize: '0.76rem' }}>
                                  {count}/{settings?.max_squad_size || 15}
                                </span>
                              </div>
                              <div className="row-between" style={{ width: '100%', fontSize: '0.8rem' }}>
                                <span className="cpl-money" style={{ fontSize: '1.15rem' }}>
                                  {Number(t.budget_remaining).toLocaleString('en-IN')}
                                </span>
                                <span className="muted">
                                  {isLead
                                    ? 'LEADING'
                                    : info.isFull
                                      ? 'FULL'
                                      : nextBid > info.maxSafeBid
                                        ? 'MAX RESERVE'
                                        : `Bid ${nextBid}`}
                                </span>
                              </div>
                            </button>
                          );
                        })}
                      </div>
                    </div>
                  </section>
                </div>
              )}

              <div className="grid-2">
                <section className="card-dark stack">
                  <div className="row-between">
                    <h3 style={{ margin: 0 }}>Unsold Pool ({unsoldPlayers.length})</h3>
                    <button
                      type="button"
                      className="btn btn-sm btn-volt"
                      disabled={busy || unsoldPlayers.length === 0}
                      onClick={() =>
                        openConfirm({
                          title: 'Re-auction All Unsold Players?',
                          body: `This will move all ${unsoldPlayers.length} unsold player(s) into the available bidding pool.`,
                          dangerLabel: 'Re-open All',
                          onConfirm: () =>
                            runRpc(
                              'admin_reauction_unsold',
                              withTournament({ p_player_id: null }),
                              'All unsold players moved into the available bidding pool.'
                            ),
                        })
                      }
                    >
                      Re-auction All
                    </button>
                  </div>
                  <div className="divider" />
                  <div className="row-between" style={{ gap: 12, flexWrap: 'wrap' }}>
                    <div>
                      <strong>Re-auction Previously Sold Players ({soldPlayers.length})</strong>
                      <p className="muted" style={{ margin: '4px 0 0', fontSize: '.82rem' }}>Refunds each team, returns sold players to the available pool, and preserves the old bidding history.</p>
                    </div>
                    <button
                      type="button"
                      className="btn btn-sm btn-danger"
                      disabled={busy || soldPlayers.length === 0 || auctionState?.status !== 'idle'}
                      onClick={() => openConfirm({
                        title: 'Refund & Re-auction All Sold Players?',
                        body: `This will refund the original sale amount for ${soldPlayers.length} sold player(s), move them into the Unsold Pool, and keep their old bid records as history. You can then re-auction them from the Unsold Pool.`,
                        requireText: 'REFUND AND RE-AUCTION',
                        dangerLabel: 'Refund & Re-auction',
                        onConfirm: () => runRpc('admin_reauction_sold', withTournament({}), 'All sold players moved to the Unsold Pool and team purses refunded.'),
                      })}
                    >
                      Refund & Re-auction Sold
                    </button>
                  </div>
                  {unsoldPlayers.length === 0 ? (
                    <p className="muted" style={{ margin: 0 }}>
                      No unsold players right now.
                    </p>
                  ) : (
                    <div className="stack">
                      {unsoldPlayers.map((p) => (
                        <div key={p.id} className="row-between">
                          <span>
                            <strong>{p.full_name}</strong>{' '}
                            <span className="muted">({p.role})</span>
                          </span>
                          <button
                            type="button"
                            className="btn btn-sm"
                            disabled={busy}
                            onClick={() =>
                              runRpc(
                                'admin_reauction_unsold',
                                withTournament({ p_player_id: p.id }),
                                `${p.full_name} returned to available pool.`
                              )
                            }
                          >
                            Re-open
                          </button>
                        </div>
                      ))}
                    </div>
                  )}
                </section>

                <section
                  className="card-dark stack"
                  style={{ borderColor: 'rgba(255, 59, 92, 0.45)' }}
                >
                  <h3 style={{ margin: 0, color: '#FF8FA3' }}>Danger Zone</h3>
                  <p className="muted" style={{ margin: 0 }}>
                    Resetting this tournament clears all bids, sales, and unsold marks for{' '}
                    <strong>{settings?.tournament_name}</strong>, and restores each team&apos;s
                    purse to its initial budget. Player profiles remain saved.
                  </p>
                  <div>
                    <button
                      type="button"
                      className="btn btn-danger"
                      disabled={busy}
                      onClick={() =>
                        openConfirm({
                          title: `Reset ${settings?.tournament_name}?`,
                          body: 'Type RESET AUCTION below to confirm resetting all bids, sales, and team budgets for this tournament.',
                          requireText: 'RESET AUCTION',
                          dangerLabel: 'Reset Tournament Auction',
                          onConfirm: () =>
                            runRpc(
                              'admin_reset_auction',
                              withTournament({ p_confirmation: 'RESET AUCTION' }),
                              'Auction reset complete.'
                            ),
                        })
                      }
                    >
                      Reset Auction
                    </button>
                  </div>
                </section>
              </div>
            </>
          )}

          {/* ======================== TAB 2: TEAMS, LOGOS & BUDGETS ======================== */}
          {tab === 'teams' && (
            <>
              <section className="card-dark stack">
                <div className="row-between">
                  <div>
                    <h2 style={{ margin: 0 }}>Teams, Custom Logos &amp; Purse Budgeting</h2>
                    <p className="muted" style={{ margin: 0 }}>
                      Create 6 teams (or any number), set custom names, upload logos, and configure
                      per-team or equal purses.
                    </p>
                  </div>
                  <div className="row">
                    {multiTournamentReady && (
                      <button
                        type="button"
                        className="btn btn-volt btn-sm"
                        disabled={busy}
                        onClick={() =>
                          openConfirm({
                            title: 'Add 6 Starter Teams?',
                            body: `Creates 6 editable teams in "${settings?.tournament_name}" with ${Number(effectiveAllBudget) || settings?.default_budget || 100000} ${currency} purse each. You can rename them and upload logos right after.`,
                            dangerLabel: 'Create 6 Teams',
                            onConfirm: () =>
                              runRpc(
                                'admin_setup_default_teams',
                                withTournament({
                                  p_count: 6,
                                  p_budget:
                                    Number(effectiveAllBudget) ||
                                    settings?.default_budget ||
                                    100000,
                                }),
                                'Added 6 teams! Click Edit on any team to set your custom name, logo, and purse.'
                              ),
                          })
                        }
                      >
                        + Quick Add 6 Teams
                      </button>
                    )}
                    <button
                      type="button"
                      className="btn btn-primary btn-sm"
                      onClick={() =>
                        setEditingTeam({
                          id: null,
                          name: '',
                          short_code: '',
                          color_hex: '#F5C400',
                          logo_url: '',
                          initial_budget: settings?.default_budget || 100000,
                          budget_remaining: settings?.default_budget || 100000,
                          display_order: teams.length + 1,
                        })
                      }
                    >
                      + Add Custom Team
                    </button>
                  </div>
                </div>

                {/* Equal Purse Setter + League Budget Summary */}
                <div className="row-between">
                  <div className="row">
                    <input
                      type="number"
                      className="input"
                      style={{ maxWidth: 200 }}
                      value={effectiveAllBudget}
                      onChange={(e) => setAllBudgetInput(e.target.value)}
                      min={100}
                      aria-label="Bulk team purse"
                    />
                    <button
                      type="button"
                      className="btn btn-volt"
                      disabled={busy || teams.length === 0}
                      onClick={() =>
                        openConfirm({
                          title: 'Apply Purse to All Teams?',
                          body: `Sets initial purse of all ${teams.length} team(s) in this tournament to ${effectiveAllBudget} ${currency} and recalculates remaining purse after current sales.`,
                          dangerLabel: 'Apply Purse',
                          onConfirm: () =>
                            runRpc(
                              'admin_apply_budget_to_all',
                              withTournament({ p_budget: Number(effectiveAllBudget) }),
                              'Updated purses for all teams.'
                            ),
                        })
                      }
                    >
                      Set Purse for All Teams
                    </button>
                  </div>

                  <div className="row">
                    <span className="badge badge-gold">
                      Total Purse: {formatPoints(budgetSummary.totalInitial, currency)}
                    </span>
                    <span className="badge badge-volt">
                      Remaining: {formatPoints(budgetSummary.totalRemaining, currency)}
                    </span>
                  </div>
                </div>

                {teams.length === 0 ? (
                  <EmptyState
                    title="No Teams Created Yet"
                    description="Click '+ Quick Add 6 Teams' to scaffold 6 teams instantly, or '+ Add Custom Team' to build them one by one with custom names, logos, and budgets."
                    action={
                      <div className="row">
                        {multiTournamentReady && (
                          <button
                            type="button"
                            className="btn btn-volt"
                            disabled={busy}
                            onClick={() =>
                              runRpc(
                                'admin_setup_default_teams',
                                withTournament({
                                  p_count: 6,
                                  p_budget:
                                    Number(effectiveAllBudget) ||
                                    settings?.default_budget ||
                                    100000,
                                }),
                                'Created 6 starter teams!'
                              )
                            }
                          >
                            + Quick Setup 6 Teams
                          </button>
                        )}
                        <button
                          type="button"
                          className="btn btn-primary"
                          onClick={() =>
                            setEditingTeam({
                              id: null,
                              name: '',
                              short_code: '',
                              color_hex: '#F5C400',
                              logo_url: '',
                              initial_budget: settings?.default_budget || 100000,
                              budget_remaining: settings?.default_budget || 100000,
                              display_order: 1,
                            })
                          }
                        >
                          + Create First Team
                        </button>
                      </div>
                    }
                  />
                ) : (
                  <div className="grid-2">
                    {teams.map((t) => {
                      const squad = players.filter(
                        (p) => p.sold_team_id === t.id && p.auction_status === 'sold'
                      );
                      const spent = squad.reduce((sum, p) => sum + Number(p.sold_price || 0), 0);
                      const initialBudget = Math.max(1, Number(t.initial_budget || 1));
                      const remainingPct = Math.min(
                        100,
                        Math.max(0, Math.round((Number(t.budget_remaining || 0) / initialBudget) * 100))
                      );
                      const owners = ownerEmailsByTeamId[t.id] || [];

                      return (
                        <div
                          key={t.id}
                          className="card stack"
                          style={{
                            borderColor: `${t.color_hex}66`,
                            boxShadow: `inset 0 2px 0 ${t.color_hex}`,
                          }}
                        >
                          <div className="row-between">
                            <div className="row">
                              <TeamCrest
                                shortCode={t.short_code}
                                colorHex={t.color_hex}
                                logoUrl={t.logo_url}
                                size="md"
                                title={t.name}
                              />
                              <div>
                                <h3 style={{ margin: 0 }}>{t.name}</h3>
                                <span className="muted" style={{ fontSize: '0.8rem' }}>
                                  Code: {t.short_code} • Squad: {squad.length}/
                                  {settings?.max_squad_size || 15}
                                </span>
                              </div>
                            </div>
                            <div style={{ textAlign: 'right' }}>
                              <div className="cpl-money" style={{ fontSize: '1.5rem' }}>
                                {formatPoints(t.budget_remaining, currency)}
                              </div>
                              <div className="muted" style={{ fontSize: '0.75rem' }}>
                                of {Number(t.initial_budget).toLocaleString('en-IN')} • Spent{' '}
                                {Number(spent).toLocaleString('en-IN')}
                              </div>
                            </div>
                          </div>

                          <div className="cpl-purse-bar-track">
                            <div
                              className="cpl-purse-bar-fill"
                              style={{
                                width: `${remainingPct}%`,
                                background: t.color_hex || 'var(--cpl-gold)',
                              }}
                            />
                          </div>

                          <div className="row-between" style={{ fontSize: '0.8rem' }}>
                            <span className="muted">
                              Captain:{' '}
                              <strong style={{ color: t.captain_name ? 'var(--cpl-gold)' : '#fff' }}>
                                {t.captain_name || 'Not assigned'}
                              </strong>
                            </span>
                            <span className="muted">
                              Owner Login:{' '}
                              <strong style={{ color: '#fff' }}>
                                {owners.length > 0 ? owners.join(', ') : 'Not assigned'}
                              </strong>
                            </span>
                          </div>

                          <div className="row">
                            <button
                              type="button"
                              className="btn btn-sm btn-primary"
                              onClick={() => openCaptainModal(t)}
                            >
                              {t.captain_name ? 'Change Captain' : '+ Assign Captain'}
                            </button>
                            <button
                              type="button"
                              className="btn btn-sm"
                              onClick={() => setEditingTeam({ ...t, logo_url: t.logo_url || '' })}
                            >
                              Edit Name / Logo / Purse
                            </button>
                            <button
                              type="button"
                              className="btn btn-sm btn-danger"
                              onClick={() =>
                                openConfirm({
                                  title: `Delete ${t.name}?`,
                                  body: 'Only teams with zero sold players can be deleted.',
                                  dangerLabel: 'Delete Team',
                                  onConfirm: () =>
                                    runRpc(
                                      'admin_delete_team',
                                      { p_team_id: t.id },
                                      `${t.name} deleted.`
                                    ),
                                })
                              }
                            >
                              Delete
                            </button>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}
              </section>

              {/* Assign Team Owners */}
              <section className="card-dark stack">
                <h2 style={{ margin: 0 }}>Assign Team Owner / Captain Logins (for /team Bidding)</h2>
                <p className="muted" style={{ margin: 0 }}>
                  Use <strong>Assign Captain</strong> on any team card above to set the on-field
                  Captain before the auction. Here, link a registered login email so that owner/captain
                  can place live bids on <code>/team</code> in <strong>{settings?.tournament_name}</strong>.
                </p>

                <form
                  className="row"
                  onSubmit={(e) => {
                    e.preventDefault();
                    runRpc(
                      'admin_assign_user_role',
                      withTournament({
                        p_email: assignEmail,
                        p_role: assignRole,
                        p_team_id: assignRole === 'owner' ? assignTeamId || null : null,
                      }),
                      `Updated role for ${assignEmail}.`
                    );
                  }}
                >
                  <input
                    type="email"
                    className="input"
                    style={{ flex: '1 1 220px' }}
                    required
                    placeholder="owner@college.edu"
                    value={assignEmail}
                    onChange={(e) => setAssignEmail(e.target.value)}
                  />
                  <select
                    className="select"
                    style={{ maxWidth: 150 }}
                    value={assignRole}
                    onChange={(e) => setAssignRole(e.target.value)}
                  >
                    <option value="owner">Team Owner</option>
                    <option value="admin">Admin</option>
                  </select>
                  {assignRole === 'owner' && (
                    <select
                      className="select"
                      style={{ flex: '1 1 200px' }}
                      required
                      value={assignTeamId}
                      onChange={(e) => setAssignTeamId(e.target.value)}
                    >
                      <option value="">-- Select Team --</option>
                      {teams.map((t) => (
                        <option key={t.id} value={t.id}>
                          {t.name}
                        </option>
                      ))}
                    </select>
                  )}
                  <button type="submit" className="btn btn-primary" disabled={busy}>
                    Assign
                  </button>
                </form>

                <div className="table-wrap">
                  <table>
                    <thead>
                      <tr>
                        <th>Email</th>
                        <th>Role</th>
                        <th>Assigned Team ({settings?.tournament_name})</th>
                      </tr>
                    </thead>
                    <tbody>
                      {profiles.map((pr) => {
                        const mappedLink = multiTournamentReady
                          ? teamOwners.find((o) => o.user_id === pr.id)
                          : null;
                        const resolvedTeamId = mappedLink?.team_id || pr.team_id;
                        const t = teams.find((tm) => tm.id === resolvedTeamId);
                        return (
                          <tr key={pr.id}>
                            <td>{pr.email}</td>
                            <td>
                              <span
                                className={`badge ${
                                  pr.role === 'admin' ? 'badge-gold' : 'badge-volt'
                                }`}
                              >
                                {pr.role}
                              </span>
                            </td>
                            <td>{t ? t.name : '—'}</td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              </section>
            </>
          )}

          {/* ======================== TAB 3: PLAYERS & APPROVALS ======================== */}
          {tab === 'players' && (
            <section className="card-dark stack">
              <div className="row-between">
                <h2 style={{ margin: 0 }}>Players &amp; Registrations</h2>
                <button
                  type="button"
                  className="btn btn-primary btn-sm"
                  onClick={() =>
                    setEditingPlayer({
                      id: null,
                      full_name: '',
                      department: '',
                      year_of_study: '1st Year',
                      role: 'Batsman',
                      batting_style: 'Right-hand',
                      bowling_style: 'None',
                      base_price: settings?.default_base_price || 100,
                      approval_status: 'approved',
                      phone: '',
                      email: '',
                      skill_rating: 8,
                      legal_bowling_action: 'N/A',
                      is_marquee: false,
                    })
                  }
                >
                  + Add Player
                </button>
              </div>

              <div className="row-between">
                <div className="row">
                  {[
                    ['pending', `Pending (${pendingCount})`],
                    ['approved', 'Approved'],
                    ['marquee', `Marquee (${players.filter((p) => p.is_marquee).length})`],
                    ['rejected', 'Rejected'],
                    ['sold', 'Sold'],
                    ['unsold', 'Unsold'],
                    ['all', `All (${players.length})`],
                  ].map(([key, label]) => (
                    <button
                      key={key}
                      type="button"
                      className={`btn btn-sm ${playerFilter === key ? 'btn-volt' : ''}`}
                      onClick={() => setPlayerFilter(key)}
                    >
                      {label}
                    </button>
                  ))}
                </div>
                <input
                  className="input"
                  style={{ maxWidth: 260 }}
                  placeholder="Search name, dept, email, phone..."
                  value={playerSearch}
                  onChange={(e) => setPlayerSearch(e.target.value)}
                />
              </div>

              <div className="table-wrap">
                <table>
                  <thead>
                    <tr>
                      <th>Player</th>
                      <th>Role &amp; Skill</th>
                      <th>Bowling Action</th>
                      <th>Contact (Admin)</th>
                      <th>Base</th>
                      <th>Status</th>
                      <th>Actions</th>
                    </tr>
                  </thead>
                  <tbody>
                    {filteredPlayers.length === 0 ? (
                      <tr>
                        <td colSpan={7} className="muted" style={{ textAlign: 'center', padding: 24 }}>
                          No players match this filter.
                        </td>
                      </tr>
                    ) : (
                      filteredPlayers.map((p) => {
                        const contact = contactsMap[p.id] || {};
                        const soldTeam = p.sold_team_id
                          ? teams.find((tm) => tm.id === p.sold_team_id)
                          : null;
                        return (
                          <tr key={p.id}>
                            <td>
                              <strong>
                                {p.is_marquee && (
                                  <span style={{ color: 'var(--cpl-gold)', marginRight: 5 }}>★</span>
                                )}
                                {p.full_name}
                              </strong>
                              {p.is_captain && (
                                <span
                                  className="badge badge-gold"
                                  style={{ marginLeft: 6, padding: '1px 6px', fontSize: '0.68rem' }}
                                >
                                  Captain
                                </span>
                              )}
                              <div className="muted" style={{ fontSize: '0.78rem' }}>
                                {[p.department, p.year_of_study].filter(Boolean).join(' • ')}
                              </div>
                            </td>
                            <td>
                              <div className="row" style={{ gap: 6 }}>
                                <span className="badge badge-volt">{p.role}</span>
                                {p.skill_rating && (
                                  <span className="badge badge-gold">{p.skill_rating}/10</span>
                                )}
                              </div>
                            </td>
                            <td>
                              <span
                                className={`badge ${
                                  p.legal_bowling_action === 'Yes'
                                    ? 'badge-green'
                                    : p.legal_bowling_action === 'No'
                                      ? 'badge-magenta'
                                      : ''
                                }`}
                              >
                                {p.legal_bowling_action || 'N/A'}
                              </span>
                            </td>
                            <td style={{ fontSize: '0.8rem' }}>
                              {contact.email && <div>{contact.email}</div>}
                              {contact.phone && <div className="muted">{contact.phone}</div>}
                              {!contact.email && !contact.phone && '—'}
                            </td>
                            <td>
                              <span className="cpl-money" style={{ fontSize: '1.2rem' }}>
                                {p.base_price}
                              </span>
                            </td>
                            <td>
                              <span
                                className={`badge ${
                                  p.approval_status === 'approved'
                                    ? 'badge-green'
                                    : p.approval_status === 'rejected'
                                      ? 'badge-red'
                                      : 'badge-gold'
                                }`}
                              >
                                {p.approval_status}
                              </span>{' '}
                              <span className="badge">{p.auction_status}</span>
                              {soldTeam && (
                                <div className="muted" style={{ fontSize: '0.74rem', marginTop: 4 }}>
                                  → {soldTeam.name} ({formatPoints(p.sold_price, currency)})
                                </div>
                              )}
                            </td>
                            <td>
                              <div className="row">
                                <button
                                  type="button"
                                  className={`btn btn-sm ${p.is_marquee ? 'btn-primary' : ''}`}
                                  disabled={busy}
                                  onClick={() =>
                                    runRpc(
                                      'admin_toggle_marquee',
                                      { p_player_id: p.id, p_is_marquee: !p.is_marquee },
                                      p.is_marquee
                                        ? `${p.full_name} removed from Marquee.`
                                        : `${p.full_name} marked as ★ Marquee!`
                                    )
                                  }
                                >
                                  {p.is_marquee ? '★ Marquee' : '☆ Marquee'}
                                </button>
                                {p.approval_status !== 'approved' && (
                                  <button
                                    type="button"
                                    className="btn btn-sm btn-success"
                                    disabled={busy}
                                    onClick={() =>
                                      runRpc(
                                        'admin_review_player',
                                        { p_player_id: p.id, p_approval_status: 'approved' },
                                        `${p.full_name} approved.`
                                      )
                                    }
                                  >
                                    Approve
                                  </button>
                                )}
                                {p.approval_status === 'pending' && (
                                  <button
                                    type="button"
                                    className="btn btn-sm btn-danger"
                                    disabled={busy}
                                    onClick={() =>
                                      runRpc(
                                        'admin_review_player',
                                        { p_player_id: p.id, p_approval_status: 'rejected' },
                                        `${p.full_name} rejected.`
                                      )
                                    }
                                  >
                                    Reject
                                  </button>
                                )}
                                <button
                                  type="button"
                                  className="btn btn-sm"
                                  onClick={() =>
                                    setEditingPlayer({
                                      ...p,
                                      phone: contact.phone || '',
                                      email: contact.email || '',
                                    })
                                  }
                                >
                                  Edit
                                </button>
                                <button
                                  type="button"
                                  className="btn btn-sm btn-danger"
                                  onClick={() =>
                                    openConfirm({
                                      title: `Delete ${p.full_name}?`,
                                      body: 'This permanently deletes the player record.',
                                      dangerLabel: 'Delete Player',
                                      onConfirm: () =>
                                        runRpc(
                                          'admin_delete_player',
                                          { p_player_id: p.id },
                                          `${p.full_name} deleted.`
                                        ),
                                    })
                                  }
                                >
                                  Delete
                                </button>
                              </div>
                            </td>
                          </tr>
                        );
                      })
                    )}
                  </tbody>
                </table>
              </div>
            </section>
          )}

          {/* ======================== TAB 4: TOURNAMENTS ======================== */}
          {tab === 'tournaments' && (
            <section className="card-dark stack">
              <div className="row-between">
                <div>
                  <h2 style={{ margin: 0 }}>Multiple Tournaments</h2>
                  <p className="muted" style={{ margin: 0 }}>
                    Create independent tournaments with their own teams, logos, purses, players, and
                    live auction stage. Switch the active tournament anytime.
                  </p>
                </div>
                <button
                  type="button"
                  className="btn btn-primary btn-sm"
                  disabled={!multiTournamentReady}
                  onClick={() => setNewTournamentModal(createDefaultTournamentForm())}
                >
                  + Create Tournament
                </button>
              </div>

              {!multiTournamentReady ? (
                <div className="alert alert-warning">
                  Run <code>supabase/07_multi_tournament_and_logos.sql</code> in Supabase SQL
                  Editor to enable creating and switching multiple tournaments.
                </div>
              ) : (
                <div className="grid-2">
                  {tournaments.map((t) => {
                    const isViewing = activeTournament?.id === t.id;
                    return (
                      <div
                        key={t.id}
                        className="card stack"
                        style={{
                          borderColor: t.is_active
                            ? 'var(--cpl-volt)'
                            : isViewing
                              ? 'var(--cpl-gold)'
                              : undefined,
                        }}
                      >
                        <div className="row-between">
                          <h3 style={{ margin: 0 }}>{t.name}</h3>
                          <div className="row" style={{ gap: 6 }}>
                            {t.is_active && <span className="badge badge-volt">Active Live</span>}
                            {isViewing && !t.is_active && (
                              <span className="badge badge-gold">Viewing</span>
                            )}
                          </div>
                        </div>

                        <div className="muted" style={{ fontSize: '0.84rem' }}>
                          Default Purse: <strong>{formatPoints(t.default_budget, t.currency_label)}</strong>{' '}
                          • Squad: {t.min_squad_size}–{t.max_squad_size} • Base: {t.default_base_price}{' '}
                          {t.currency_label}
                        </div>

                        <div className="row">
                          <button
                            type="button"
                            className={`btn btn-sm ${isViewing ? 'btn-primary' : ''}`}
                            onClick={() => {
                              setSelectedTournamentId(t.id);
                              setTab('overview');
                            }}
                          >
                            {isViewing ? 'Managing Now' : 'Manage in Console'}
                          </button>

                          {!t.is_active && (
                            <button
                              type="button"
                              className="btn btn-sm btn-volt"
                              disabled={busy}
                              onClick={() =>
                                runRpc(
                                  'admin_set_active_tournament',
                                  { p_tournament_id: t.id },
                                  `${t.name} is now live on /screen, /teams, /team, and /register!`
                                )
                              }
                            >
                              Set Active Live
                            </button>
                          )}

                          {tournaments.length > 1 && (
                            <button
                              type="button"
                              className="btn btn-sm btn-danger"
                              disabled={busy}
                              onClick={() =>
                                openConfirm({
                                  title: `Delete "${t.name}"?`,
                                  body: 'This permanently deletes all teams, players, and bids inside this tournament. Type DELETE TOURNAMENT to confirm.',
                                  requireText: 'DELETE TOURNAMENT',
                                  dangerLabel: 'Delete Tournament',
                                  onConfirm: async () => {
                                    await runRpc(
                                      'admin_delete_tournament',
                                      { p_tournament_id: t.id },
                                      `Deleted "${t.name}".`
                                    );
                                    if (selectedTournamentId === t.id) {
                                      setSelectedTournamentId(null);
                                    }
                                  },
                                })
                              }
                            >
                              Delete
                            </button>
                          )}
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </section>
          )}

          {/* ======================== TAB 5: EXCEL IMPORT / EXPORT ======================== */}
          {tab === 'excel' && (
            <div className="grid-2">
              <section className="card-dark stack">
                <h2 style={{ margin: 0 }}>Import Players from Excel</h2>
                <p className="muted" style={{ margin: 0 }}>
                  Imports players directly into <strong>{settings?.tournament_name}</strong>.
                  Download the template, fill in players, and upload it here.
                </p>
                <div className="row">
                  <button type="button" className="btn" onClick={downloadPlayersTemplate}>
                    Download .xlsx Template
                  </button>
                  <label className="btn btn-primary" style={{ cursor: 'pointer' }}>
                    Upload .xlsx / .csv
                    <input
                      type="file"
                      accept=".xlsx,.xls,.csv"
                      style={{ display: 'none' }}
                      onChange={handleExcelUpload}
                    />
                  </label>
                </div>

                {importPreview && (
                  <div className="card stack">
                    <strong>
                      File: {importPreview.fileName} — {importPreview.validRows.length} valid player(s)
                    </strong>
                    {importPreview.errors.length > 0 && (
                      <div className="alert alert-warning">
                        {importPreview.errors.slice(0, 5).join(' | ')}
                      </div>
                    )}
                    <div className="row">
                      <button
                        type="button"
                        className="btn btn-success"
                        disabled={busy || importPreview.validRows.length === 0}
                        onClick={async () => {
                          const count = await runRpc(
                            'admin_import_players',
                            withTournament({ p_players: importPreview.validRows }),
                            `Imported ${importPreview.validRows.length} players!`
                          );
                          if (count !== null) setImportPreview(null);
                        }}
                      >
                        Confirm Import ({importPreview.validRows.length})
                      </button>
                      <button
                        type="button"
                        className="btn"
                        onClick={() => setImportPreview(null)}
                      >
                        Cancel
                      </button>
                    </div>
                  </div>
                )}
              </section>

              <section className="card-dark stack">
                <h2 style={{ margin: 0 }}>Export Auction Results</h2>
                <p className="muted" style={{ margin: 0 }}>
                  Downloads a multi-sheet Excel workbook for{' '}
                  <strong>{settings?.tournament_name}</strong> with Team Summary, All Players,
                  Unsold list, and one sheet per team.
                </p>
                <div>
                  <button
                    type="button"
                    className="btn btn-volt"
                    onClick={() =>
                      exportAuctionResults({ teams, players, contactsMap, settings })
                    }
                  >
                    Export Results (.xlsx)
                  </button>
                </div>
              </section>
            </div>
          )}

          {/* ======================== TAB 6: SETTINGS ======================== */}
          {tab === 'settings' && activeSettings && (
            <section className="card-dark stack">
              <h2 style={{ margin: 0 }}>
                Rules &amp; Settings ({settings?.tournament_name})
              </h2>
              <form
                className="stack"
                onSubmit={async (e) => {
                  e.preventDefault();
                  const res = await runRpc(
                    'admin_update_settings',
                    withTournament({
                      p_tournament_name: activeSettings.tournament_name,
                      p_currency_label: activeSettings.currency_label,
                      p_default_budget: Number(activeSettings.default_budget),
                      p_min_squad_size: Number(activeSettings.min_squad_size),
                      p_max_squad_size: Number(activeSettings.max_squad_size),
                      p_default_base_price: Number(activeSettings.default_base_price),
                      p_increment_threshold: Number(activeSettings.increment_threshold),
                      p_increment_low: Number(activeSettings.increment_low),
                      p_increment_high: Number(activeSettings.increment_high),
                      p_initial_timer_seconds: Number(activeSettings.initial_timer_seconds),
                      p_bid_reset_seconds: Number(activeSettings.bid_reset_seconds),
                      p_allow_owner_bidding: Boolean(activeSettings.allow_owner_bidding),
                    }),
                    'Tournament settings saved!'
                  );
                  if (res) setSettingsForm(null);
                }}
              >
                <div className="grid-2">
                  <div className="field">
                    <label>Tournament Name</label>
                    <input
                      className="input"
                      value={activeSettings.tournament_name}
                      onChange={(e) => updateSettingField('tournament_name', e.target.value)}
                    />
                  </div>
                  <div className="field">
                    <label>Currency / Unit Label</label>
                    <input
                      className="input"
                      value={activeSettings.currency_label}
                      onChange={(e) => updateSettingField('currency_label', e.target.value)}
                    />
                  </div>
                  <div className="field">
                    <label>Default Team Purse / Budget</label>
                    <input
                      type="number"
                      className="input"
                      value={activeSettings.default_budget}
                      onChange={(e) => updateSettingField('default_budget', e.target.value)}
                    />
                  </div>
                  <div className="field">
                    <label>Default Base Price</label>
                    <input
                      type="number"
                      className="input"
                      value={activeSettings.default_base_price}
                      onChange={(e) => updateSettingField('default_base_price', e.target.value)}
                    />
                  </div>
                  <div className="field">
                    <label>Min Squad Size</label>
                    <input
                      type="number"
                      className="input"
                      value={activeSettings.min_squad_size}
                      onChange={(e) => updateSettingField('min_squad_size', e.target.value)}
                    />
                  </div>
                  <div className="field">
                    <label>Max Squad Size</label>
                    <input
                      type="number"
                      className="input"
                      value={activeSettings.max_squad_size}
                      onChange={(e) => updateSettingField('max_squad_size', e.target.value)}
                    />
                  </div>
                  <div className="field">
                    <label>Increment Threshold (e.g. 500)</label>
                    <input
                      type="number"
                      className="input"
                      value={activeSettings.increment_threshold}
                      onChange={(e) => updateSettingField('increment_threshold', e.target.value)}
                    />
                  </div>
                  <div className="field">
                    <label>Increment Below Threshold (e.g. 50)</label>
                    <input
                      type="number"
                      className="input"
                      value={activeSettings.increment_low}
                      onChange={(e) => updateSettingField('increment_low', e.target.value)}
                    />
                  </div>
                  <div className="field">
                    <label>Increment At/Above Threshold (e.g. 100)</label>
                    <input
                      type="number"
                      className="input"
                      value={activeSettings.increment_high}
                      onChange={(e) => updateSettingField('increment_high', e.target.value)}
                    />
                  </div>
                  <div className="field">
                    <label>Initial Timer (Seconds)</label>
                    <input
                      type="number"
                      className="input"
                      value={activeSettings.initial_timer_seconds}
                      onChange={(e) => updateSettingField('initial_timer_seconds', e.target.value)}
                    />
                  </div>
                  <div className="field">
                    <label>Reset Timer After Bid (Seconds)</label>
                    <input
                      type="number"
                      className="input"
                      value={activeSettings.bid_reset_seconds}
                      onChange={(e) => updateSettingField('bid_reset_seconds', e.target.value)}
                    />
                  </div>
                  <div className="field">
                    <label>Owner Mobile Bidding (/team)</label>
                    <select
                      className="select"
                      value={activeSettings.allow_owner_bidding ? 'yes' : 'no'}
                      onChange={(e) =>
                        updateSettingField('allow_owner_bidding', e.target.value === 'yes')
                      }
                    >
                      <option value="yes">Enabled (Owners can bid from phones)</option>
                      <option value="no">Disabled (Auctioneer enters bids only)</option>
                    </select>
                  </div>
                </div>

                <div>
                  <button type="submit" className="btn btn-primary" disabled={busy}>
                    Save Settings
                  </button>
                </div>
              </form>
            </section>
          )}
        </div>
      </div>

      {/* ======================== MODAL: EDIT / ADD PLAYER ======================== */}
      {editingPlayer && (
        <div className="cpl-modal-backdrop" role="dialog" aria-modal="true">
          <div className="cpl-modal stack">
            <h2 style={{ margin: 0 }}>{editingPlayer.id ? 'Edit Player' : 'Add Player'}</h2>
            <form onSubmit={handleSavePlayer} className="stack">
              <div className="grid-2">
                <div className="field">
                  <label>Full Name *</label>
                  <input
                    className="input"
                    required
                    value={editingPlayer.full_name}
                    onChange={(e) =>
                      setEditingPlayer((p) => ({ ...p, full_name: e.target.value }))
                    }
                  />
                </div>
                <div className="field">
                  <label>College Email (Admin only)</label>
                  <input
                    type="email"
                    className="input"
                    value={editingPlayer.email || ''}
                    onChange={(e) => setEditingPlayer((p) => ({ ...p, email: e.target.value }))}
                  />
                </div>
                <div className="field">
                  <label>Phone (Admin only)</label>
                  <input
                    className="input"
                    value={editingPlayer.phone || ''}
                    onChange={(e) => setEditingPlayer((p) => ({ ...p, phone: e.target.value }))}
                  />
                </div>
                <div className="field">
                  <label>Skill Rating (1–10)</label>
                  <select
                    className="select"
                    value={editingPlayer.skill_rating || ''}
                    onChange={(e) =>
                      setEditingPlayer((p) => ({ ...p, skill_rating: e.target.value }))
                    }
                  >
                    <option value="">Unrated</option>
                    {[10, 9, 8, 7, 6, 5, 4, 3, 2, 1].map((n) => (
                      <option key={n} value={n}>
                        {n} / 10
                      </option>
                    ))}
                  </select>
                </div>
                <div className="field">
                  <label>Clean Bowling Action (No jerk &le;15&deg;)</label>
                  <select
                    className="select"
                    value={editingPlayer.legal_bowling_action || 'N/A'}
                    onChange={(e) =>
                      setEditingPlayer((p) => ({ ...p, legal_bowling_action: e.target.value }))
                    }
                  >
                    <option value="Yes">Yes</option>
                    <option value="No">No</option>
                    <option value="N/A">N/A</option>
                  </select>
                </div>
                <div className="field">
                  <label>Department</label>
                  <input
                    className="input"
                    value={editingPlayer.department || ''}
                    onChange={(e) =>
                      setEditingPlayer((p) => ({ ...p, department: e.target.value }))
                    }
                  />
                </div>
                <div className="field">
                  <label>Year</label>
                  <input
                    className="input"
                    value={editingPlayer.year_of_study || ''}
                    onChange={(e) =>
                      setEditingPlayer((p) => ({ ...p, year_of_study: e.target.value }))
                    }
                  />
                </div>
                <div className="field">
                  <label>Category</label>
                  <select
                    className="select"
                    value={editingPlayer.role}
                    onChange={(e) => setEditingPlayer((p) => ({ ...p, role: e.target.value }))}
                  >
                    <option value="Batsman">Batsman</option>
                    <option value="Bowler">Bowler</option>
                    <option value="All-rounder">All-rounder</option>
                    <option value="Wicketkeeper">Wicketkeeper</option>
                  </select>
                </div>
                <div className="field">
                  <label>Base Price</label>
                  <input
                    type="number"
                    className="input"
                    value={editingPlayer.base_price}
                    onChange={(e) =>
                      setEditingPlayer((p) => ({ ...p, base_price: e.target.value }))
                    }
                  />
                </div>
                <div className="field">
                  <label>Batting Style</label>
                  <input
                    className="input"
                    value={editingPlayer.batting_style || ''}
                    onChange={(e) =>
                      setEditingPlayer((p) => ({ ...p, batting_style: e.target.value }))
                    }
                  />
                </div>
                <div className="field">
                  <label>Bowling Style</label>
                  <input
                    className="input"
                    value={editingPlayer.bowling_style || ''}
                    onChange={(e) =>
                      setEditingPlayer((p) => ({ ...p, bowling_style: e.target.value }))
                    }
                  />
                </div>
              </div>
              <div className="grid-2">
                <div className="field">
                  <label>Approval Status</label>
                  <select
                    className="select"
                    value={editingPlayer.approval_status}
                    onChange={(e) =>
                      setEditingPlayer((p) => ({ ...p, approval_status: e.target.value }))
                    }
                  >
                    <option value="pending">Pending</option>
                    <option value="approved">Approved</option>
                    <option value="rejected">Rejected</option>
                  </select>
                </div>
                <div className="field">
                  <label>Marquee Player</label>
                  <select
                    className="select"
                    value={editingPlayer.is_marquee ? 'yes' : 'no'}
                    onChange={(e) =>
                      setEditingPlayer((p) => ({ ...p, is_marquee: e.target.value === 'yes' }))
                    }
                  >
                    <option value="no">Regular Player</option>
                    <option value="yes">★ Marquee Player</option>
                  </select>
                </div>
              </div>
              <div className="row">
                <button type="submit" className="btn btn-primary" disabled={busy}>
                  Save Player
                </button>
                <button type="button" className="btn" onClick={() => setEditingPlayer(null)}>
                  Cancel
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* ======================== MODAL: EDIT / ADD TEAM ======================== */}
      {editingTeam && (
        <div className="cpl-modal-backdrop" role="dialog" aria-modal="true">
          <div className="cpl-modal stack">
            <div className="row-between">
              <div className="row">
                <TeamCrest
                  shortCode={editingTeam.short_code || 'TM'}
                  colorHex={editingTeam.color_hex || '#F5C400'}
                  logoUrl={editingTeam.logo_url}
                  size="md"
                  title={editingTeam.name}
                />
                <h2 style={{ margin: 0 }}>{editingTeam.id ? 'Edit Team' : 'Add Custom Team'}</h2>
              </div>
            </div>

            <form onSubmit={handleSaveTeam} className="stack">
              <div className="grid-2">
                <div className="field">
                  <label>Team Name *</label>
                  <input
                    className="input"
                    required
                    placeholder="e.g. Royal Strikers"
                    value={editingTeam.name}
                    onChange={(e) => setEditingTeam((t) => ({ ...t, name: e.target.value }))}
                  />
                </div>
                <div className="field">
                  <label>Short Code * (2-4 letters)</label>
                  <input
                    className="input"
                    required
                    maxLength={4}
                    placeholder="e.g. RST"
                    value={editingTeam.short_code}
                    onChange={(e) =>
                      setEditingTeam((t) => ({ ...t, short_code: e.target.value.toUpperCase() }))
                    }
                  />
                </div>
                <div className="field">
                  <label>Team Color</label>
                  <input
                    type="color"
                    className="input"
                    style={{ height: 44, padding: 4 }}
                    value={editingTeam.color_hex}
                    onChange={(e) => setEditingTeam((t) => ({ ...t, color_hex: e.target.value }))}
                  />
                </div>
                <div className="field">
                  <label>Display Order</label>
                  <input
                    type="number"
                    className="input"
                    value={editingTeam.display_order}
                    onChange={(e) =>
                      setEditingTeam((t) => ({ ...t, display_order: e.target.value }))
                    }
                  />
                </div>
                <div className="field">
                  <label>Initial Purse / Budget</label>
                  <input
                    type="number"
                    className="input"
                    min={0}
                    value={editingTeam.initial_budget}
                    onChange={(e) => {
                      const nextInitial = e.target.value;
                      setEditingTeam((t) => ({
                        ...t,
                        initial_budget: nextInitial,
                        budget_remaining: !t.id ? nextInitial : t.budget_remaining,
                      }));
                    }}
                  />
                </div>
                <div className="field">
                  <label>Remaining Budget</label>
                  <input
                    type="number"
                    className="input"
                    min={0}
                    value={editingTeam.budget_remaining}
                    onChange={(e) =>
                      setEditingTeam((t) => ({ ...t, budget_remaining: e.target.value }))
                    }
                  />
                </div>
              </div>

              {editingTeam.id && (
                <div>
                  <button
                    type="button"
                    className="btn btn-sm"
                    onClick={() => {
                      const spent = players
                        .filter((p) => p.sold_team_id === editingTeam.id && p.auction_status === 'sold')
                        .reduce((sum, p) => sum + Number(p.sold_price || 0), 0);
                      const nextRemaining = Math.max(
                        0,
                        Number(editingTeam.initial_budget || 0) - spent
                      );
                      setEditingTeam((t) => ({ ...t, budget_remaining: nextRemaining }));
                    }}
                  >
                    Auto-sync Remaining Purse (Initial − Spent)
                  </button>
                </div>
              )}

              {multiTournamentReady && (
                <div
                  className="stack"
                  style={{
                    padding: 12,
                    borderRadius: 10,
                    background: 'rgba(255,255,255,0.03)',
                    border: '1px solid var(--panel-border)',
                  }}
                >
                  <div className="row-between">
                    <strong>Team Logo (Optional)</strong>
                    {editingTeam.logo_url && (
                      <button
                        type="button"
                        className="btn btn-sm btn-danger"
                        onClick={() => setEditingTeam((t) => ({ ...t, logo_url: '' }))}
                      >
                        Remove Logo
                      </button>
                    )}
                  </div>
                  <div className="grid-2">
                    <div className="field">
                      <label>Upload Logo Image (JPG/PNG/WebP, max 2 MB)</label>
                      <input
                        type="file"
                        accept="image/jpeg,image/png,image/webp"
                        className="input"
                        disabled={logoUploading}
                        onChange={handleTeamLogoUpload}
                      />
                    </div>
                    <div className="field">
                      <label>Or Paste Logo Image URL</label>
                      <input
                        type="url"
                        className="input"
                        placeholder="https://..."
                        value={editingTeam.logo_url || ''}
                        onChange={(e) =>
                          setEditingTeam((t) => ({ ...t, logo_url: e.target.value }))
                        }
                      />
                    </div>
                  </div>
                </div>
              )}

              <div className="row">
                <button
                  type="submit"
                  className="btn btn-primary"
                  disabled={busy || logoUploading}
                >
                  {logoUploading ? 'Uploading Logo...' : 'Save Team'}
                </button>
                <button type="button" className="btn" onClick={() => setEditingTeam(null)}>
                  Cancel
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* ======================== MODAL: CREATE NEW TOURNAMENT ======================== */}
      {newTournamentModal && (
        <div className="cpl-modal-backdrop" role="dialog" aria-modal="true">
          <div className="cpl-modal stack">
            <h2 style={{ margin: 0 }}>Create New Tournament</h2>
            <form onSubmit={handleCreateTournament} className="stack">
              <div className="grid-2">
                <div className="field">
                  <label>Tournament Name *</label>
                  <input
                    className="input"
                    required
                    placeholder="e.g. Hostel Premier League 2026"
                    value={newTournamentModal.name}
                    onChange={(e) =>
                      setNewTournamentModal((m) => ({ ...m, name: e.target.value }))
                    }
                  />
                </div>
                <div className="field">
                  <label>Purse Currency / Unit</label>
                  <input
                    className="input"
                    value={newTournamentModal.currency_label}
                    onChange={(e) =>
                      setNewTournamentModal((m) => ({ ...m, currency_label: e.target.value }))
                    }
                  />
                </div>
                <div className="field">
                  <label>Default Purse Per Team</label>
                  <input
                    type="number"
                    className="input"
                    min={100}
                    value={newTournamentModal.default_budget}
                    onChange={(e) =>
                      setNewTournamentModal((m) => ({ ...m, default_budget: e.target.value }))
                    }
                  />
                </div>
                <div className="field">
                  <label>Auto-Create Starter Teams (0–16)</label>
                  <input
                    type="number"
                    className="input"
                    min={0}
                    max={16}
                    value={newTournamentModal.starter_teams}
                    onChange={(e) =>
                      setNewTournamentModal((m) => ({ ...m, starter_teams: e.target.value }))
                    }
                  />
                </div>
                <div className="field">
                  <label>Min Squad Size</label>
                  <input
                    type="number"
                    className="input"
                    min={1}
                    value={newTournamentModal.min_squad_size}
                    onChange={(e) =>
                      setNewTournamentModal((m) => ({ ...m, min_squad_size: e.target.value }))
                    }
                  />
                </div>
                <div className="field">
                  <label>Max Squad Size</label>
                  <input
                    type="number"
                    className="input"
                    min={1}
                    value={newTournamentModal.max_squad_size}
                    onChange={(e) =>
                      setNewTournamentModal((m) => ({ ...m, max_squad_size: e.target.value }))
                    }
                  />
                </div>
                <div className="field">
                  <label>Default Base Price</label>
                  <input
                    type="number"
                    className="input"
                    min={1}
                    value={newTournamentModal.default_base_price}
                    onChange={(e) =>
                      setNewTournamentModal((m) => ({ ...m, default_base_price: e.target.value }))
                    }
                  />
                </div>
                <div className="field">
                  <label>Activate Immediately?</label>
                  <select
                    className="select"
                    value={newTournamentModal.activate ? 'yes' : 'no'}
                    onChange={(e) =>
                      setNewTournamentModal((m) => ({ ...m, activate: e.target.value === 'yes' }))
                    }
                  >
                    <option value="yes">Yes — Switch live screen &amp; registration to this</option>
                    <option value="no">No — Keep in standby</option>
                  </select>
                </div>
              </div>
              <div className="row">
                <button type="submit" className="btn btn-primary" disabled={busy}>
                  Create Tournament
                </button>
                <button
                  type="button"
                  className="btn"
                  onClick={() => setNewTournamentModal(null)}
                >
                  Cancel
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* ======================== MODAL: ASSIGN CAPTAIN ======================== */}
      {captainModal && (
        <div className="cpl-modal-backdrop" role="dialog" aria-modal="true">
          <div className="cpl-modal stack">
            <div className="row">
              <TeamCrest
                shortCode={captainModal.team.short_code}
                colorHex={captainModal.team.color_hex}
                logoUrl={captainModal.team.logo_url}
                size="md"
                title={captainModal.team.name}
              />
              <div>
                <h2 style={{ margin: 0 }}>Assign Captain — {captainModal.team.name}</h2>
                <span className="muted" style={{ fontSize: '0.84rem' }}>
                  Purse Left: {formatPoints(captainModal.team.budget_remaining, currency)}
                </span>
              </div>
            </div>

            {teams.length > 0 && !('captain_name' in teams[0]) && (
              <div className="alert alert-warning">
                Run <code>supabase/08_team_captains.sql</code> once in your Supabase SQL Editor
                before saving captains.
              </div>
            )}

            <form onSubmit={handleSaveCaptain} className="stack">
              <div className="field">
                <label>Search Player from Pool (Optional)</label>
                <input
                  className="input"
                  placeholder="Type player name or department..."
                  value={captainModal.search}
                  onChange={(e) =>
                    setCaptainModal((m) => ({ ...m, search: e.target.value }))
                  }
                />
              </div>

              <div className="field">
                <label>Select Player as Captain</label>
                <select
                  className="select"
                  value={captainModal.playerId}
                  onChange={(e) => {
                    const nextId = e.target.value;
                    const chosen = players.find((p) => p.id === nextId);
                    setCaptainModal((m) => ({
                      ...m,
                      playerId: nextId,
                      customName: chosen ? chosen.full_name : m.customName,
                    }));
                  }}
                >
                  <option value="">-- Custom Captain Name only (no player link) --</option>
                  {players
                    .filter((p) => {
                      const eligible =
                        p.auction_status === 'available' ||
                        p.auction_status === 'unsold' ||
                        p.id === captainModal.team.captain_player_id ||
                        (p.auction_status === 'sold' && p.sold_team_id === captainModal.team.id);
                      if (!eligible) return false;
                      const q = captainModal.search.trim().toLowerCase();
                      if (!q) return true;
                      return `${p.full_name} ${p.department} ${p.role}`.toLowerCase().includes(q);
                    })
                    .map((p) => (
                      <option key={p.id} value={p.id}>
                        {p.full_name} ({p.role}
                        {p.department ? ` • ${p.department}` : ''}
                        {p.skill_rating ? ` • ${p.skill_rating}/10` : ''})
                      </option>
                    ))}
                </select>
              </div>

              <div className="grid-2">
                <div className="field">
                  <label>Captain Display Name *</label>
                  <input
                    className="input"
                    required
                    placeholder="e.g. Rohit Sharma"
                    value={captainModal.customName}
                    onChange={(e) =>
                      setCaptainModal((m) => ({ ...m, customName: e.target.value }))
                    }
                  />
                </div>
                <div className="field">
                  <label>Captain Retention Price ({currency})</label>
                  <input
                    type="number"
                    className="input"
                    min={0}
                    disabled={!captainModal.playerId || !captainModal.lockInSquad}
                    value={captainModal.price}
                    onChange={(e) =>
                      setCaptainModal((m) => ({ ...m, price: e.target.value }))
                    }
                  />
                </div>
              </div>

              {captainModal.playerId && (
                <label className="row" style={{ cursor: 'pointer', fontSize: '0.88rem' }}>
                  <input
                    type="checkbox"
                    checked={captainModal.lockInSquad}
                    onChange={(e) =>
                      setCaptainModal((m) => ({ ...m, lockInSquad: e.target.checked }))
                    }
                  />
                  <span>
                    Lock this Captain into <strong>{captainModal.team.name}</strong> squad now
                    (removes from live bidding pool &amp; deducts retention price above)
                  </span>
                </label>
              )}

              <div className="row">
                <button type="submit" className="btn btn-primary" disabled={busy}>
                  Save Captain
                </button>
                {(captainModal.team.captain_name || captainModal.team.captain_player_id) && (
                  <button
                    type="button"
                    className="btn btn-danger"
                    disabled={busy}
                    onClick={handleClearCaptain}
                  >
                    Clear Captain
                  </button>
                )}
                <button
                  type="button"
                  className="btn"
                  onClick={() => setCaptainModal(null)}
                >
                  Cancel
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* ======================== MODAL: RISKY ACTION CONFIRMATION ======================== */}
      {confirmModal && (
        <div className="cpl-modal-backdrop" role="dialog" aria-modal="true">
          <div className="cpl-modal stack">
            <h2 style={{ margin: 0, color: '#FF8FA3' }}>{confirmModal.title}</h2>
            <p className="muted" style={{ margin: 0 }}>
              {confirmModal.body}
            </p>
            {confirmModal.requireText && (
              <div className="field">
                <label>Type {confirmModal.requireText} to proceed</label>
                <input
                  className="input"
                  value={confirmTypedText}
                  onChange={(e) => setConfirmTypedText(e.target.value)}
                  placeholder={confirmModal.requireText}
                />
              </div>
            )}
            <div className="row">
              <button
                type="button"
                className="btn btn-danger"
                disabled={
                  busy ||
                  (Boolean(confirmModal.requireText) &&
                    confirmTypedText.trim() !== confirmModal.requireText)
                }
                onClick={async () => {
                  const fn = confirmModal.onConfirm;
                  setConfirmModal(null);
                  await fn();
                }}
              >
                {confirmModal.dangerLabel}
              </button>
              <button type="button" className="btn" onClick={() => setConfirmModal(null)}>
                Cancel
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
