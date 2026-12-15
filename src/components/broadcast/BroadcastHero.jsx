import './broadcast.css';

export default function BroadcastHero({
  eyebrow = 'College Premier League • T20 Auction',
  title = 'Player Auction',
  subtitle,
  rightContent,
}) {
  return (
    <section className="cpl-hero">
      <svg
        className="cpl-hero-streaks"
        viewBox="0 0 1200 220"
        preserveAspectRatio="none"
        aria-hidden="true"
      >
        <defs>
          <linearGradient id="cplStreakVolt" x1="0" y1="0" x2="1" y2="1">
            <stop offset="0%" stopColor="#B4F000" stopOpacity="0.34" />
            <stop offset="100%" stopColor="#B4F000" stopOpacity="0" />
          </linearGradient>
          <linearGradient id="cplStreakMagenta" x1="1" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor="#FF2E7E" stopOpacity="0.32" />
            <stop offset="100%" stopColor="#FF2E7E" stopOpacity="0" />
          </linearGradient>
        </defs>
        <polygon points="0,0 240,0 440,220 260,220" fill="url(#cplStreakVolt)" />
        <polygon points="110,0 185,0 350,220 290,220" fill="url(#cplStreakVolt)" />
        <polygon points="1200,0 950,0 740,220 940,220" fill="url(#cplStreakMagenta)" />
      </svg>

      <div className="cpl-hero-content">
        <div style={{ minWidth: 0 }}>
          <span className="cpl-hero-eyebrow">{eyebrow}</span>
          <h1 className="cpl-hero-title">{title}</h1>
          {subtitle && <p className="cpl-hero-subtitle">{subtitle}</p>}
        </div>
        {rightContent && <div>{rightContent}</div>}
      </div>
    </section>
  );
}
