import { useState } from 'react';
import { useAuctionData } from '../hooks/useAuctionData';
import { formatPoints } from '../lib/auctionHelpers';
import BroadcastHero from '../components/broadcast/BroadcastHero';
import TeamCrest from '../components/broadcast/TeamCrest';
import { EmptyState, ErrorState, LoadingState } from '../components/broadcast/StatusState';

export default function TeamsPage() {
  const [selectedTournamentId, setSelectedTournamentId] = useState(null);
  const {
    loading,
    error,
    multiTournamentReady,
    tournaments,
    activeTournament,
    settings,
    teams,
    players,
    refresh,
  } = useAuctionData({ tournamentId: selectedTournamentId });

  const currency = settings?.currency_label || 'Pts';

  const totalSold = players.filter((p) => p.auction_status === 'sold').length;
  const totalAvailable = players.filter((p) => p.auction_status === 'available').length;
  const totalUnsold = players.filter((p) => p.auction_status === 'unsold').length;

  return (
    <div className="container stack">
      <BroadcastHero
        eyebrow="Franchise Squads & Purse"
        title={settings?.tournament_name || 'College Premier League'}
        subtitle={`Live rosters, custom team logos, total spent, and remaining purses across ${teams.length} team(s).`}
        rightContent={
          <div className="row">
            <span className="badge badge-green">Sold: {totalSold}</span>
            <span className="badge badge-volt">Available: {totalAvailable}</span>
            <span className="badge badge-magenta">Unsold: {totalUnsold}</span>
          </div>
        }
      />

      {multiTournamentReady && tournaments.length > 1 && (
        <div className="card-dark row-between" style={{ padding: '10px 16px' }}>
          <span className="muted" style={{ fontSize: '0.86rem' }}>
            Viewing Tournament:
          </span>
          <select
            className="select"
            style={{ maxWidth: 320 }}
            value={activeTournament?.id || ''}
            onChange={(e) => setSelectedTournamentId(e.target.value)}
          >
            {tournaments.map((t) => (
              <option key={t.id} value={t.id}>
                {t.name} {t.is_active ? '★ (Active Live)' : ''}
              </option>
            ))}
          </select>
        </div>
      )}

      {loading && <LoadingState message="Loading team rosters..." />}
      {error && <ErrorState message={error} onRetry={refresh} />}

      {!loading && !error && teams.length === 0 && (
        <EmptyState
          title="No teams created yet"
          description="Once the admin creates teams in /admin → Teams, Logos & Budgets, squads will appear here."
        />
      )}

      {!loading && !error && teams.length > 0 && (
        <div className="grid-2">
          {teams.map((team) => {
            const squad = players.filter(
              (p) => p.sold_team_id === team.id && p.auction_status === 'sold'
            );
            const totalSpent = squad.reduce((sum, p) => sum + Number(p.sold_price || 0), 0);

            return (
              <section
                key={team.id}
                className="card-dark stack"
                style={{
                  borderColor: `${team.color_hex}66`,
                  boxShadow: `0 16px 36px rgba(2, 5, 20, 0.55), inset 0 2px 0 ${team.color_hex}`,
                }}
              >
                <div className="row-between">
                  <div className="row">
                    <TeamCrest
                      shortCode={team.short_code}
                      colorHex={team.color_hex}
                      logoUrl={team.logo_url}
                      size="md"
                      title={team.name}
                    />
                    <div>
                      <h2 style={{ margin: 0 }}>{team.name}</h2>
                      <span className="muted" style={{ fontSize: '0.84rem' }}>
                        Squad: {squad.length} / {settings?.max_squad_size || 15} (min{' '}
                        {settings?.min_squad_size || 11})
                      </span>
                      {team.captain_name && (
                        <div style={{ fontSize: '0.82rem', color: 'var(--cpl-gold)', marginTop: 2 }}>
                          Captain: <strong>{team.captain_name}</strong>
                        </div>
                      )}
                    </div>
                  </div>
                  <div className="cpl-purse-meta">
                    <div className="muted" style={{ fontSize: '0.75rem', textTransform: 'uppercase' }}>
                      Purse Left
                    </div>
                    <div className="cpl-money" style={{ fontSize: '1.75rem', lineHeight: 1 }}>
                      {formatPoints(team.budget_remaining, currency)}
                    </div>
                    <div className="muted" style={{ fontSize: '0.78rem' }}>
                      Spent: {formatPoints(totalSpent, currency)}
                    </div>
                  </div>
                </div>

                {squad.length === 0 ? (
                  <div
                    style={{
                      padding: '14px',
                      borderRadius: 12,
                      background: 'rgba(255,255,255,0.03)',
                      color: 'var(--cpl-text-dim)',
                      fontSize: '0.86rem',
                    }}
                  >
                    No players bought yet.
                  </div>
                ) : (
                  <div className="table-wrap">
                    <table>
                      <thead>
                        <tr>
                          <th>#</th>
                          <th>Player</th>
                          <th>Role</th>
                          <th style={{ textAlign: 'right' }}>Price</th>
                        </tr>
                      </thead>
                      <tbody>
                        {squad.map((p, idx) => (
                          <tr key={p.id}>
                            <td>{idx + 1}</td>
                            <td>
                              <strong>{p.full_name}</strong>
                              {(p.is_captain || p.id === team.captain_player_id) && (
                                <span
                                  className="badge badge-gold"
                                  style={{ marginLeft: 6, padding: '1px 6px', fontSize: '0.68rem' }}
                                >
                                  C
                                </span>
                              )}
                              <div className="muted" style={{ fontSize: '0.76rem' }}>
                                {[p.department, p.year_of_study].filter(Boolean).join(' • ')}
                              </div>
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
            );
          })}
        </div>
      )}
    </div>
  );
}
