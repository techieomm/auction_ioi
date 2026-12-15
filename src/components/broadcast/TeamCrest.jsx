import { useState } from 'react';
import './broadcast.css';

export default function TeamCrest({
  shortCode = 'TM',
  colorHex = '#F5C04A',
  logoUrl = '',
  size = 'md',
  title,
}) {
  const [brokenSrc, setBrokenSrc] = useState('');
  const showLogo = Boolean(logoUrl && brokenSrc !== logoUrl);

  return (
    <span
      className={`cpl-crest cpl-crest--${size} ${showLogo ? 'cpl-crest--has-logo' : ''}`}
      style={{ '--team-color': colorHex }}
      title={title || shortCode}
      aria-label={title || shortCode}
    >
      {showLogo ? (
        <img
          src={logoUrl}
          alt={title || shortCode}
          className="cpl-crest-img"
          onError={() => setBrokenSrc(logoUrl)}
        />
      ) : (
        shortCode.slice(0, 3).toUpperCase()
      )}
    </span>
  );
}
