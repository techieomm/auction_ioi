import { formatPoints } from '../../lib/auctionHelpers';
import './broadcast.css';

function getInitials(name = '') {
  return name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((part) => part[0].toUpperCase())
    .join('');
}

function getRoleClass(role) {
  if (role === 'All-rounder') return 'cpl-role-pill cpl-role-pill--allrounder';
  if (role === 'Wicketkeeper') return 'cpl-role-pill cpl-role-pill--wk';
  return 'cpl-role-pill';
}

export default function PlayerCoverCard({ player, currencyLabel = 'Pts', compact = false }) {
  if (!player) {
    return (
      <div className="cpl-panel cpl-player-card">
        <div className="cpl-player-photo-frame">
          <div className="cpl-player-avatar-fallback">
            <span style={{ color: 'var(--cpl-text-muted)', fontWeight: 600 }}>
              Waiting for next player...
            </span>
          </div>
        </div>
      </div>
    );
  }

  const isMarquee = Boolean(player.is_marquee);
  const hasRating = player.skill_rating !== null && player.skill_rating !== undefined && player.skill_rating !== '';
  const actionVal = player.legal_bowling_action || 'N/A';

  return (
    <article
      key={player.id}
      className={`cpl-panel cpl-player-card ${isMarquee ? 'cpl-player-card--marquee' : ''}`}
    >
      {isMarquee && <span className="cpl-marquee-ribbon">★ Marquee</span>}

      <div className="cpl-player-photo-frame" style={compact ? { maxHeight: 210 } : undefined}>
        {player.photo_url ? (
          <img
            src={player.photo_url}
            alt={player.full_name}
            className="cpl-player-photo"
          />
        ) : (
          <div className="cpl-player-avatar-fallback">
            <svg viewBox="0 0 180 180" width="145" height="145" aria-hidden="true">
              <defs>
                <linearGradient id="cplJerseyGrad" x1="0" y1="0" x2="1" y2="1">
                  <stop offset="0%" stopColor="#B4F000" stopOpacity="0.88" />
                  <stop offset="100%" stopColor="#262936" stopOpacity="0.95" />
                </linearGradient>
              </defs>
              <circle cx="90" cy="58" r="28" fill="rgba(255,255,255,0.9)" />
              <path
                d="M36 164 C38 118, 60 98, 90 98 C120 98, 142 118, 144 164 Z"
                fill="url(#cplJerseyGrad)"
                stroke="#F5C400"
                strokeWidth="2.5"
              />
              <path
                d="M72 98 L90 122 L108 98"
                fill="none"
                stroke="#08090C"
                strokeWidth="3"
                strokeLinecap="round"
              />
            </svg>
            <span className="cpl-player-avatar-initials">{getInitials(player.full_name)}</span>
          </div>
        )}
      </div>

      <div className="cpl-player-meta-scrim">
        <span className={getRoleClass(player.role)}>{player.role}</span>
        <h2 className="cpl-player-name">{player.full_name}</h2>
        <div className="cpl-player-sub">
          {[player.department, player.year_of_study].filter(Boolean).join(' • ') || 'College Draft Pool'}
        </div>

        <div className="cpl-player-styles">
          <div className="cpl-style-box">
            <div className="cpl-style-label">Skill Rating</div>
            <div className="cpl-style-val" style={{ color: 'var(--cpl-gold)' }}>
              {hasRating ? `${player.skill_rating} / 10` : 'Unrated'}
            </div>
          </div>
          <div className="cpl-style-box">
            <div className="cpl-style-label">No-Jerk Bowling (&le;15&deg;)</div>
            <div
              className="cpl-style-val"
              style={{
                color:
                  actionVal === 'Yes'
                    ? 'var(--cpl-volt)'
                    : actionVal === 'No'
                      ? '#FF87B7'
                      : 'var(--cpl-text-muted)',
              }}
            >
              {actionVal === 'Yes' ? 'Yes (Legal)' : actionVal === 'No' ? 'No (Check)' : 'N/A'}
            </div>
          </div>
          <div className="cpl-style-box">
            <div className="cpl-style-label">Batting</div>
            <div className="cpl-style-val">{player.batting_style || '—'}</div>
          </div>
          <div className="cpl-style-box">
            <div className="cpl-style-label">Bowling</div>
            <div className="cpl-style-val">{player.bowling_style || '—'}</div>
          </div>
        </div>

        <div className="cpl-base-bar">
          <span className="cpl-base-label">Base Price</span>
          <span className="cpl-base-amount">{formatPoints(player.base_price, currencyLabel)}</span>
        </div>
      </div>
    </article>
  );
}
