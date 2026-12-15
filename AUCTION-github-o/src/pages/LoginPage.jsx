import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useAuth } from '../context/AuthContext';
import { isSupabaseConfigured } from '../lib/supabase';
import BroadcastHero from '../components/broadcast/BroadcastHero';

export default function LoginPage() {
  const { user, profile, signIn, signUp, signOut } = useAuth();
  const navigate = useNavigate();

  const [mode, setMode] = useState('signin'); // 'signin' | 'signup'
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [success, setSuccess] = useState('');

  const handleSubmit = async (e) => {
    e.preventDefault();
    setError('');
    setSuccess('');
    setBusy(true);

    try {
      if (mode === 'signin') {
        const data = await signIn(email.trim(), password);
        setSuccess('Logged in! Redirecting...');
        if (data?.user) {
          navigate('/');
        }
      } else {
        await signUp(email.trim(), password);
        setSuccess(
          'Account created! If email confirmation is enabled in Supabase, check your inbox; otherwise sign in now.'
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
          <code>.env</code> file first, then restart <code>npm run dev</code>.
        </div>
      </div>
    );
  }

  if (user) {
    return (
      <div className="container stack">
        <BroadcastHero title="Account Active" subtitle="You are signed in to College Premier League." />
        <div className="card-dark stack" style={{ maxWidth: 480 }}>
          <p className="muted" style={{ margin: 0 }}>
            Email: <strong style={{ color: '#fff' }}>{profile?.email || user.email}</strong>
            <br />
            Role: <strong style={{ color: 'var(--cpl-gold)' }}>{profile?.role || 'owner'}</strong>
          </p>
          <div className="row">
            <button type="button" className="btn btn-primary" onClick={() => navigate('/')}>
              Go Home
            </button>
            <button type="button" className="btn" onClick={signOut}>
              Log Out
            </button>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="container stack">
      <BroadcastHero
        eyebrow="Franchise & Organizer Portal"
        title={mode === 'signin' ? 'Sign In' : 'Create Account'}
        subtitle="Log in to access the Team Owner bidding paddle or Admin Control Room."
      />

      <div className="card-dark stack" style={{ maxWidth: 460, width: '100%', margin: '0 auto' }}>
        <div className="row">
          <button
            type="button"
            className={`btn btn-sm ${mode === 'signin' ? 'btn-primary' : ''}`}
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
            <label htmlFor="auth-email">Email</label>
            <input
              id="auth-email"
              type="email"
              className="input"
              required
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              placeholder="name@college.edu"
            />
          </div>

          <div className="field">
            <label htmlFor="auth-password">Password</label>
            <input
              id="auth-password"
              type="password"
              className="input"
              required
              minLength={6}
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              placeholder="At least 6 characters"
            />
          </div>

          <button type="submit" className="btn btn-primary" disabled={busy}>
            {busy ? 'Please wait...' : mode === 'signin' ? 'Sign In' : 'Create Account'}
          </button>
        </form>
      </div>
    </div>
  );
}
