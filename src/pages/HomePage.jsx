import { Link } from 'react-router-dom';
import { isSupabaseConfigured } from '../lib/supabase';
import { useAuth } from '../context/AuthContext';
import { useAuctionData } from '../hooks/useAuctionData';
import { formatPoints } from '../lib/auctionHelpers';
import BroadcastHero from '../components/broadcast/BroadcastHero';
import TeamCrest from '../components/broadcast/TeamCrest';

export default function HomePage() {
  const { user, isAdmin, profile, getTeamIdForTournament } = useAuth();
  const { loading, error, multiTournamentReady, tournaments, activeTournament, settings, teams } =
    useAuctionData();

  const currency = settings?.currency_label || 'Pts';
  const myTeamId = getTeamIdForTournament(activeTournament?.id, teams);
  const myTeam = teams.find((t) => t.id === myTeamId) || null;

  const systemOk = isSupabaseConfigured && !error && !loading;

  return (
    <div className="container stack">
      <BroadcastHero
        eyebrow="T20 Player Auction Broadcast"
        title={settings?.tournament_name || 'College Premier League'}
        subtitle="Real-time player auction platform with custom teams & logos, multi-tournament support, mobile owner paddles, and 1920x1080 projector stage."
        rightContent={
          <div className="cpl-hero-meta">
            {!loading && (
              <span className={`badge ${systemOk ? 'badge-green' : 'badge-gold'}`}>
                {!isSupabaseConfigured
                  ? '● Setup Needed'
                  : error
                    ? '● DB Error'
                    : '● System Online'}
              </span>
            )}
            <div className="row">
              <span className="badge badge-gold">
                Purse: {formatPoints(settings?.default_budget || 100000, currency)}
              </span>
              <span className="badge badge-volt">
                Teams: {teams.length} • Squad: {settings?.min_squad_size || 11}–
                {settings?.max_squad_size || 15}
              </span>
            </div>
          </div>
        }
      />

      {!isSupabaseConfigured && (
        <div className="alert alert-warning">
          <strong>Setup Note:</strong> Supabase keys are not filled in <code>.env</code> yet.
        </div>
      )}

      {error && (
        <div className="alert alert-warning">
          <strong>Setup Note:</strong> {error}
        </div>
      )}

      {user && (
        <div className="card-dark row-between" style={{ borderColor: 'rgba(180, 240, 0, 0.4)' }}>
          <div className="row">
            {myTeam && !isAdmin && (
              <TeamCrest
                shortCode={myTeam.short_code}
                colorHex={myTeam.color_hex}
                logoUrl={myTeam.logo_url}
                size="md"
                title={myTeam.name}
              />
            )}
            <div>
              <div className="muted" style={{ fontSize: '0.8rem', textTransform: 'uppercase' }}>
                Signed in as {isAdmin ? 'Tournament Admin' : 'Team Owner'}
              </div>
              <strong>{profile?.email || user.email}</strong>
              {myTeam && !isAdmin && (
                <div className="muted" style={{ fontSize: '0.84rem' }}>
                  Team: <strong style={{ color: '#fff' }}>{myTeam.name}</strong> • Purse Left:{' '}
                  <strong style={{ color: 'var(--cpl-gold)' }}>
                    {formatPoints(myTeam.budget_remaining, currency)}
                  </strong>
                </div>
              )}
            </div>
          </div>

          <div className="row">
            {isAdmin ? (
              <Link to="/admin" className="btn btn-primary">
                Open Admin Control Room →
              </Link>
            ) : (
              <Link to="/team" className="btn btn-primary">
                Open My Bidding Paddle →
              </Link>
            )}
          </div>
        </div>
      )}

      {multiTournamentReady && tournaments.length > 1 && (
        <div className="alert alert-success">
          <strong>{tournaments.length} Tournaments Configured</strong> — Currently live:{' '}
          <strong>{settings?.tournament_name}</strong>. Admins can switch or create tournaments
          anytime in <code>/admin</code>.
        </div>
      )}

      <div className="grid-3">
        <div className="card stack">
          <span className="badge badge-volt">Public Form</span>
          <h3>Player Registration</h3>
          <p className="muted">
            Students sign up with photo, department, year, and role. Phone numbers stay private to
            admins.
          </p>
          <Link to="/register" className="btn btn-primary">
            Open /register
          </Link>
        </div>

        <div className="card stack">
          <span className="badge badge-magenta">Projector 1920×1080</span>
          <h3>Big Screen Broadcast</h3>
          <p className="muted">
            Stadium stage with circular timer, team logos, sound effects, gold confetti, and SOLD
            stamp.
          </p>
          <Link to="/screen" className="btn btn-volt">
            Open /screen
          </Link>
        </div>

        <div className="card stack">
          <span className="badge badge-gold">Mobile-First</span>
          <h3>Team Owner Bidding</h3>
          <p className="muted">
            Live purse tracker, squad reserve guard, and thumb-friendly BID button for team
            captains.
          </p>
          <Link to="/team" className="btn">
            Open /team
          </Link>
        </div>

        <div className="card stack">
          <span className="badge badge-volt">Public Roster</span>
          <h3>Team Squads &amp; Purses</h3>
          <p className="muted">
            View all {teams.length || 'configured'} teams, logos, remaining purses, total spend,
            and player rosters.
          </p>
          <Link to="/teams" className="btn">
            Open /teams
          </Link>
        </div>

        <div className="card stack">
          <span className="badge badge-gold">Control Room</span>
          <h3>Admin Console</h3>
          <p className="muted">
            Full overview of all teams, custom logos, purses, multiple tournaments, live rounds,
            and Excel import/export.
          </p>
          <Link to="/admin" className="btn">
            Open /admin
          </Link>
        </div>

        <div className="card stack">
          <span className="badge">Accounts</span>
          <h3>Admin &amp; Owner Login</h3>
          <p className="muted">
            Sign in to jump straight into the Admin Control Room or your Team Owner bidding paddle.
          </p>
          <Link to="/login" className="btn">
            Open /login
          </Link>
        </div>
      </div>
    </div>
  );
}
