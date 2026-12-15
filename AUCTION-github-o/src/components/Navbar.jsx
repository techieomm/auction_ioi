import { Link, NavLink, useLocation } from 'react-router-dom';
import { useAuth } from '../context/AuthContext';

export default function Navbar() {
  const { user, profile, isAdmin, signOut } = useAuth();
  const location = useLocation();

  // Keep projector view (/screen) clean without the top navigation bar
  if (location.pathname === '/screen') {
    return null;
  }

  return (
    <header className="navbar">
      <div className="navbar-inner">
        <Link to="/" className="brand">
          <span className="brand-mark">CPL</span>
          <span>College Premier League</span>
        </Link>

        <nav className="nav-links" aria-label="Main navigation">
          <NavLink to="/register" className={({ isActive }) => `nav-link ${isActive ? 'active' : ''}`}>
            Register
          </NavLink>
          <NavLink to="/teams" className={({ isActive }) => `nav-link ${isActive ? 'active' : ''}`}>
            Teams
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
              <span className={`badge ${isAdmin ? 'badge-gold' : 'badge-volt'}`}>
                {isAdmin ? 'Admin' : 'Owner'}: {profile?.email || user.email}
              </span>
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
