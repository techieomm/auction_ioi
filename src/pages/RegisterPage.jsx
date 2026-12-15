import { useState } from 'react';
import { isSupabaseConfigured, supabase } from '../lib/supabase';
import { useAuctionData } from '../hooks/useAuctionData';
import BroadcastHero from '../components/broadcast/BroadcastHero';

const MAX_PHOTO_BYTES = 2 * 1024 * 1024; // 2 MB
const ALLOWED_TYPES = ['image/jpeg', 'image/png', 'image/webp'];

export default function RegisterPage() {
  const { multiTournamentReady, activeTournament, settings } = useAuctionData();
  const [fullName, setFullName] = useState('');
  const [email, setEmail] = useState('');
  const [department, setDepartment] = useState('');
  const [yearOfStudy, setYearOfStudy] = useState('Batch 2026');
  const [phone, setPhone] = useState('');
  const [role, setRole] = useState('Batsman');
  const [skillRating, setSkillRating] = useState('8');
  const [legalBowlingAction, setLegalBowlingAction] = useState('N/A');
  const [battingStyle, setBattingStyle] = useState('Right-hand');
  const [bowlingStyle, setBowlingStyle] = useState('Right-arm Medium');

  const [photoFile, setPhotoFile] = useState(null);
  const [photoPreview, setPhotoPreview] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [submittedId, setSubmittedId] = useState('');

  const handlePhotoChange = (e) => {
    setError('');
    const file = e.target.files?.[0];
    if (!file) {
      setPhotoFile(null);
      setPhotoPreview('');
      return;
    }

    if (!ALLOWED_TYPES.includes(file.type)) {
      setError('Photo must be a JPEG, PNG, or WebP image.');
      e.target.value = '';
      return;
    }
    if (file.size > MAX_PHOTO_BYTES) {
      setError('Photo is too large. Maximum allowed size is 2 MB.');
      e.target.value = '';
      return;
    }

    setPhotoFile(file);
    setPhotoPreview(URL.createObjectURL(file));
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    setError('');

    if (!isSupabaseConfigured || !supabase) {
      setError('Supabase is not configured yet.');
      return;
    }

    setBusy(true);
    try {
      let photoUrl = null;

      if (photoFile) {
        const ext = photoFile.name.split('.').pop()?.toLowerCase() || 'jpg';
        const uniqueName =
          typeof crypto !== 'undefined' && crypto.randomUUID
            ? `${crypto.randomUUID()}.${ext}`
            : `${Date.now()}-${Math.random().toString(36).slice(2)}.${ext}`;
        const storagePath = `registrations/${uniqueName}`;

        const { error: uploadError } = await supabase.storage
          .from('player-photos')
          .upload(storagePath, photoFile, {
            cacheControl: '3600',
            upsert: false,
          });

        if (uploadError) {
          throw new Error(`Photo upload failed: ${uploadError.message}`);
        }

        const { data: publicUrlData } = supabase.storage
          .from('player-photos')
          .getPublicUrl(storagePath);
        photoUrl = publicUrlData?.publicUrl || null;
      }

      const rpcParams = {
        p_full_name: fullName,
        p_department: department,
        p_year_of_study: yearOfStudy,
        p_phone: phone,
        p_role: role,
        p_batting_style: battingStyle,
        p_bowling_style: bowlingStyle,
        p_photo_url: photoUrl,
        p_email: email,
        p_skill_rating: Number(skillRating) || null,
        p_legal_bowling_action: legalBowlingAction,
      };
      if (multiTournamentReady && activeTournament?.id) {
        rpcParams.p_tournament_id = activeTournament.id;
      }

      const { data, error: rpcError } = await supabase.rpc('register_player', rpcParams);

      if (rpcError) throw rpcError;

      setSubmittedId(data || 'registered');
      setFullName('');
      setEmail('');
      setDepartment('');
      setPhone('');
      setPhotoFile(null);
      setPhotoPreview('');
    } catch (err) {
      setError(err.message || 'Could not submit registration.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="container stack">
      <BroadcastHero
        eyebrow={`${settings?.tournament_name || 'Tournament'} • Player Draft Entry`}
        title="Register for the Auction"
        subtitle="Fill in your cricket profile below. All registrations require admin approval before entering the auction pool."
      />

      {submittedId ? (
        <div className="card-dark stack" style={{ maxWidth: 620, margin: '0 auto' }}>
          <span className="badge badge-green">Registration Submitted</span>
          <h2>You Are in the Approval Queue!</h2>
          <p className="muted" style={{ margin: 0 }}>
            Thank you for registering for the College Premier League. Once the tournament admin approves
            your entry, your player card will appear in the auction pool. Your phone and email stay
            private and are visible only to admins.
          </p>
          <div>
            <button
              type="button"
              className="btn btn-primary"
              onClick={() => setSubmittedId('')}
            >
              Register Another Player
            </button>
          </div>
        </div>
      ) : (
        <div className="card-dark" style={{ maxWidth: 760, width: '100%', margin: '0 auto' }}>
          {error && (
            <div className="alert alert-error" style={{ marginBottom: 16 }}>
              {error}
            </div>
          )}

          <form onSubmit={handleSubmit} className="stack">
            <div className="grid-2">
              <div className="field">
                <label htmlFor="reg-name">Full Name *</label>
                <input
                  id="reg-name"
                  className="input"
                  required
                  value={fullName}
                  onChange={(e) => setFullName(e.target.value)}
                  placeholder="e.g. Aarav Deshmukh"
                />
              </div>

              <div className="field">
                <label htmlFor="reg-email">College Email * (Admin Only)</label>
                <input
                  id="reg-email"
                  type="email"
                  className="input"
                  required
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="name.sot26@pwioi.com"
                />
              </div>

              <div className="field">
                <label htmlFor="reg-phone">Phone Number (Admin Only)</label>
                <input
                  id="reg-phone"
                  type="tel"
                  className="input"
                  value={phone}
                  onChange={(e) => setPhone(e.target.value)}
                  placeholder="10-digit mobile number"
                />
              </div>

              <div className="field">
                <label htmlFor="reg-dept">School / Department *</label>
                <input
                  id="reg-dept"
                  className="input"
                  required
                  value={department}
                  onChange={(e) => setDepartment(e.target.value)}
                  placeholder="e.g. SOT, SOH, Computer Science"
                />
              </div>

              <div className="field">
                <label htmlFor="reg-year">Batch / Year *</label>
                <select
                  id="reg-year"
                  className="select"
                  value={yearOfStudy}
                  onChange={(e) => setYearOfStudy(e.target.value)}
                >
                  <option value="Batch 2026">Batch 2026</option>
                  <option value="Batch 2025">Batch 2025</option>
                  <option value="1st Year">1st Year</option>
                  <option value="2nd Year">2nd Year</option>
                  <option value="3rd Year">3rd Year</option>
                  <option value="Final Year">Final Year</option>
                  <option value="Postgrad">Postgrad</option>
                </select>
              </div>

              <div className="field">
                <label htmlFor="reg-role">How will you contribute? (Role) *</label>
                <select
                  id="reg-role"
                  className="select"
                  value={role}
                  onChange={(e) => setRole(e.target.value)}
                >
                  <option value="Batsman">Batsman</option>
                  <option value="Bowler">Bowler</option>
                  <option value="All-rounder">All-rounder</option>
                  <option value="Wicketkeeper">Wicketkeeper</option>
                </select>
              </div>

              <div className="field">
                <label htmlFor="reg-rating">Cricket Skill Rating (1–10) *</label>
                <select
                  id="reg-rating"
                  className="select"
                  value={skillRating}
                  onChange={(e) => setSkillRating(e.target.value)}
                >
                  {[10, 9, 8, 7, 6, 5, 4, 3, 2, 1].map((n) => (
                    <option key={n} value={n}>
                      {n} / 10
                    </option>
                  ))}
                </select>
              </div>

              <div className="field">
                <label htmlFor="reg-action">
                  If bowling: bowl without jerk? (arm angle &le; 15&deg;)
                </label>
                <select
                  id="reg-action"
                  className="select"
                  value={legalBowlingAction}
                  onChange={(e) => setLegalBowlingAction(e.target.value)}
                >
                  <option value="Yes">Yes (Clean action)</option>
                  <option value="No">No</option>
                  <option value="N/A">N/A (Not bowling)</option>
                </select>
              </div>

              <div className="field">
                <label htmlFor="reg-bat">Batting Style</label>
                <select
                  id="reg-bat"
                  className="select"
                  value={battingStyle}
                  onChange={(e) => setBattingStyle(e.target.value)}
                >
                  <option value="Right-hand">Right-hand</option>
                  <option value="Left-hand">Left-hand</option>
                </select>
              </div>

              <div className="field">
                <label htmlFor="reg-bowl">Bowling Style</label>
                <select
                  id="reg-bowl"
                  className="select"
                  value={bowlingStyle}
                  onChange={(e) => setBowlingStyle(e.target.value)}
                >
                  <option value="Right-arm Fast">Right-arm Fast</option>
                  <option value="Right-arm Medium">Right-arm Medium</option>
                  <option value="Right-arm Off-spin">Right-arm Off-spin</option>
                  <option value="Right-arm Leg-spin">Right-arm Leg-spin</option>
                  <option value="Left-arm Fast">Left-arm Fast</option>
                  <option value="Left-arm Orthodox">Left-arm Orthodox</option>
                  <option value="Left-arm Chinaman">Left-arm Chinaman</option>
                  <option value="None">None</option>
                </select>
              </div>
            </div>

            <div className="field">
              <label htmlFor="reg-photo">Player Photo (Max 2 MB, JPG/PNG/WebP)</label>
              <input
                id="reg-photo"
                type="file"
                accept="image/jpeg,image/png,image/webp"
                className="input"
                onChange={handlePhotoChange}
              />
            </div>

            {photoPreview && (
              <div className="row" style={{ alignItems: 'center' }}>
                <img
                  src={photoPreview}
                  alt="Preview"
                  style={{
                    width: 88,
                    height: 88,
                    objectFit: 'cover',
                    borderRadius: 10,
                    border: '2px solid var(--cpl-gold)',
                  }}
                />
                <span className="muted" style={{ fontSize: '0.85rem' }}>
                  Photo ready for upload ({Math.round((photoFile?.size || 0) / 1024)} KB)
                </span>
              </div>
            )}

            <div className="alert alert-warning" style={{ fontSize: '0.84rem' }}>
              Privacy check: Your phone number and college email are stored in a restricted
              admin-only table and will never appear on the big screen or team pages.
            </div>

            <div>
              <button type="submit" className="btn btn-primary" disabled={busy}>
                {busy ? 'Submitting...' : 'Submit Player Registration'}
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}
