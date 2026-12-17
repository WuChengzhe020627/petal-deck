export function LumenMark({ className = "w-14 h-14" }: { className?: string }) {
  return (
    <svg
      viewBox="0 0 128 128"
      className={className}
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      aria-hidden="true"
    >
      <defs>
        <linearGradient id="lumenTileBg" x1="12%" y1="8%" x2="88%" y2="92%">
          <stop offset="0%" stopColor="#FFF7F9" />
          <stop offset="55%" stopColor="#FCE7EE" />
          <stop offset="100%" stopColor="#F7D2DE" />
        </linearGradient>
        <linearGradient id="lumenTileRim" x1="0%" y1="0%" x2="100%" y2="100%">
          <stop offset="0%" stopColor="#FFFFFF" stopOpacity="0.95" />
          <stop offset="100%" stopColor="#E695AD" stopOpacity="0.35" />
        </linearGradient>
        <radialGradient id="lumenAura" cx="50%" cy="44%" r="44%">
          <stop offset="0%" stopColor="#F5A8BF" stopOpacity="0.48" />
          <stop offset="62%" stopColor="#FCE4EB" stopOpacity="0.18" />
          <stop offset="100%" stopColor="#FFFFFF" stopOpacity="0" />
        </radialGradient>
        <linearGradient id="lumenBulbGlass" x1="25%" y1="12%" x2="78%" y2="88%">
          <stop offset="0%" stopColor="#FFFFFF" stopOpacity="0.98" />
          <stop offset="65%" stopColor="#FFF7F9" stopOpacity="0.94" />
          <stop offset="100%" stopColor="#FCE9EF" stopOpacity="0.92" />
        </linearGradient>
        <linearGradient id="lumenBulbStroke" x1="0%" y1="0%" x2="100%" y2="100%">
          <stop offset="0%" stopColor="#E89CB2" />
          <stop offset="100%" stopColor="#D96B88" />
        </linearGradient>
        <linearGradient id="lumenSpark" x1="20%" y1="10%" x2="80%" y2="90%">
          <stop offset="0%" stopColor="#F2A4BA" />
          <stop offset="100%" stopColor="#D96B88" />
        </linearGradient>
        <linearGradient id="lumenBase" x1="0%" y1="0%" x2="100%" y2="100%">
          <stop offset="0%" stopColor="#EBA3B7" />
          <stop offset="100%" stopColor="#CE6584" />
        </linearGradient>
      </defs>

      {/* Concentric Sakura Squircle Tile */}
      <rect x="8" y="8" width="112" height="112" rx="28" fill="url(#lumenTileBg)" />
      <rect
        x="9"
        y="9"
        width="110"
        height="110"
        rx="27"
        stroke="url(#lumenTileRim)"
        strokeWidth="1.5"
      />

      {/* Soft Luminous Aura */}
      <circle cx="64" cy="54" r="38" fill="url(#lumenAura)" />

      {/* Delicate Radial Light Rays */}
      <g stroke="#DF7B97" strokeWidth="1.8" strokeLinecap="round" opacity="0.55">
        <line x1="64" y1="19" x2="64" y2="24" />
        <line x1="36" y1="30" x2="40" y2="34" />
        <line x1="92" y1="30" x2="88" y2="34" />
        <line x1="26" y1="53" x2="31" y2="53" />
        <line x1="102" y1="53" x2="97" y2="53" />
      </g>

      {/* Translucent Glass Bulb Silhouette */}
      <path
        d="M64 27C49.64 27 38 38.64 38 53C38 61.9 42.45 69.75 49.25 74.45C51.6 76.08 53.2 78.65 53.55 81.48L53.85 84H74.15L74.45 81.48C74.8 78.65 76.4 76.08 78.75 74.45C85.55 69.75 90 61.9 90 53C90 38.64 78.36 27 64 27Z"
        fill="url(#lumenBulbGlass)"
        stroke="url(#lumenBulbStroke)"
        strokeWidth="2"
        strokeLinejoin="round"
      />

      {/* Crisp Specular Glass Highlight */}
      <path
        d="M46 49C46 40.8 52.3 34.3 60.2 33.4"
        stroke="#FFFFFF"
        strokeWidth="2.8"
        strokeLinecap="round"
        opacity="0.95"
      />

      {/* Glowing 4-Point Petal Spark Filament */}
      <path
        d="M64 40.5C65.1 47.4 68.1 50.4 75 51.5C68.1 52.6 65.1 55.6 64 62.5C62.9 55.6 59.9 52.6 53 51.5C59.9 50.4 62.9 47.4 64 40.5Z"
        fill="url(#lumenSpark)"
      />
      <path
        d="M58 79.5V69.5C58 67.6 59.5 66 61.4 66H66.6C68.5 66 70 67.6 70 69.5V79.5"
        stroke="#DF7B97"
        strokeWidth="1.6"
        strokeLinecap="round"
        opacity="0.65"
      />

      {/* Sleek Dual-Ring Screw Base */}
      <rect x="52.5" y="85.5" width="23" height="5" rx="2.5" fill="url(#lumenBase)" />
      <rect x="54.5" y="92" width="19" height="4.5" rx="2.25" fill="url(#lumenBase)" opacity="0.9" />
      <path
        d="M58 98.5C58.8 101.6 61.2 103.5 64 103.5C66.8 103.5 69.2 101.6 70 98.5H58Z"
        fill="#C95F7D"
      />
      <line
        x1="55.5"
        y1="87.2"
        x2="65"
        y2="87.2"
        stroke="#FFFFFF"
        strokeOpacity="0.45"
        strokeWidth="1"
        strokeLinecap="round"
      />
    </svg>
  );
}
