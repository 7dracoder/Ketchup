// Ketchup, Game Studio's mascot: a ketchup drop with a curled tip. Colours come from theme.css tokens.
export type Mood = 'idle' | 'greet' | 'thinking' | 'happy';

const labels: Record<Mood, string> = {
  idle: 'Ketchup', greet: 'Ketchup waves hello', thinking: 'Ketchup is thinking', happy: 'Ketchup is happy',
};

export function Mascot({ mood = 'idle', size = 32, still = false }: { mood?: Mood; size?: number; still?: boolean }) {
  return (
    <span className={`mascot mascot-${mood}${still ? ' mascot-still' : ''}`} style={{ width: size, height: size }}
      role="img" aria-label={labels[mood]}>
      <svg viewBox="0 0 64 64" width={size} height={size} aria-hidden="true">
        <ellipse className="mascot-shadow" cx="32" cy="61" rx="13" ry="2.4" />
        <g className="mascot-bob">
          <path className="mascot-arm mascot-arm-left" d="M14 38c-4 0-7 2-7.5 5" />
          <path className="mascot-arm mascot-arm-right" d="M50 38c4 0 7 2 7.5 5" />
          <path className="mascot-body" d="M32 7c4 9 20 18 20 33 0 11-9 17-20 17s-20-6-20-17C12 25 28 16 32 7Z" />
          <path className="mascot-tip" d="M32 7c1-3 5-4 7-2" />
          <path className="mascot-shine" d="M20 33c0-6 4-11 8-14" />
          <path className="mascot-drip" d="M44 52c0 3-1 6-3 6s-2-3-1-5" />
          <g className="mascot-face">
            <g className="mascot-eyes">
              <ellipse cx="25" cy="38" rx="3" ry="4" />
              <ellipse cx="39" cy="38" rx="3" ry="4" />
              <circle className="mascot-glint" cx="26" cy="36.6" r="1.1" />
              <circle className="mascot-glint" cx="40" cy="36.6" r="1.1" />
            </g>
            <path className="mascot-happy-eyes" d="M22 39c1.5-3 4.5-3 6 0M36 39c1.5-3 4.5-3 6 0" />
            <ellipse className="mascot-cheek" cx="19.5" cy="44" rx="2.6" ry="1.6" />
            <ellipse className="mascot-cheek" cx="44.5" cy="44" rx="2.6" ry="1.6" />
            <path className="mascot-mouth" d="M29 45c1.6 2 4.4 2 6 0" />
          </g>
        </g>
        <g className="mascot-dots">
          <circle cx="50" cy="10" r="2" /><circle cx="56" cy="10" r="2" /><circle cx="62" cy="10" r="2" />
        </g>
      </svg>
    </span>
  );
}
