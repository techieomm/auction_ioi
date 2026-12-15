import './broadcast.css';

export default function CircularTimer({
  remainingMs = 0,
  totalSeconds = 30,
  status = 'idle',
  size = 210,
}) {
  const secondsFloat = Math.max(0, remainingMs / 1000);
  const displaySeconds = Math.ceil(secondsFloat);
  const denom = Math.max(1, totalSeconds);
  const ratio = Math.min(1, Math.max(0, secondsFloat / denom));

  const strokeWidth = Math.round(size * 0.068);
  const radius = (size - strokeWidth * 2) / 2;
  const circumference = 2 * Math.PI * radius;
  const dashOffset = circumference * (1 - ratio);

  const isUrgent = status === 'live' && displaySeconds <= 5 && displaySeconds > 0;
  const isTimeUp = status === 'live' && remainingMs <= 0;

  let strokeColor = '#B4F000'; // BBL Volt Lime
  if (status === 'paused') strokeColor = '#F5C400';
  if (isUrgent || isTimeUp) strokeColor = '#FF3B5C';

  let caption = 'READY';
  if (status === 'live') caption = isTimeUp ? 'TIME UP' : 'SECONDS';
  if (status === 'paused') caption = 'PAUSED';

  return (
    <div
      className={`cpl-timer-wrap ${isUrgent ? 'cpl-timer-wrap--urgent' : ''}`}
      style={{ width: size, height: size }}
      aria-label={`Auction timer ${displaySeconds} seconds`}
    >
      <svg className="cpl-timer-svg" width={size} height={size}>
        <circle
          className="cpl-timer-track"
          cx={size / 2}
          cy={size / 2}
          r={radius}
          strokeWidth={strokeWidth}
        />
        <circle
          className="cpl-timer-progress"
          cx={size / 2}
          cy={size / 2}
          r={radius}
          strokeWidth={strokeWidth}
          stroke={strokeColor}
          strokeDasharray={circumference}
          strokeDashoffset={status === 'idle' ? 0 : dashOffset}
        />
      </svg>

      <div className="cpl-timer-center">
        <span
          className={`cpl-timer-digits ${isUrgent || isTimeUp ? 'cpl-timer-digits--urgent' : ''}`}
          style={{ fontSize: Math.round(size * 0.42) }}
        >
          {status === 'idle' ? '--' : String(displaySeconds).padStart(2, '0')}
        </span>
        <span className="cpl-timer-caption">{caption}</span>
      </div>
    </div>
  );
}
