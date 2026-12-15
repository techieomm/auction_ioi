import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { isSupabaseConfigured, supabase } from '../lib/supabase';
import { useAuth } from '../context/AuthContext';
import BroadcastHero from '../components/broadcast/BroadcastHero';

export default function HomePage() {
  const { user, isAdmin, profile } = useAuth();
  const [dbStatus, setDbStatus] = useState({ checked: false, ok: false, message: '' });
  const [settings, setSettings] = useState(null);

  useEffect(() => {
    let active = true;
    async function checkConnection() {
      if (!isSupabaseConfigured || !supabase) {
        if (active) {
          setDbStatus({
            checked: true,
            ok: false,
            message: 'Supabase keys are not filled in .env yet.',
          });
        }
        return;
      }

      const { data, error } = await supabase
        .from('auction_settings')
        .select('tournament_name, currency_label, default_budget, min_squad_size, max_squad_size')
        .eq('id', 1)
        .maybeSingle();

      if (!active) return;

      if (error) {
        setDbStatus({
          checked: true,
          ok: false,
          message: `Database error: ${error.message}`,
        });
      } else if (!data) {
        setDbStatus({
          checked: true,
          ok: false,
          message: 'Connected, but 04_seed.sql has not been run yet.',
        });
      } else {
        setSettings(data);
        setDbStatus({
          checked: true,
          ok: true,
          message: 'Connected to Supabase Postgres & Realtime ready.',
        });
      }
    }

    checkConnection();
    return () => {
      active = false;
    };
  }, []);

  return (
    <div className="container stack">
      <BroadcastHero
        eyebrow="T20 Player Auction Broadcast"
        title={settings?.tournament_name || 'College Premier League'}
        subtitle="Real-time player auction platform with server-locked bidding, mobile owner paddles, and 1920x1080 projector stage."
        rightContent={
          <div className="cpl-hero-meta">
            {dbStatus.checked && (
              <span className={`badge ${dbStatus.ok ? 'badge-green' : 'badge-gold'}`}>
                {dbStatus.ok ? '● System Online' : '● Setup Needed'}
              </span>
            )}
            {settings && (
              <div className="row">
                <span className="badge badge-gold">
                  Purse: {Number(settings.default_budget).toLocaleString('en-IN')} {settings.currency_label}
                </span>
                <span className="badge badge-volt">
                  Squad: {settings.min_squad_size}–{settings.max_squad_size}
                </span>
              </div>
            )}
          </div>
        }
      />

      {dbStatus.checked && !dbStatus.ok && (
        <div className="alert alert-warning">
          <strong>Setup Note:</strong> {dbStatus.message}
        </div>
      )}

      {user && (
        <div className="alert alert-success">
          Signed in as <strong>{profile?.email || user.email}</strong> — Role:{' '}
          <strong>{isAdmin ? 'Admin' : 'Team Owner'}</strong>
        </div>
      )}

      <div className="grid-3">
        <div className="card stack">
          <span className="badge badge-volt">Public Form</span>
          <h3>Player Registration</h3>
          <p className="muted">
            Students sign up with photo, department, year, and role. Phone numbers stay private to admins.
          </p>
          <Link to="/register" className="btn btn-primary">
            Open /register
          </Link>
        </div>

        <div className="card stack">
          <span className="badge badge-magenta">Projector 1920×1080</span>
          <h3>Big Screen Broadcast</h3>
          <p className="muted">
            Stadium stage with circular timer, bid pulse, sound effects, gold confetti, and SOLD stamp.
          </p>
          <Link to="/screen" className="btn btn-volt">
            Open /screen
          </Link>
        </div>

        <div className="card stack">
          <span className="badge badge-gold">Mobile-First</span>
          <h3>Team Owner Bidding</h3>
          <p className="muted">
            Live purse tracker, squad reserve guard, and thumb-friendly BID button for team captains.
          </p>
          <Link to="/team" className="btn">
            Open /team
          </Link>
        </div>

        <div className="card stack">
          <span className="badge badge-volt">Public Roster</span>
          <h3>Final Team Squads</h3>
          <p className="muted">
            View all 8 franchises, remaining purses, total spend, and final player rosters.
          </p>
          <Link to="/teams" className="btn">
            Open /teams
          </Link>
        </div>

        <div className="card stack">
          <span className="badge badge-gold">Control Room</span>
          <h3>Admin Console</h3>
          <p className="muted">
            Approve registrations, manage teams, run live rounds, undo, and import/export Excel.
          </p>
          <Link to="/admin" className="btn">
            Open /admin
          </Link>
        </div>

        <div className="card stack">
          <span className="badge">Accounts</span>
          <h3>Admin & Owner Login</h3>
          <p className="muted">
            Sign in or create a team owner account so the admin can link you to your franchise.
          </p>
          <Link to="/login" className="btn">
            Open /login
          </Link>
        </div>
      </div>
    </div>
  );
}
