export function LumenMark({ className = "w-14 h-14" }: { className?: string }) {
  return (
    <svg
      viewBox="0 0 112 112"
      className={className}
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      aria-hidden="true"
    >
      <defs>
        <radialGradient id="lumenSoftHalo" cx="50%" cy="42%" r="48%">
          <stop offset="0%" stopColor="#FCE7EE" stopOpacity="0.65" />
          <stop offset="60%" stopColor="#FFF5F8" stopOpacity="0.22" />
          <stop offset="100%" stopColor="#FFFFFF" stopOpacity="0" />
        </radialGradient>
        <linearGradient id="lumenBulbFill" x1="28%" y1="14%" x2="76%" y2="86%">
          <stop offset="0%" stopColor="#FFFFFF" stopOpacity="0.98" />
          <stop offset="72%" stopColor="#FFF8FA" stopOpacity="0.95" />
          <stop offset="100%" stopColor="#FCEEF3" stopOpacity="0.92" />
        </linearGradient>
        <linearGradient id="lumenRoseLine" x1="15%" y1="10%" x2="85%" y2="90%">
          <stop offset="0%" stopColor="#D66D8D" />
          <stop offset="100%" stopColor="#C2436B" />
        </linearGradient>
        <linearGradient id="lumenPetalCore" x1="20%" y1="15%" x2="80%" y2="85%">
          <stop offset="0%" stopColor="#E688A4" />
          <stop offset="100%" stopColor="#C2436B" />
        </linearGradient>
      </defs>

      {/* Whisper-soft radial glow without any box background */}
      <circle cx="56" cy="48" r="44" fill="url(#lumenSoftHalo)" />

      {/* Minimal ambient light ticks */}
      <g stroke="#D97E9A" strokeWidth="1.7" strokeLinecap="round" opacity="0.5">
        <line x1="56" y1="12" x2="56" y2="16.5" />
        <line x1="29.5" y1="22.5" x2="32.8" y2="25.8" />
        <line x1="82.5" y1="22.5" x2="79.2" y2="25.8" />
        <line x1="19" y1="45" x2="23.5" y2="45" />
        <line x1="93" y1="45" x2="88.5" y2="45" />
      </g>

      {/* Crisp Glass Bulb Silhouette */}
      <path
        d="M56 21C42.19 21 31 32.19 31 46C31 54.6 35.3 62.18 41.88 66.7C44.14 68.26 45.65 70.72 46 73.42L46.3 76.5H65.7L66 73.42C66.35 70.72 67.86 68.26 70.12 66.7C76.7 62.18 81 54.6 81 46C81 32.19 69.81 21 56 21Z"
        fill="url(#lumenBulbFill)"
        stroke="url(#lumenRoseLine)"
        strokeWidth="2"
        strokeLinejoin="round"
      />

      {/* Delicate glass arc specular highlight */}
      <path
        d="M38.5 42.5C38.5 34.8 44.6 28.6 52.2 27.6"
        stroke="#FFFFFF"
        strokeWidth="2.5"
        strokeLinecap="round"
        opacity="0.96"
      />

      {/* Central 4-point Petal Spark & Fine Stem */}
      <path
        d="M56 35.5C56.95 41.4 59.6 44.05 65.5 45C59.6 45.95 56.95 48.6 56 54.5C55.05 48.6 52.4 45.95 46.5 45C52.4 44.05 55.05 41.4 56 35.5Z"
        fill="url(#lumenPetalCore)"
      />
      <path
        d="M50.5 72.5V62.5C50.5 60.8 51.85 59.5 53.55 59.5H58.45C60.15 59.5 61.5 60.8 61.5 62.5V72.5"
        stroke="#D47492"
        strokeWidth="1.5"
        strokeLinecap="round"
        opacity="0.58"
      />

      {/* Minimalist Two-Bar Base */}
      <rect x="45.5" y="79.5" width="21" height="4.2" rx="2.1" fill="#D56C8C" />
      <rect x="47.5" y="85.8" width="17" height="3.8" rx="1.9" fill="#DE839F" />
      <path
        d="M50.8 92C51.5 94.7 53.55 96.4 56 96.4C58.45 96.4 60.5 94.7 61.2 92H50.8Z"
        fill="#C2436B"
      />
    </svg>
  );
}
