import { useMemo } from 'react';
import './broadcast.css';

const CONFETTI_COLORS = ['#F5C400', '#FFE066', '#B4F000', '#FF2E7E', '#FFFFFF'];

export default function GoldConfetti({ active }) {
  const pieces = useMemo(() => {
    if (!active) return [];
    return Array.from({ length: 42 }, (_, idx) => {
      const left = ((idx * 23) % 98) + 1;
      const delay = ((idx * 7) % 10) * 0.07;
      const dur = 1.9 + ((idx * 11) % 12) * 0.12;
      const size = 7 + (idx % 6);
      const drift = (idx % 2 === 0 ? 1 : -1) * (20 + (idx % 5) * 18);
      const spin = (idx % 2 === 0 ? 1 : -1) * (320 + (idx % 4) * 140);
      const color = CONFETTI_COLORS[idx % CONFETTI_COLORS.length];
      return { id: idx, left, delay, dur, size, drift, spin, color };
    });
  }, [active]);

  if (!active) return null;

  return (
    <div className="cpl-confetti-layer" aria-hidden="true">
      {pieces.map((p) => (
        <span
          key={p.id}
          className="cpl-confetti-piece"
          style={{
            left: `${p.left}%`,
            width: `${p.size}px`,
            height: `${Math.round(p.size * 1.6)}px`,
            backgroundColor: p.color,
            '--delay': `${p.delay}s`,
            '--dur': `${p.dur}s`,
            '--drift': `${p.drift}px`,
            '--spin': `${p.spin}deg`,
          }}
        />
      ))}
    </div>
  );
}
