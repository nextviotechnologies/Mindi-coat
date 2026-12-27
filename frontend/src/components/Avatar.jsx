const BG_COLORS = [
  ["#1e3a5f", "#0d2238"],
  ["#3b235a", "#1e1033"],
  ["#14483a", "#08241d"],
  ["#5a2a1e", "#2d130d"],
  ["#1c4157", "#0b202e"],
  ["#4a3719", "#24190a"],
];

const SKIN_TONES = ["#f5cfa0", "#e5b587", "#d19a6c", "#b77b4f", "#f9dcc4"];
const HAIR_COLORS = ["#1e1b18", "#3b2314", "#5a3216", "#1f2937", "#6b21a8", "#9a3412"];
const SHIRT_COLORS = ["#2563eb", "#059669", "#d97706", "#dc2626", "#7c3aed", "#0891b2"];

function hashStr(str) {
  let h = 2166136261;
  const s = String(str || "Player");
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return Math.abs(h);
}

export default function Avatar({ name }) {
  const h = hashStr(name);
  const bg = BG_COLORS[h % BG_COLORS.length];
  const skin = SKIN_TONES[(h >> 3) % SKIN_TONES.length];
  const hair = HAIR_COLORS[(h >> 6) % HAIR_COLORS.length];
  const shirt = SHIRT_COLORS[(h >> 9) % SHIRT_COLORS.length];
  const hasGlasses = ((h >> 12) % 4) === 0;
  const hairStyle = (h >> 14) % 3;

  return (
    <svg viewBox="0 0 64 64" width="100%" height="100%" style={{ borderRadius: "50%", display: "block" }}>
      <defs>
        <linearGradient id={`bg-${h}`} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stopColor={bg[0]} />
          <stop offset="100%" stopColor={bg[1]} />
        </linearGradient>
      </defs>
      <circle cx="32" cy="32" r="32" fill={`url(#bg-${h})`} />
      {/* Shoulders / Shirt */}
      <path d="M12 62 C12 47, 52 47, 52 62 Z" fill={shirt} />
      {/* Neck */}
      <rect x="27" y="39" width="10" height="10" rx="4" fill={skin} />
      {/* Hair back for long style */}
      {hairStyle === 2 && (
        <ellipse cx="32" cy="29" rx="17" ry="18" fill={hair} />
      )}
      {/* Head */}
      <circle cx="32" cy="28" r="13.5" fill={skin} />
      {/* Hair top */}
      {hairStyle === 0 && (
        <path d="M18.5 27 C19 14, 45 14, 45.5 27 C42 20, 22 20, 18.5 27 Z" fill={hair} />
      )}
      {hairStyle === 1 && (
        <path d="M18 26 C18 13, 46 11, 46 25 C43 18, 30 16, 18 26 Z" fill={hair} />
      )}
      {hairStyle === 2 && (
        <path d="M18 27 C19 13, 45 13, 46 27 C41 21, 23 21, 18 27 Z" fill={hair} />
      )}
      {/* Eyes */}
      <circle cx="27" cy="28" r="1.7" fill="#1f2937" />
      <circle cx="37" cy="28" r="1.7" fill="#1f2937" />
      {hasGlasses && (
        <g stroke="#f0c96b" strokeWidth="1.4" fill="none">
          <circle cx="27" cy="28" r="4" />
          <circle cx="37" cy="28" r="4" />
          <line x1="31" y1="28" x2="33" y2="28" />
        </g>
      )}
      {/* Smile */}
      <path d="M27.5 34 Q32 37.5 36.5 34" stroke="#7c2d12" strokeWidth="1.8" strokeLinecap="round" fill="none" />
    </svg>
  );
}

