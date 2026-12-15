import { Link, useLocation } from 'react-router-dom';
import { useAuth } from '../context/AuthContext';

export default function ProtectedRoute({ requireAdmin = false, children }) {
  const { user, profile, isAdmin, loading } = useAuth();
  const location = useLocation();

  if (loading) {
    return (
      <div className="container">
        <div className="card">Checking your account permissions...</div>
      </div>
    );
  }

  if (!user) {
    return (
      <div className="container">
        <div className="card-dark stack" style={{ maxWidth: 480, margin: '24px auto' }}>
          <span className="badge badge-gold">Protected Portal</span>
          <h2 style={{ margin: 0 }}>Login Required</h2>
          <p className="muted" style={{ margin: 0 }}>
            Sign in with your Admin or Team Owner account to open{' '}
            <code>{location.pathname}</code>. You will be redirected right back after login.
          </p>
          <div>
            <Link to="/login" state={{ from: location.pathname }} className="btn btn-primary">
              Go to Login
            </Link>
          </div>
        </div>
      </div>
    );
  }

  if (requireAdmin && !isAdmin) {
    return (
      <div className="container">
        <div className="card-dark stack" style={{ maxWidth: 520, margin: '24px auto' }}>
          <span className="badge badge-red">Restricted Area</span>
          <h2 style={{ margin: 0 }}>Admin Access Only</h2>
          <p className="muted" style={{ margin: 0 }}>
            You are signed in as <strong>{profile?.email || user.email}</strong> (role:{' '}
            <code>{profile?.role || 'owner'}</code>). Only an admin can open the Control Room.
          </p>
          <div className="row">
            <Link to="/team" className="btn btn-primary">
              Open My Team Paddle
            </Link>
            <Link to="/" className="btn">
              Back to Home
            </Link>
          </div>
        </div>
      </div>
    );
  }

  return children;
}
