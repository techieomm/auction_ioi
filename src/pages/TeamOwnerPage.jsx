import { useEffect, useMemo, useState } from 'react';
import { supabase } from '../lib/supabase';
import { useAuth } from '../context/AuthContext';
import { useAuctionData } from '../hooks/useAuctionData';
import {
  computeRemainingMs,
  formatPoints,
  getNextBidAmount,
  getTeamReserveInfo,
} from '../lib/auctionHelpers';
import BroadcastHero from '../components/broadcast/BroadcastHero';
import TeamCrest from '../components/broadcast/TeamCrest';
import CircularTimer from '../components/broadcast/CircularTimer';
import PlayerCoverCard from '../components/broadcast/PlayerCoverCard';
import { EmptyState, ErrorState, LoadingState } from '../components/broadcast/StatusState';
import './TeamOwnerPage.css';

export default function TeamOwnerPage() {
  const { isAdmin, getTeamIdForTournament } = useAuth();
  const {
    loading,
    error,
    multiTournamentReady,
    activeTournament,
    settings,
    auctionState,
    teams,
    players,
    serverOffsetMs,
    refresh,
  } = useAuctionData();

  const [adminPreviewTeamId, setAdminPreviewTeamId] = useState('');
  const [bidBusy, setBidBusy] = useState(false);
  const [bidFeedback, setBidFeedback] = useState({ type: '', text: '' });
  const [nowTick, setNowTick] = useState(() => Date.now());

  useEffect(() => {
    const id = window.setInterval(() => setNowTick(Date.now()), 150);
    return () => window.clearInterval(id);
  }, []);

  const assignedTeamId = getTeamIdForTournament(activeTournament?.id, teams);
  const activeTeamId = assignedTeamId || (isAdmin ? adminPreviewTeamId || teams[0]?.id : '');
  const myTeam = teams.find((t) => t.id === activeTeamId) || null;
  const currency = settings?.currency_label || 'Pts';

  const mySquad = useMemo(
    () => players.filter((p) => p.sold_team_id === myTeam?.id && p.auction_status === 'sold'),
    [players, myTeam?.id]
  );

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
  const reserveInfo = getTeamReserveInfo(myTeam, mySquad.length, settings);

  const bidGuard = useMemo(() => {
    if (!myTeam) return { allowed: false, reason: 'No team assigned to your account.' };
    if (!auctionState || auctionState.status === 'idle' || !currentPlayer) {
      return { allowed: false, reason: 'Waiting for auctioneer to start next player.' };
    }
    if (auctionState.status === 'paused') {
      return { allowed: false, reason: 'Auction is paused by the auctioneer.' };
    }
    if (remainingMs <= 0) {
      return { allowed: false, reason: 'Time is up! Waiting for auctioneer decision.' };
    }
    if (!isAdmin && !settings?.allow_owner_bidding) {
      return { allowed: false, reason: 'Owner mobile bidding is currently paused by admin.' };
    }
    if (leadingTeam?.id === myTeam.id) {
      return { allowed: false, reason: 'Your team is currently leading!' };
    }
    if (reserveInfo.isFull) {
      return { allowed: false, reason: `Squad is full (${settings?.max_squad_size || 15} players).` };
    }
    if (nextBid > myTeam.budget_remaining) {
      return {
        allowed: false,
        reason: `Insufficient purse (Remaining: ${formatPoints(myTeam.budget_remaining, currency)}).`,
      };
    }
    if (nextBid > reserveInfo.maxSafeBid) {
      return {
        allowed: false,
        reason: `Must reserve ${formatPoints(reserveInfo.minReserve, currency)} for ${reserveInfo.slotsLeftAfterThis} mandatory slot(s).`,
      };
    }
    return { allowed: true, reason: '' };
  }, [
    myTeam,
    auctionState,
    currentPlayer,
    remainingMs,
    isAdmin,
    settings,
    leadingTeam,
    reserveInfo,
    nextBid,
    currency,
  ]);

  const handlePlaceBid = async () => {
    if (!myTeam || !bidGuard.allowed) return;
    setBidBusy(true);
    setBidFeedback({ type: '', text: '' });

    try {
      const rpcArgs = {
        p_team_id: myTeam.id,
        p_bid_amount: nextBid,
      };
      if (multiTournamentReady && activeTournament?.id) {
        rpcArgs.p_tournament_id = activeTournament.id;
      }

      const { error: rpcError } = await supabase.rpc('place_bid', rpcArgs);
      if (rpcError) throw rpcError;
      setBidFeedback({
        type: 'success',
        text: `Bid placed for ${formatPoints(nextBid, currency)}!`,
      });
    } catch (err) {
      setBidFeedback({
        type: 'error',
        text: err.message || 'Bid rejected.',
      });
      refresh();
    } finally {
      setBidBusy(false);
    }
  };

  if (loading) {
    return (
      <div className="container">
        <LoadingState message="Syncing live auction paddle..." />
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

  if (!myTeam) {
    return (
      <div className="container stack">
        <BroadcastHero
          eyebrow={settings?.tournament_name || 'Owner Bidding Paddle'}
          title="Owner Bidding Paddle"
          subtitle="Franchise assignment required."
        />
        <EmptyState
          title="Your account is not linked to a team yet"
          description="Ask the tournament admin to open /admin → Teams, Logos & Budgets and assign your email to one of the tournament teams."
        />
      </div>
    );
  }

  const totalSec = leadingTeam
    ? settings?.bid_reset_seconds || 15
    : settings?.initial_timer_seconds || 30;

  return (
    <div className="container stack cpl-owner-shell">
      <section
        className="card stack"
        style={{
          borderColor: `${myTeam.color_hex}77`,
          boxShadow: `0 12px 32px rgba(2,5,20,0.5), inset 0 2px 0 ${myTeam.color_hex}`,
        }}
      >
        <div className="row-between">
          <div className="row">
            <TeamCrest
              shortCode={myTeam.short_code}
              colorHex={myTeam.color_hex}
              logoUrl={myTeam.logo_url}
              size="md"
              title={myTeam.name}
            />
            <div>
              <span className="badge badge-volt">
                Owner Paddle • {settings?.tournament_name || 'Live'}
              </span>
              <h2 style={{ margin: '4px 0 0' }}>{myTeam.name}</h2>
              {myTeam.captain_name && (
                <div style={{ fontSize: '0.82rem', color: 'var(--cpl-gold)' }}>
                  Captain: <strong>{myTeam.captain_name}</strong>
                </div>
              )}
            </div>
          </div>

          {isAdmin && teams.length > 0 && (
            <div className="field" style={{ minWidth: 190 }}>
              <label htmlFor="admin-team-switch">Admin Preview Team</label>
              <select
                id="admin-team-switch"
                className="select"
                value={activeTeamId}
                onChange={(e) => setAdminPreviewTeamId(e.target.value)}
              >
                {teams.map((t) => (
                  <option key={t.id} value={t.id}>
                    {t.name}
                  </option>
                ))}
              </select>
            </div>
          )}
        </div>

        <div className="cpl-owner-summary">
          <div className="cpl-owner-stat">
            <div className="cpl-owner-stat-lbl">Purse Left</div>
            <div className="cpl-owner-stat-val" style={{ color: 'var(--cpl-gold)' }}>
              {Number(myTeam.budget_remaining).toLocaleString('en-IN')}
            </div>
          </div>
          <div className="cpl-owner-stat">
            <div className="cpl-owner-stat-lbl">Squad</div>
            <div className="cpl-owner-stat-val">
              {mySquad.length}/{settings?.max_squad_size || 15}
            </div>
          </div>
          <div className="cpl-owner-stat">
            <div className="cpl-owner-stat-lbl">Max Safe Bid</div>
            <div className="cpl-owner-stat-val" style={{ color: 'var(--cpl-volt)' }}>
              {reserveInfo.maxSafeBid.toLocaleString('en-IN')}
            </div>
          </div>
        </div>
      </section>

      {bidFeedback.text && (
        <div className={`alert ${bidFeedback.type === 'error' ? 'alert-error' : 'alert-success'}`}>
          {bidFeedback.text}
        </div>
      )}

      {currentPlayer && auctionState?.status !== 'idle' ? (
        <div className="cpl-owner-live-grid">
          <PlayerCoverCard player={currentPlayer} currencyLabel={currency} compact />

          <div className="card-dark cpl-owner-bid-box">
            <span className={`badge ${auctionState.status === 'live' ? 'badge-volt' : 'badge-gold'}`}>
              {auctionState.status === 'live' ? '● Bidding Live' : 'Paused'}
            </span>

            <div>
              <div className="muted" style={{ fontSize: '0.78rem', textTransform: 'uppercase' }}>
                {leadingTeam ? 'Current Highest Bid' : 'Base Price'}
              </div>
              <div className="cpl-owner-current-bid">
                {formatPoints(auctionState.current_bid, currency)}
              </div>
            </div>

            {leadingTeam ? (
              <div
                className="row"
                style={{
                  padding: '8px 14px',
                  borderRadius: 12,
                  background:
                    leadingTeam.id === myTeam.id
                      ? 'rgba(180, 240, 0, 0.14)'
                      : 'rgba(255, 255, 255, 0.05)',
                  border:
                    leadingTeam.id === myTeam.id
                      ? '1px solid var(--cpl-volt)'
                      : '1px solid var(--glass-border)',
                }}
              >
                <TeamCrest
                  shortCode={leadingTeam.short_code}
                  colorHex={leadingTeam.color_hex}
                  logoUrl={leadingTeam.logo_url}
                  size="sm"
                />
                <strong>
                  {leadingTeam.id === myTeam.id ? 'YOU ARE LEADING!' : `Leading: ${leadingTeam.name}`}
                </strong>
              </div>
            ) : (
              <span className="muted">No bids placed yet</span>
            )}

            <CircularTimer
              remainingMs={remainingMs}
              totalSeconds={totalSec}
              status={auctionState.status}
              size={148}
            />

            {!bidGuard.allowed && (
              <div className="alert alert-warning" style={{ width: '100%', fontSize: '0.84rem' }}>
                {bidGuard.reason}
              </div>
            )}
          </div>
        </div>
      ) : (
        <EmptyState
          title="Waiting for Next Player"
          description="The auctioneer has not placed a player on the block yet. This screen updates automatically the moment bidding begins."
        />
      )}

      <section className="card-dark stack">
        <div className="row-between">
          <h3 style={{ margin: 0 }}>My Squad ({mySquad.length})</h3>
          <span className="muted" style={{ fontSize: '0.82rem' }}>
            Minimum required: {settings?.min_squad_size || 11}
          </span>
        </div>

        {mySquad.length === 0 ? (
          <p className="muted" style={{ margin: 0 }}>
            No players bought yet.
          </p>
        ) : (
          <div className="table-wrap">
            <table>
              <thead>
                <tr>
                  <th>Player</th>
                  <th>Role</th>
                  <th style={{ textAlign: 'right' }}>Price</th>
                </tr>
              </thead>
              <tbody>
                {mySquad.map((p) => (
                  <tr key={p.id}>
                    <td>
                      <strong>{p.full_name}</strong>
                      {(p.is_captain || p.id === myTeam.captain_player_id) && (
                        <span
                          className="badge badge-gold"
                          style={{ marginLeft: 6, padding: '1px 6px', fontSize: '0.68rem' }}
                        >
                          C
                        </span>
                      )}
                    </td>
                    <td>
                      <span className="badge badge-volt">{p.role}</span>
                    </td>
                    <td style={{ textAlign: 'right' }}>
                      <span className="cpl-money" style={{ fontSize: '1.2rem' }}>
                        {formatPoints(p.sold_price, currency)}
                      </span>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>

      <div className="cpl-owner-dock">
        <div className="cpl-owner-dock-inner">
          <div className="cpl-owner-dock-info">
            <div className="muted" style={{ fontSize: '0.72rem', textTransform: 'uppercase' }}>
              {currentPlayer ? currentPlayer.full_name : 'No Active Player'}
            </div>
            <div className="cpl-money" style={{ fontSize: '1.4rem', lineHeight: 1 }}>
              Current: {formatPoints(auctionState?.current_bid || 0, currency)}
            </div>
          </div>

          <button
            type="button"
            className="cpl-owner-dock-bid-btn"
            disabled={!bidGuard.allowed || bidBusy}
            onClick={handlePlaceBid}
          >
            {bidBusy
              ? 'Bidding...'
              : currentPlayer && auctionState?.status !== 'idle'
                ? `BID ${formatPoints(nextBid, currency)}`
                : 'WAIT FOR ROUND'}
          </button>
        </div>
      </div>
    </div>
  );
}
