interface ScoreRingProps {
  score: number;
  label: string;
  size?: 'sm' | 'md' | 'lg';
  delta?: number | null;
}

export function ScoreRing({ score, label, size = 'md', delta }: ScoreRingProps) {
  const dims = size === 'lg' ? 104 : size === 'sm' ? 62 : 82;
  const stroke = size === 'lg' ? 8 : size === 'sm' ? 6 : 7;
  const radius = (dims - stroke) / 2;
  const circumference = 2 * Math.PI * radius;
  const clamped = Math.max(0, Math.min(100, Math.round(score)));
  const offset = circumference - (clamped / 100) * circumference;

  const color =
    clamped >= 80 ? '#047857' : clamped >= 55 ? '#b45309' : '#be123c';

  return (
    <div className="flex flex-col items-center gap-1.5">
      <div className="relative flex items-center justify-center" style={{ width: dims, height: dims }}>
        <svg width={dims} height={dims} className="-rotate-90">
          <circle
            cx={dims / 2}
            cy={dims / 2}
            r={radius}
            fill="none"
            stroke="#e7e2da"
            strokeWidth={stroke}
          />
          <circle
            cx={dims / 2}
            cy={dims / 2}
            r={radius}
            fill="none"
            stroke={color}
            strokeWidth={stroke}
            strokeDasharray={circumference}
            strokeDashoffset={offset}
            strokeLinecap="round"
            className="transition-all duration-500"
          />
        </svg>
        <div className="absolute inset-0 flex flex-col items-center justify-center">
          <span
            className={`font-display font-semibold text-stone-900 ${
              size === 'lg' ? 'text-2xl' : size === 'sm' ? 'text-sm' : 'text-lg'
            }`}
          >
            {clamped}
          </span>
        </div>
      </div>
      <div className="flex items-center gap-1.5">
        <span className="text-xs font-semibold text-stone-700">{label}</span>
        {typeof delta === 'number' && delta !== 0 && (
          <span
            className={`rounded-full px-1.5 py-0.5 text-[10px] font-bold ${
              delta > 0
                ? 'bg-emerald-100 text-emerald-800'
                : 'bg-rose-100 text-rose-800'
            }`}
          >
            {delta > 0 ? `+${delta}` : delta}
          </span>
        )}
      </div>
    </div>
  );
}
