import { useState } from 'react';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import { useAuth } from '../context/AuthContext';
import { useAuctionData } from '../hooks/useAuctionData';
import { formatPoints } from '../lib/auctionHelpers';
import { isSupabaseConfigured } from '../lib/supabase';
import BroadcastHero from '../components/broadcast/BroadcastHero';
import TeamCrest from '../components/broadcast/TeamCrest';

export default function LoginPage() {
  const { user, profile, isAdmin, signIn, signUp, signOut, getTeamIdForTournament } = useAuth();
  const { settings, activeTournament, teams, players, auctionState } = useAuctionData();
  const navigate = useNavigate();
  const location = useLocation();

  const [mode, setMode] = useState('signin'); // 'signin' | 'signup'
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [success, setSuccess] = useState('');

  const currency = settings?.currency_label || 'Pts';
  const myTeamId = getTeamIdForTournament(activeTournament?.id, teams);
  const myTeam = teams.find((t) => t.id === myTeamId) || null;
  const mySquadCount = myTeam
    ? players.filter((p) => p.sold_team_id === myTeam.id && p.auction_status === 'sold').length
    : 0;

  const resolveLandingPath = (nextProfile) => {
    const requestedFrom = location.state?.from;
    const roleIsAdmin = nextProfile?.role === 'admin';
    if (requestedFrom && requestedFrom !== '/login') {
      if (requestedFrom.startsWith('/admin') && !roleIsAdmin) {
        return '/team';
      }
      return requestedFrom;
    }
    return roleIsAdmin ? '/admin' : '/team';
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    setError('');
    setSuccess('');
    setBusy(true);

    try {
      if (mode === 'signin') {
        const data = await signIn(email.trim(), password);
        const target = resolveLandingPath(data?.profile);
        setSuccess(
          data?.profile?.role === 'admin'
            ? 'Signed in as Admin! Opening Control Room...'
            : 'Signed in! Opening your Franchise Dashboard...'
        );
        if (data?.user) {
          navigate(target, { replace: true });
        }
      } else {
        await signUp(email.trim(), password);
        setSuccess(
          'Account created! If email confirmation is enabled in Supabase, confirm your email first; otherwise sign in now. Ask the Admin to link your email to your team.'
        );
        setMode('signin');
      }
    } catch (err) {
      setError(err.message || 'Authentication failed.');
    } finally {
      setBusy(false);
    }
  };

  if (!isSupabaseConfigured) {
    return (
      <div className="container stack">
        <BroadcastHero title="Account Access" subtitle="Connect Supabase first to enable login." />
        <div className="card alert alert-warning">
          Please add <code>VITE_SUPABASE_URL</code> and <code>VITE_SUPABASE_ANON_KEY</code> to your{' '}
          <code>.env</code> file (or Vercel Environment Variables), then rebuild.
        </div>
      </div>
    );
  }

  if (user) {
    return (
      <div className="container stack">
        <BroadcastHero
          eyebrow="Authenticated Session"
          title={settings?.tournament_name || 'Auction Portal'}
          subtitle={`Signed in as ${profile?.email || user.email} • Jump directly to your workspace below.`}
          rightContent={
            <span className={`badge ${isAdmin ? 'badge-gold' : 'badge-volt'}`}>
              {isAdmin ? '★ Tournament Admin' : 'Team Owner'}
            </span>
          }
        />

        <div className="grid-2" style={{ alignItems: 'start' }}>
          <section className="card-dark stack">
            <div className="row-between">
              <h2 style={{ margin: 0 }}>Your Access</h2>
              <span className={`badge ${isAdmin ? 'badge-gold' : 'badge-volt'}`}>
                {isAdmin ? 'Admin' : 'Owner'}
              </span>
            </div>

            <div
              style={{
                padding: '14px',
                borderRadius: 10,
                background: 'rgba(255,255,255,0.04)',
                border: '1px solid var(--panel-border)',
              }}
              className="stack"
            >
              <div>
                <div className="muted" style={{ fontSize: '0.76rem', textTransform: 'uppercase' }}>
                  Account Email
                </div>
                <strong style={{ fontSize: '1.05rem' }}>{profile?.email || user.email}</strong>
              </div>

              {!isAdmin && (
                <div>
                  <div className="muted" style={{ fontSize: '0.76rem', textTransform: 'uppercase' }}>
                    Assigned Franchise ({settings?.tournament_name})
                  </div>
                  {myTeam ? (
                    <div className="row" style={{ marginTop: 6 }}>
                      <TeamCrest
                        shortCode={myTeam.short_code}
                        colorHex={myTeam.color_hex}
                        logoUrl={myTeam.logo_url}
                        size="md"
                        title={myTeam.name}
                      />
                      <div>
                        <strong style={{ fontSize: '1.1rem' }}>{myTeam.name}</strong>
                        <div className="muted" style={{ fontSize: '0.84rem' }}>
                          Purse Left: {formatPoints(myTeam.budget_remaining, currency)} • Squad:{' '}
                          {mySquadCount}/{settings?.max_squad_size || 15}
                        </div>
                      </div>
                    </div>
                  ) : (
                    <p className="muted" style={{ margin: '4px 0 0', fontSize: '0.88rem' }}>
                      Not linked to a team yet. Ask the Admin to assign your email in{' '}
                      <strong>Admin → Teams, Logos &amp; Budgets</strong>.
                    </p>
                  )}
                </div>
              )}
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
              <Link to="/teams" className="btn">
                All Teams &amp; Purses
              </Link>
              <Link to="/screen" className="btn btn-volt">
                Big Screen
              </Link>
              <button type="button" className="btn btn-danger" onClick={signOut}>
                Log Out
              </button>
            </div>
          </section>

          <section className="card-dark stack">
            <h2 style={{ margin: 0 }}>Live Tournament Snapshot</h2>
            <div className="grid-2">
              <div className="card" style={{ padding: 14 }}>
                <div className="muted" style={{ fontSize: '0.75rem', textTransform: 'uppercase' }}>
                  Active Tournament
                </div>
                <strong style={{ fontSize: '1.05rem', marginTop: 4 }}>
                  {settings?.tournament_name}
                </strong>
              </div>
              <div className="card" style={{ padding: 14 }}>
                <div className="muted" style={{ fontSize: '0.75rem', textTransform: 'uppercase' }}>
                  Auction Status
                </div>
                <strong style={{ fontSize: '1.05rem', marginTop: 4, color: 'var(--cpl-volt)' }}>
                  {(auctionState?.status || 'idle').toUpperCase()}
                </strong>
              </div>
              <div className="card" style={{ padding: 14 }}>
                <div className="muted" style={{ fontSize: '0.75rem', textTransform: 'uppercase' }}>
                  Teams Configured
                </div>
                <strong style={{ fontSize: '1.35rem', marginTop: 4, color: 'var(--cpl-gold)' }}>
                  {teams.length}
                </strong>
              </div>
              <div className="card" style={{ padding: 14 }}>
                <div className="muted" style={{ fontSize: '0.75rem', textTransform: 'uppercase' }}>
                  Approved Players
                </div>
                <strong style={{ fontSize: '1.35rem', marginTop: 4 }}>
                  {players.filter((p) => p.approval_status === 'approved').length}
                </strong>
              </div>
            </div>
          </section>
        </div>
      </div>
    );
  }

  return (
    <div className="container stack">
      <BroadcastHero
        eyebrow="Franchise & Organizer Portal"
        title={mode === 'signin' ? 'Sign In to Control Room' : 'Create Team Owner Account'}
        subtitle={`Active Tournament: ${settings?.tournament_name || 'Auction Live'} • Admins land directly in the Control Room; Owners land on their Bidding Paddle.`}
        rightContent={
          <div className="row">
            <span className="badge badge-volt">{teams.length} Teams</span>
            <span className="badge badge-gold">
              Status: {(auctionState?.status || 'idle').toUpperCase()}
            </span>
          </div>
        }
      />

      <div className="grid-2" style={{ alignItems: 'start' }}>
        {/* Left: Broadcast Portal Guide */}
        <section className="card-dark stack">
          <span className="badge badge-gold">Instant Role Routing</span>
          <h2 style={{ margin: 0 }}>One Login for Admins &amp; Owners</h2>
          <p className="muted" style={{ margin: 0 }}>
            Sign in once and we automatically open the right dashboard for your role.
          </p>

          <div className="stack" style={{ gap: 10 }}>
            <div
              style={{
                padding: 14,
                borderRadius: 10,
                background: 'rgba(245, 196, 0, 0.08)',
                border: '1px solid rgba(245, 196, 0, 0.3)',
              }}
            >
              <strong style={{ color: 'var(--cpl-gold)' }}>Tournament Admin / Auctioneer</strong>
              <div className="muted" style={{ fontSize: '0.86rem', marginTop: 4 }}>
                Lands directly in <code>/admin</code>: full overview of all teams, logos, purses,
                player pool, live bidding controls, and multi-tournament management.
              </div>
            </div>

            <div
              style={{
                padding: 14,
                borderRadius: 10,
                background: 'rgba(180, 240, 0, 0.08)',
                border: '1px solid rgba(180, 240, 0, 0.3)',
              }}
            >
              <strong style={{ color: 'var(--cpl-volt)' }}>Team Owner / Captain</strong>
              <div className="muted" style={{ fontSize: '0.86rem', marginTop: 4 }}>
                Lands directly on <code>/team</code>: live purse tracker, squad reserve guard, and
                1-tap mobile bidding paddle for your assigned franchise.
              </div>
            </div>

            <div
              style={{
                padding: 14,
                borderRadius: 10,
                background: 'rgba(255, 255, 255, 0.03)',
                border: '1px solid var(--panel-border)',
              }}
            >
              <strong>New Team Owner?</strong>
              <div className="muted" style={{ fontSize: '0.86rem', marginTop: 4 }}>
                Switch to <strong>Create Account</strong>, register with your email, and share that
                email with the Admin so they can link it to your franchise.
              </div>
            </div>
          </div>

          <div className="row">
            <Link to="/teams" className="btn btn-sm">
              View Public Teams
            </Link>
            <Link to="/screen" className="btn btn-sm btn-volt">
              Open Big Screen
            </Link>
            <Link to="/register" className="btn btn-sm">
              Player Registration
            </Link>
          </div>
        </section>

        {/* Right: Sign In / Sign Up Card */}
        <section
          className="card-dark stack"
          style={{
            borderColor: 'rgba(180, 240, 0, 0.35)',
            boxShadow: '0 18px 42px rgba(0, 0, 0, 0.55)',
          }}
        >
          <div className="row">
            <button
              type="button"
              className={`btn btn-sm ${mode === 'signin' ? 'btn-primary' : ''}`}
              style={{ flex: 1 }}
              onClick={() => {
                setMode('signin');
                setError('');
                setSuccess('');
              }}
            >
              Sign In
            </button>
            <button
              type="button"
              className={`btn btn-sm ${mode === 'signup' ? 'btn-primary' : ''}`}
              style={{ flex: 1 }}
              onClick={() => {
                setMode('signup');
                setError('');
                setSuccess('');
              }}
            >
              Create Account
            </button>
          </div>

          {error && <div className="alert alert-error">{error}</div>}
          {success && <div className="alert alert-success">{success}</div>}

          <form onSubmit={handleSubmit} className="stack">
            <div className="field">
              <label htmlFor="auth-email">Email Address</label>
              <input
                id="auth-email"
                type="email"
                className="input"
                required
                autoComplete="email"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="admin@college.edu or owner@college.edu"
              />
            </div>

            <div className="field">
              <label htmlFor="auth-password">Password</label>
              <div className="row" style={{ gap: 8, flexWrap: 'nowrap' }}>
                <input
                  id="auth-password"
                  type={showPassword ? 'text' : 'password'}
                  className="input"
                  required
                  minLength={6}
                  autoComplete={mode === 'signin' ? 'current-password' : 'new-password'}
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder="At least 6 characters"
                />
                <button
                  type="button"
                  className="btn btn-sm"
                  style={{ whiteSpace: 'nowrap' }}
                  onClick={() => setShowPassword((prev) => !prev)}
                  aria-label={showPassword ? 'Hide password' : 'Show password'}
                >
                  {showPassword ? 'Hide' : 'Show'}
                </button>
              </div>
            </div>

            <button type="submit" className="btn btn-primary" disabled={busy}>
              {busy
                ? 'Signing in...'
                : mode === 'signin'
                  ? 'Sign In & Open Dashboard'
                  : 'Create Owner Account'}
            </button>
          </form>
        </section>
      </div>
    </div>
  );
}
