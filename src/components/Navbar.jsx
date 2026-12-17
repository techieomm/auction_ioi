import { Link, NavLink, useLocation } from 'react-router-dom';
import { useAuth } from '../context/AuthContext';
import { useAuctionData } from '../hooks/useAuctionData';

function getBrandMark(name = 'CPL') {
  const words = String(name).trim().split(/\s+/).filter(Boolean);
  if (words.length >= 2) {
    return words
      .slice(0, 3)
      .map((w) => w[0].toUpperCase())
      .join('');
  }
  return String(name).slice(0, 3).toUpperCase() || 'CPL';
}

export default function Navbar() {
  const { user, profile, isAdmin, signOut } = useAuth();
  const { settings } = useAuctionData();
  const location = useLocation();

  // Keep projector view (/screen) clean without the top navigation bar
  if (location.pathname === '/screen') {
    return null;
  }

  const tournamentName = settings?.tournament_name || 'College Premier League';

  return (
    <header className="navbar">
      <div className="navbar-inner">
        <Link to="/" className="brand">
          <span className="brand-mark">{getBrandMark(tournamentName)}</span>
          <span>{tournamentName}</span>
        </Link>

        <nav className="nav-links" aria-label="Main navigation">
          <NavLink to="/register" className={({ isActive }) => `nav-link ${isActive ? 'active' : ''}`}>
            Register
          </NavLink>
          <NavLink to="/teams" className={({ isActive }) => `nav-link ${isActive ? 'active' : ''}`}>
            Teams
          </NavLink>
          <NavLink to="/dashboard" className={({ isActive }) => `nav-link ${isActive ? 'active' : ''}`}>
            Dashboard
          </NavLink>
          <NavLink to="/team" className={({ isActive }) => `nav-link ${isActive ? 'active' : ''}`}>
            Owner Bid
          </NavLink>
          <NavLink to="/screen" className={({ isActive }) => `nav-link ${isActive ? 'active' : ''}`}>
            Big Screen
          </NavLink>
          {isAdmin && (
            <NavLink to="/admin" className={({ isActive }) => `nav-link ${isActive ? 'active' : ''}`}>
              Admin
            </NavLink>
          )}
        </nav>

        <div className="nav-auth">
          {user ? (
            <>
              <Link
                to={isAdmin ? '/admin' : '/team'}
                className={`badge ${isAdmin ? 'badge-gold' : 'badge-volt'}`}
                style={{ textDecoration: 'none' }}
              >
                {isAdmin ? 'Admin' : 'Owner'}: {profile?.email || user.email}
              </Link>
              <button type="button" className="btn btn-sm" onClick={signOut}>
                Log Out
              </button>
            </>
          ) : (
            <Link to="/login" className="btn btn-primary btn-sm">
              Log In
            </Link>
          )}
        </div>
      </div>
    </header>
  );
}
