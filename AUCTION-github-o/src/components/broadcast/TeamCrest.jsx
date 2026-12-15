import './broadcast.css';

export default function TeamCrest({ shortCode = 'TM', colorHex = '#F5C04A', size = 'md', title }) {
  return (
    <span
      className={`cpl-crest cpl-crest--${size}`}
      style={{ '--team-color': colorHex }}
      title={title || shortCode}
      aria-label={title || shortCode}
    >
      {shortCode.slice(0, 3).toUpperCase()}
    </span>
  );
}
