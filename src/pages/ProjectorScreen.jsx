import { useEffect, useMemo, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { useAuctionData } from '../hooks/useAuctionData';
import { computeRemainingMs, formatPoints, getNextBidAmount } from '../lib/auctionHelpers';
import {
  playBidSound,
  playSoldSound,
  playTickSound,
  playUnsoldSound,
} from '../lib/soundEffects';
import TeamCrest from '../components/broadcast/TeamCrest';
import CircularTimer from '../components/broadcast/CircularTimer';
import PlayerCoverCard from '../components/broadcast/PlayerCoverCard';
import GoldConfetti from '../components/broadcast/GoldConfetti';
import { EmptyState, ErrorState, LoadingState } from '../components/broadcast/StatusState';
import './ProjectorScreen.css';

export default function ProjectorScreen() {
  const {
    loading,
    error,
    settings,
    auctionState,
    teams,
    players,
    bids,
    serverOffsetMs,
    refresh,
  } = useAuctionData();

  const [muted, setMuted] = useState(false);
  const [nowTick, setNowTick] = useState(() => Date.now());
  const prevTickSecRef = useRef(null);
  const prevBidRef = useRef(null);
  const prevOutcomeRef = useRef(null);

  useEffect(() => {
    const id = window.setInterval(() => setNowTick(Date.now()), 100);
    return () => window.clearInterval(id);
  }, []);

  const currency = settings?.currency_label || 'Pts';

  const teamsWithCount = useMemo(
    () =>
      teams.map((t) => ({
        ...t,
        squad_count: players.filter(
          (p) => p.sold_team_id === t.id && p.auction_status === 'sold'
        ).length,
      })),
    [teams, players]
  );

  const currentPlayer = useMemo(
    () => players.find((p) => p.id === auctionState?.current_player_id) || null,
    [players, auctionState?.current_player_id]
  );

  const leadingTeam = useMemo(
    () => teamsWithCount.find((t) => t.id === auctionState?.leading_team_id) || null,
    [teamsWithCount, auctionState?.leading_team_id]
  );

  const remainingMs = useMemo(() => {
    void nowTick;
    return computeRemainingMs(auctionState, serverOffsetMs);
  }, [auctionState, serverOffsetMs, nowTick]);

  const nextBid = currentPlayer
    ? getNextBidAmount(auctionState, currentPlayer, settings)
    : 0;

  const recentBids = useMemo(() => {
    if (!auctionState?.current_player_id) return [];
    return bids
      .filter(
        (b) =>
          b.player_id === auctionState.current_player_id &&
          b.round_number === auctionState.round_number
      )
      .slice(0, 3);
  }, [bids, auctionState]);

  const outcome = useMemo(() => {
    if (!auctionState?.last_outcome) return null;
    return {
      type: auctionState.last_outcome,
      player: players.find((p) => p.id === auctionState.last_outcome_player_id) || null,
      team: teamsWithCount.find((t) => t.id === auctionState.last_outcome_team_id) || null,
      price: auctionState.last_outcome_price || 0,
      key: `${auctionState.last_outcome}-${auctionState.last_outcome_at}`,
    };
  }, [auctionState, players, teamsWithCount]);

  // Sound effects on last-5s tick, bid increase, and SOLD/UNSOLD outcome
  useEffect(() => {
    const sec = Math.ceil(remainingMs / 1000);
    if (
      auctionState?.status === 'live' &&
      sec <= 5 &&
      sec > 0 &&
      prevTickSecRef.current !== sec
    ) {
      playTickSound(muted);
    }
    prevTickSecRef.current = sec;
  }, [remainingMs, auctionState?.status, muted]);

  useEffect(() => {
    const currentBid = auctionState?.current_bid || 0;
    if (prevBidRef.current !== null && currentBid > prevBidRef.current && leadingTeam) {
      playBidSound(muted);
    }
    prevBidRef.current = currentBid;
  }, [auctionState?.current_bid, leadingTeam, muted]);

  useEffect(() => {
    const outKey = outcome?.key || null;
    if (outKey && outKey !== prevOutcomeRef.current) {
      if (outcome.type === 'sold') playSoldSound(muted);
      if (outcome.type === 'unsold') playUnsoldSound(muted);
    }
    prevOutcomeRef.current = outKey;
  }, [outcome, muted]);

  const availableCount = players.filter((p) => p.auction_status === 'available').length;
  const soldCount = players.filter((p) => p.auction_status === 'sold').length;
  const unsoldCount = players.filter((p) => p.auction_status === 'unsold').length;

  const totalSec = leadingTeam
    ? settings?.bid_reset_seconds || 15
    : settings?.initial_timer_seconds || 30;
  const incrementLabel =
    (auctionState?.current_bid || 0) < (settings?.increment_threshold || 500)
      ? settings?.increment_low || 50
      : settings?.increment_high || 100;

  return (
    <div className="cpl-stage-bg cpl-screen">
      {/* Diagonal BBL Stadium Light Beams (Volt & Magenta) */}
      <svg
        className="cpl-screen-streaks"
        viewBox="0 0 1920 1080"
        preserveAspectRatio="none"
        aria-hidden="true"
      >
        <defs>
          <linearGradient id="beamVolt" x1="0" y1="0" x2="1" y2="1">
            <stop offset="0%" stopColor="#B4F000" stopOpacity="0.2" />
            <stop offset="100%" stopColor="#B4F000" stopOpacity="0" />
          </linearGradient>
          <linearGradient id="beamMagenta" x1="1" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor="#FF2E7E" stopOpacity="0.2" />
            <stop offset="100%" stopColor="#FF2E7E" stopOpacity="0" />
          </linearGradient>
        </defs>
        <polygon points="0,0 320,0 760,1080 420,1080" fill="url(#beamVolt)" />
        <polygon points="1920,0 1600,0 1160,1080 1480,1080" fill="url(#beamMagenta)" />
      </svg>

      {/* Top Broadcast Masthead */}
      <header className="cpl-panel cpl-screen-header">
        <div className="cpl-screen-brand">
          <svg className="cpl-screen-shield" viewBox="0 0 48 48" aria-hidden="true">
            <path
              d="M24 3 L42 10 V24 C42 35 33 42 24 46 C15 42 6 35 6 24 V10 Z"
              fill="#101218"
              stroke="#F5C400"
              strokeWidth="2.8"
            />
            <circle cx="24" cy="23" r="8" fill="none" stroke="#B4F000" strokeWidth="2.4" />
            <path d="M24 12 V34" stroke="#F5C400" strokeWidth="2.4" strokeLinecap="round" />
          </svg>

          <div className="cpl-screen-title-group">
            <span className="cpl-screen-league">
              {settings?.tournament_name || 'College Premier League'}
            </span>
            <span className="cpl-live-pill">
              <span className="cpl-live-dot" />
              {auctionState?.status === 'live'
                ? 'Live Auction'
                : auctionState?.status === 'paused'
                  ? 'Paused'
                  : 'Auction Broadcast'}
            </span>
          </div>
        </div>

        <div className="cpl-header-actions">
          <button type="button" className="cpl-ctl-btn" onClick={() => setMuted((m) => !m)}>
            {muted ? '🔇 Muted' : '🔊 Sound On'}
          </button>
          <Link to="/" className="cpl-ctl-btn">
            Exit Screen
          </Link>
        </div>
      </header>

      {/* Center Stage */}
      {loading ? (
        <div className="cpl-standby-stage">
          <LoadingState message="Connecting to live auction feed..." />
        </div>
      ) : error ? (
        <div className="cpl-standby-stage">
          <div style={{ maxWidth: 560, width: '100%' }}>
            <ErrorState message={error} onRetry={refresh} />
          </div>
        </div>
      ) : teamsWithCount.length === 0 ? (
        <div className="cpl-standby-stage">
          <div className="cpl-panel cpl-standby-card">
            <EmptyState
              title="No Teams Created Yet"
              description="Open /admin → Teams & Budgets to create your teams and add players before starting the broadcast."
              action={
                <Link to="/admin" className="btn btn-primary">
                  Open Admin Console
                </Link>
              }
            />
          </div>
        </div>
      ) : currentPlayer && auctionState?.status !== 'idle' ? (
        <main className="cpl-screen-stage">
          <section className="cpl-stage-left" aria-label="Current Player">
            <PlayerCoverCard player={currentPlayer} currencyLabel={currency} />
          </section>

          <section className="cpl-panel cpl-stage-center" aria-label="Current Bid and Leading Team">
            <div className="cpl-center-top">
              <span className="cpl-live-pill">
                <span className="cpl-live-dot" />
                {auctionState.status === 'live' ? 'Bidding Open' : 'Round Paused'}
              </span>
              <span style={{ color: 'var(--cpl-text-muted)', fontSize: '0.84rem', fontWeight: 600 }}>
                Squad Cap: {settings?.min_squad_size || 11}–{settings?.max_squad_size || 15}
              </span>
            </div>

            <div className="cpl-bid-hero">
              <div className="cpl-bid-eyebrow">
                {leadingTeam ? 'Current Highest Bid' : 'Opening Base Bid'}
              </div>
              <div key={auctionState.current_bid} className="cpl-bid-amount">
                {Number(auctionState.current_bid || 0).toLocaleString('en-IN')}
                <span className="cpl-bid-unit">{currency}</span>
              </div>
              <span className="cpl-next-bid-chip">
                Next Bid: {formatPoints(nextBid, currency)}
                {leadingTeam ? ` (+${incrementLabel})` : ' (Opening)'}
              </span>
            </div>

            <div
              className="cpl-leader-card"
              style={
                leadingTeam
                  ? {
                      borderColor: leadingTeam.color_hex,
                      boxShadow: `0 0 24px ${leadingTeam.color_hex}33`,
                    }
                  : undefined
              }
            >
              {leadingTeam ? (
                <>
                  <div className="cpl-leader-left">
                    <TeamCrest
                      shortCode={leadingTeam.short_code}
                      colorHex={leadingTeam.color_hex}
                      logoUrl={leadingTeam.logo_url}
                      size="lg"
                      title={leadingTeam.name}
                    />
                    <div style={{ minWidth: 0 }}>
                      <div className="cpl-leader-kicker">Leading Franchise</div>
                      <div className="cpl-leader-name">{leadingTeam.name}</div>
                      {leadingTeam.captain_name && (
                        <div style={{ fontSize: '0.78rem', color: 'var(--cpl-gold)' }}>
                          C: {leadingTeam.captain_name}
                        </div>
                      )}
                    </div>
                  </div>
                  <div className="cpl-leader-budget">
                    <div className="cpl-leader-budget-lbl">Purse Left</div>
                    <div className="cpl-leader-budget-val">
                      {formatPoints(leadingTeam.budget_remaining, currency)}
                    </div>
                  </div>
                </>
              ) : (
                <div style={{ width: '100%', textAlign: 'center', color: 'var(--cpl-text-muted)', padding: '6px 0' }}>
                  No bids yet — awaiting opening paddle at{' '}
                  <strong style={{ color: 'var(--cpl-gold)' }}>
                    {formatPoints(currentPlayer.base_price, currency)}
                  </strong>
                </div>
              )}
            </div>

            <div className="cpl-bid-feed" aria-label="Recent Bids">
              {recentBids.length === 0 ? (
                <div className="cpl-bid-feed-row" style={{ justifyContent: 'center', color: 'var(--cpl-text-dim)' }}>
                  Bid ticker will appear here as teams place bids
                </div>
              ) : (
                recentBids.map((b, idx) => {
                  const bidTeam = teamsWithCount.find((t) => t.id === b.team_id);
                  return (
                    <div
                      key={b.id}
                      className="cpl-bid-feed-row"
                      style={idx === 0 ? { borderColor: 'rgba(245, 196, 0, 0.45)' } : undefined}
                    >
                      <span style={{ display: 'flex', alignItems: 'center', gap: 8, fontWeight: 600 }}>
                        {bidTeam && (
                          <TeamCrest
                            shortCode={bidTeam.short_code}
                            colorHex={bidTeam.color_hex}
                            logoUrl={bidTeam.logo_url}
                            size="sm"
                          />
                        )}
                        <span>{bidTeam?.name || 'Team'}</span>
                      </span>
                      <span className="cpl-money" style={{ fontSize: '1.35rem', lineHeight: 1 }}>
                        {formatPoints(b.amount, currency)}
                      </span>
                    </div>
                  );
                })
              )}
            </div>
          </section>

          <section className="cpl-panel cpl-stage-right" aria-label="Auction Timer">
            <div style={{ textAlign: 'center' }}>
              <div
                style={{
                  fontSize: '0.75rem',
                  fontWeight: 700,
                  letterSpacing: '0.12em',
                  textTransform: 'uppercase',
                  color: 'var(--cpl-text-muted)',
                  marginBottom: 10,
                }}
              >
                Shot Clock
              </div>
              <CircularTimer
                remainingMs={remainingMs}
                totalSeconds={totalSec}
                status={auctionState.status}
                size={200}
              />
            </div>

            <div className="cpl-round-info">
              <div className="cpl-round-row">
                <span>Sold Players</span>
                <strong>{soldCount}</strong>
              </div>
              <div className="cpl-round-row">
                <span>Remaining Pool</span>
                <strong style={{ color: 'var(--cpl-volt)' }}>{availableCount}</strong>
              </div>
              <div className="cpl-round-row">
                <span>Increment Below {settings?.increment_threshold || 500}</span>
                <strong>+{settings?.increment_low || 50}</strong>
              </div>
              <div className="cpl-round-row">
                <span>Increment {settings?.increment_threshold || 500}+</span>
                <strong style={{ color: 'var(--cpl-gold)' }}>+{settings?.increment_high || 100}</strong>
              </div>
            </div>
          </section>
        </main>
      ) : (
        <main className="cpl-standby-stage">
          <div className="cpl-panel cpl-standby-card">
            <span className="badge badge-volt">Standby • Broadcast Connected</span>
            <h1 style={{ margin: 0, fontSize: 'clamp(2.4rem, 4.5vw, 3.8rem)' }}>
              Awaiting Next Player
            </h1>
            <p className="muted" style={{ margin: 0, maxWidth: 520 }}>
              The auctioneer will bring the next player onto the block shortly. Live bids, countdown,
              and SOLD animations appear here automatically.
            </p>
            <div className="cpl-standby-metrics">
              <div className="cpl-standby-metric">
                <div className="cpl-standby-metric-num" style={{ color: 'var(--cpl-volt)' }}>
                  {availableCount}
                </div>
                <div className="muted" style={{ fontSize: '0.78rem', textTransform: 'uppercase' }}>
                  Available Players
                </div>
              </div>
              <div className="cpl-standby-metric">
                <div className="cpl-standby-metric-num" style={{ color: 'var(--cpl-gold)' }}>
                  {soldCount}
                </div>
                <div className="muted" style={{ fontSize: '0.78rem', textTransform: 'uppercase' }}>
                  Sold
                </div>
              </div>
              <div className="cpl-standby-metric">
                <div className="cpl-standby-metric-num" style={{ color: 'var(--cpl-magenta)' }}>
                  {unsoldCount}
                </div>
                <div className="muted" style={{ fontSize: '0.78rem', textTransform: 'uppercase' }}>
                  Unsold
                </div>
              </div>
            </div>
          </div>
        </main>
      )}

      {/* Bottom Team Budget Strip */}
      {teamsWithCount.length > 0 && (
        <footer className="cpl-team-strip" aria-label="Team Budgets">
          {teamsWithCount.map((team) => {
            const isLead = leadingTeam?.id === team.id;
            return (
              <div
                key={team.id}
                className={`cpl-team-chip ${isLead ? 'cpl-team-chip--leading' : ''}`}
                style={{ '--team-color': team.color_hex }}
              >
                <div className="cpl-team-chip-top">
                  <TeamCrest
                    shortCode={team.short_code}
                    colorHex={team.color_hex}
                    logoUrl={team.logo_url}
                    size="sm"
                    title={team.name}
                  />
                  <div style={{ minWidth: 0 }}>
                    <span className="cpl-team-chip-name" style={{ display: 'block' }}>
                      {team.name}
                    </span>
                    {team.captain_name && (
                      <span
                        style={{
                          display: 'block',
                          fontSize: '0.66rem',
                          color: 'var(--cpl-gold)',
                          whiteSpace: 'nowrap',
                          overflow: 'hidden',
                          textOverflow: 'ellipsis',
                        }}
                      >
                        C: {team.captain_name}
                      </span>
                    )}
                  </div>
                </div>
                <div className="cpl-team-chip-bottom">
                  <span className="cpl-team-chip-budget">
                    {Number(team.budget_remaining).toLocaleString('en-IN')}
                  </span>
                  <span className="cpl-team-chip-squad">
                    {team.squad_count}/{settings?.max_squad_size || 15}
                  </span>
                </div>
              </div>
            );
          })}
        </footer>
      )}

      {/* SOLD / UNSOLD Stamp + Gold Confetti Overlay */}
      <GoldConfetti active={Boolean(outcome && outcome.type === 'sold')} />

      {outcome && (
        <div className="cpl-outcome-overlay" role="dialog" aria-live="assertive">
          <div
            className={`cpl-panel cpl-outcome-card ${
              outcome.type === 'unsold' ? 'cpl-outcome-card--unsold' : ''
            }`}
          >
            <div className={`cpl-stamp ${outcome.type === 'unsold' ? 'cpl-stamp--unsold' : ''}`}>
              {outcome.type === 'sold' ? 'SOLD!' : 'UNSOLD'}
            </div>

            <h2 className="cpl-outcome-player">
              {outcome.player?.full_name || 'Player'}
            </h2>

            {outcome.type === 'sold' && outcome.team ? (
              <>
                <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
                  <TeamCrest
                    shortCode={outcome.team.short_code}
                    colorHex={outcome.team.color_hex}
                    logoUrl={outcome.team.logo_url}
                    size="md"
                  />
                  <span style={{ fontSize: '1.2rem', fontWeight: 700 }}>{outcome.team.name}</span>
                </div>
                <div className="cpl-outcome-price">
                  {formatPoints(outcome.price, currency)}
                </div>
              </>
            ) : (
              <p style={{ color: 'var(--cpl-text-muted)', margin: 0 }}>
                Returned to the unsold pool for potential re-auction.
              </p>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
