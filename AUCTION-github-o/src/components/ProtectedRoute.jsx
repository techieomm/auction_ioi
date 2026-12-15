import { Link } from 'react-router-dom';
import { useAuth } from '../context/AuthContext';

export default function ProtectedRoute({ requireAdmin = false, children }) {
  const { user, profile, isAdmin, loading } = useAuth();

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
        <div className="card stack">
          <h2>Login Required</h2>
          <p className="muted">Please log in to view this page.</p>
          <div>
            <Link to="/login" className="btn btn-primary">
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
        <div className="card stack">
          <h2>Admin Access Only</h2>
          <p className="muted">
            You are signed in as <strong>{profile?.email || user.email}</strong> (role:{' '}
            <code>{profile?.role || 'owner'}</code>). Only an admin can open this page.
          </p>
          <div>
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
