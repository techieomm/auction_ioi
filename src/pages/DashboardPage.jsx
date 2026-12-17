import { useMemo } from 'react';
import { useAuctionData } from '../hooks/useAuctionData';
import { formatPoints } from '../lib/auctionHelpers';
import BroadcastHero from '../components/broadcast/BroadcastHero';
import TeamCrest from '../components/broadcast/TeamCrest';
import { EmptyState, ErrorState, LoadingState } from '../components/broadcast/StatusState';

export default function DashboardPage() {
  const { loading, error, settings, teams, players, auctionLogs, bids, refresh } = useAuctionData();
  const currency = settings?.currency_label || 'Pts';
  const soldPlayers = useMemo(() => players.filter((p) => p.auction_status === 'sold'), [players]);
  const availablePlayers = players.filter((p) => p.approval_status === 'approved' && p.auction_status === 'available');
  const totalSpent = soldPlayers.reduce((sum, p) => sum + Number(p.sold_price || 0), 0);
  const latestSale = auctionLogs.find((log) => log.action === 'sold') || null;
  const latestBid = bids[0] || null;
  const latestPlayer = latestSale ? players.find((p) => p.id === latestSale.player_id) : null;
  const latestTeam = latestSale ? teams.find((t) => t.id === latestSale.team_id) : null;

  return (
    <div className="container stack">
      <BroadcastHero
        eyebrow="Live Auction Overview"
        title={`${settings?.tournament_name || 'Tournament'} Dashboard`}
        subtitle="Public live dashboard — team squads, purse balance, latest purchase and auction activity. No login required."
        rightContent={<span className="badge badge-green">LIVE DATA</span>}
      />
      {loading && <LoadingState message="Loading live dashboard..." />}
      {error && <ErrorState message={error} onRetry={refresh} />}
      {!loading && !error && (
        <>
          <div className="grid-2">
            {[
              ['Players Sold', soldPlayers.length],
              ['Players Available', availablePlayers.length],
              ['Total Teams', teams.length],
              ['Total Spent', formatPoints(totalSpent, currency)],
            ].map(([label, value]) => (
              <div className="card-dark stack" key={label} style={{ padding: 18 }}>
                <span className="muted" style={{ fontSize: '.78rem', textTransform: 'uppercase' }}>{label}</span>
                <strong style={{ fontSize: 'clamp(1.5rem,3vw,2.2rem)', color: 'var(--cpl-gold)' }}>{value}</strong>
              </div>
            ))}
          </div>

          <section className="card-dark row-between" style={{ flexWrap: 'wrap', gap: 16 }}>
            <div>
              <span className="muted" style={{ textTransform: 'uppercase', fontSize: '.75rem' }}>Latest Player Bought</span>
              <h2 style={{ margin: '5px 0' }}>{latestPlayer?.full_name || 'No purchase yet'}</h2>
              {latestPlayer && <span className="muted">{latestPlayer.role} · {latestTeam?.name || 'Team'} · {new Date(latestSale.created_at).toLocaleString()}</span>}
            </div>
            {latestSale && <strong className="cpl-money" style={{ fontSize: '2rem' }}>{formatPoints(latestSale.amount, currency)}</strong>}
            {latestBid && <span className="badge badge-volt">Latest bid: {formatPoints(latestBid.amount, currency)}</span>}
          </section>

          {teams.length === 0 ? <EmptyState title="No teams yet" description="Team details will appear here once the auction admin creates teams." /> : (
            <div className="grid-2">
              {teams.map((team) => {
                const squad = soldPlayers.filter((p) => p.sold_team_id === team.id);
                const spent = squad.reduce((sum, p) => sum + Number(p.sold_price || 0), 0);
                return (
                  <section key={team.id} className="card-dark stack" style={{ borderColor: `${team.color_hex}66`, boxShadow: `inset 0 2px 0 ${team.color_hex}` }}>
                    <div className="row-between" style={{ gap: 12 }}>
                      <div className="row">
                        <TeamCrest shortCode={team.short_code} colorHex={team.color_hex} logoUrl={team.logo_url} size="md" title={team.name} />
                        <div><h2 style={{ margin: 0 }}>{team.name}</h2><span className="muted">{squad.length} player(s) bought</span></div>
                      </div>
                      <div style={{ textAlign: 'right' }}><span className="muted" style={{ fontSize: '.72rem' }}>PURSE LEFT</span><div className="cpl-money" style={{ fontSize: '1.5rem' }}>{formatPoints(team.budget_remaining, currency)}</div><span className="muted">Spent: {formatPoints(spent, currency)}</span></div>
                    </div>
                    {squad.length === 0 ? <p className="muted" style={{ margin: 0 }}>No players bought yet.</p> : (
                      <div className="table-wrap"><table><thead><tr><th>#</th><th>Player</th><th>Role</th><th style={{ textAlign: 'right' }}>Bought For</th></tr></thead><tbody>
                        {squad.map((p, index) => <tr key={p.id}><td>{index + 1}</td><td><strong>{p.full_name}</strong><div className="muted" style={{ fontSize: '.75rem' }}>{[p.department, p.year_of_study].filter(Boolean).join(' · ')}</div></td><td>{p.role}</td><td style={{ textAlign: 'right' }} className="cpl-money">{formatPoints(p.sold_price, currency)}</td></tr>)}
                      </tbody></table></div>
                    )}
                  </section>
                );
              })}
            </div>
          )}
        </>
      )}
    </div>
  );
}
