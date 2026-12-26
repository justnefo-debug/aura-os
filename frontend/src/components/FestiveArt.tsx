import type { CSSProperties } from 'react';

interface IconProps {
  className?: string;
}

/** Golden/cream AURA phoenix emblem wearing a small tilted Santa hat. */
export function PhoenixLogo({ className = 'h-12 w-12' }: IconProps) {
  return (
    <svg
      viewBox="0 0 72 72"
      fill="none"
      className={className}
      aria-hidden="true"
    >
      <defs>
        <radialGradient id="aura-phoenix-glow" cx="50%" cy="50%" r="50%">
          <stop offset="0%" stopColor="#FFE0A3" stopOpacity="0.45" />
          <stop offset="100%" stopColor="#FFE0A3" stopOpacity="0" />
        </radialGradient>
        <linearGradient id="aura-phoenix-body" x1="12" y1="60" x2="58" y2="14" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#C98A4B" />
          <stop offset="45%" stopColor="#F4C983" />
          <stop offset="100%" stopColor="#FFF5DF" />
        </linearGradient>
        <linearGradient id="aura-phoenix-wing" x1="10" y1="20" x2="52" y2="48" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#FFF7E6" />
          <stop offset="55%" stopColor="#F2C887" />
          <stop offset="100%" stopColor="#C47D44" />
        </linearGradient>
        <linearGradient id="aura-logo-hat" x1="34" y1="10" x2="56" y2="26" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#EC3646" />
          <stop offset="100%" stopColor="#B01524" />
        </linearGradient>
      </defs>

      <circle cx="36" cy="39" r="30" fill="url(#aura-phoenix-glow)" />

      {/* Left wing sweep */}
      <path
        d="M33 43C21 41 12 31 8 18C14 21 20 25 26 30C22 25 18 20 15 14C22 18 28 24 34 32C33 27 32 23 32 19C36 24 38 31 39 38L33 43Z"
        fill="url(#aura-phoenix-wing)"
      />
      {/* Left lower wing feather notches */}
      <path
        d="M30 46C22 46 15 41 11 33C17 35 23 38 29 41C25 38 20 33 17 27C23 30 28 34 33 40L30 46Z"
        fill="#E5B06B"
        opacity="0.92"
      />
      {/* Right wing sweep */}
      <path
        d="M41 43C50 40 58 34 62 24C56 26 51 29 46 33C51 28 55 24 58 19C52 22 46 27 41 34L41 43Z"
        fill="url(#aura-phoenix-wing)"
      />
      {/* Tail plume */}
      <path
        d="M36 41C32 49 27 57 19 62C26 60 32 56 36 50C38 56 41 61 46 64C43 57 42 50 41 42L36 41Z"
        fill="url(#aura-phoenix-body)"
      />
      {/* Body & neck */}
      <path
        d="M35 45C33 39 35 30 40 24C42 21 46 20 49 22C51 23 52 25 53 26L48 27C47 29 46 31 45 35C44 40 41 44 36 47L35 45Z"
        fill="url(#aura-phoenix-body)"
      />
      {/* Tiny eye */}
      <circle cx="46" cy="24.2" r="1.2" fill="#17213A" />

      {/* Tilted Santa hat perched on head */}
      <g transform="rotate(14 45 19)">
        <path
          d="M38 22C39 14 45 10 53 12C57 13 59 16 61 19C56 17 53 17 50 22H38Z"
          fill="url(#aura-logo-hat)"
        />
        <rect x="36" y="20" width="16" height="4.2" rx="2.1" fill="#FFF8EE" stroke="#DCE5F2" strokeWidth="0.6" />
        <circle cx="61.5" cy="19.5" r="2.7" fill="#FFF8EE" stroke="#DCE5F2" strokeWidth="0.5" />
      </g>
    </svg>
  );
}

/** Crisp delicate snowflake particles for the sky and panel atmosphere. */
export function SnowOverlay({ density = 'sky' }: { density?: 'sky' | 'panel' }) {
  const skyFlakes = [
    { cx: 52, cy: 64, r: 2.2, o: 0.7 },
    { cx: 148, cy: 112, r: 1.8, o: 0.65 },
    { cx: 280, cy: 48, r: 2.4, o: 0.6 },
    { cx: 410, cy: 96, r: 1.6, o: 0.5 },
    { cx: 540, cy: 36, r: 2.0, o: 0.7 },
    { cx: 690, cy: 76, r: 1.5, o: 0.45 },
    { cx: 920, cy: 42, r: 1.8, o: 0.55 },
    { cx: 1090, cy: 108, r: 2.3, o: 0.65 },
    { cx: 1210, cy: 52, r: 1.6, o: 0.5 },
    { cx: 1360, cy: 94, r: 2.0, o: 0.7 },
    { cx: 1490, cy: 38, r: 2.5, o: 0.6 },
    { cx: 1580, cy: 124, r: 1.7, o: 0.55 },
    { cx: 34, cy: 320, r: 1.8, o: 0.45 },
    { cx: 1612, cy: 420, r: 2.1, o: 0.5 },
    { cx: 26, cy: 640, r: 2.2, o: 0.55 },
    { cx: 1620, cy: 680, r: 1.9, o: 0.55 },
  ];

  const detailedStars =
    density === 'sky'
      ? [
          { x: 185, y: 170, s: 0.65, o: 0.45 },
          { x: 1470, y: 158, s: 0.7, o: 0.5 },
          { x: 315, y: 74, s: 0.55, o: 0.42 },
          { x: 1295, y: 140, s: 0.5, o: 0.4 },
        ]
      : [
          { x: 640, y: 80, s: 0.75, o: 0.24 },
          { x: 760, y: 190, s: 0.55, o: 0.2 },
          { x: 930, y: 110, s: 0.9, o: 0.22 },
          { x: 1080, y: 230, s: 0.6, o: 0.22 },
          { x: 1190, y: 60, s: 0.7, o: 0.28 },
          { x: 1320, y: 150, s: 0.5, o: 0.24 },
          { x: 1480, y: 78, s: 0.58, o: 0.26 },
        ];

  const panelDots = [
    { cx: 120, cy: 50, r: 1.6, o: 0.22 },
    { cx: 340, cy: 115, r: 1.4, o: 0.18 },
    { cx: 520, cy: 240, r: 1.8, o: 0.2 },
    { cx: 710, cy: 48, r: 1.5, o: 0.25 },
    { cx: 880, cy: 185, r: 2.0, o: 0.26 },
    { cx: 1015, cy: 96, r: 1.5, o: 0.24 },
    { cx: 1150, cy: 215, r: 1.8, o: 0.22 },
    { cx: 1265, cy: 54, r: 2.1, o: 0.28 },
    { cx: 1410, cy: 138, r: 1.4, o: 0.24 },
    { cx: 1515, cy: 210, r: 1.9, o: 0.25 },
  ];

  const flakes = density === 'sky' ? skyFlakes : panelDots;
  const viewH = density === 'sky' ? 928 : 380;

  return (
    <svg
      viewBox={`0 0 1648 ${viewH}`}
      preserveAspectRatio="xMidYMid slice"
      className="pointer-events-none absolute inset-0 h-full w-full"
      aria-hidden="true"
    >
      <g className="aura-snow-layer-a">
        {flakes.slice(0, Math.ceil(flakes.length / 2)).map((f, i) => (
          <circle key={`a-${i}`} cx={f.cx} cy={f.cy} r={f.r} fill="#F4F8FF" opacity={f.o} />
        ))}
      </g>
      <g className="aura-snow-layer-b">
        {flakes.slice(Math.ceil(flakes.length / 2)).map((f, i) => (
          <circle key={`b-${i}`} cx={f.cx} cy={f.cy} r={f.r} fill="#E6F0FF" opacity={f.o} />
        ))}
      </g>
      <g className="aura-snow-layer-a">
        {detailedStars.map((st, i) => (
          <g
            key={`star-${i}`}
            transform={`translate(${st.x} ${st.y}) scale(${st.s})`}
            stroke="#EEF4FF"
            strokeWidth="1.6"
            strokeLinecap="round"
            opacity={st.o}
          >
            <line x1="0" y1="-11" x2="0" y2="11" />
            <line x1="-11" y1="0" x2="11" y2="0" />
            <line x1="-8" y1="-8" x2="8" y2="8" />
            <line x1="-8" y1="8" x2="8" y2="-8" />
            <circle cx="0" cy="0" r="2.2" fill="#EEF4FF" stroke="none" />
          </g>
        ))}
      </g>
    </svg>
  );
}

/** Layered snowy foreground drift along the bottom edge of the HUD. */
export function SnowDriftBottom() {
  return (
    <svg
      viewBox="0 0 1648 92"
      preserveAspectRatio="none"
      className="pointer-events-none absolute inset-x-0 bottom-0 h-14 w-full opacity-95"
      aria-hidden="true"
    >
      <defs>
        <linearGradient id="aura-drift-back" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stopColor="#D7E6FA" stopOpacity="0.45" />
          <stop offset="100%" stopColor="#8AA7D1" stopOpacity="0.25" />
        </linearGradient>
        <linearGradient id="aura-drift-front" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stopColor="#F5F9FF" stopOpacity="0.92" />
          <stop offset="100%" stopColor="#BBD1EE" stopOpacity="0.88" />
        </linearGradient>
      </defs>
      <path
        d="M0 54 C140 24 270 68 470 58 C690 48 870 76 1120 60 C1340 46 1490 22 1648 48 L1648 92 L0 92 Z"
        fill="url(#aura-drift-back)"
      />
      <path
        d="M0 68 C110 46 210 82 390 76 C600 70 780 86 1050 78 C1260 72 1460 56 1648 64 L1648 92 L0 92 Z"
        fill="url(#aura-drift-front)"
      />
    </svg>
  );
}

/** Overhanging fluffy scalloped snow cap for card and panel corners. */
export function SnowCapTrim({
  side,
  size = 'card',
}: {
  side: 'left' | 'right';
  size?: 'card' | 'panel' | 'modal';
}) {
  const isRight = side === 'right';
  const widthClass =
    size === 'panel'
      ? 'w-28 h-6 -top-2.5'
      : size === 'modal'
        ? 'w-24 h-5 -top-2'
        : 'w-28 h-5 -top-2';
  const posClass = isRight ? '-right-1' : '-left-1';

  return (
    <svg
      viewBox="0 0 120 28"
      fill="none"
      className={`aura-snow-shadow pointer-events-none absolute z-20 ${posClass} ${widthClass}`}
      style={isRight ? { transform: 'scaleX(-1)' } : undefined}
      aria-hidden="true"
    >
      <defs>
        <linearGradient id={`aura-snowcap-${side}-${size}`} x1="0" y1="0" x2="0" y2="26" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#FFFFFF" />
          <stop offset="68%" stopColor="#F0F6FF" />
          <stop offset="100%" stopColor="#BFD0EA" />
        </linearGradient>
      </defs>
      <path
        d="M4 16 C4 8 11 3 22 4 C29 1 40 2 47 7 C55 4 65 5 73 9 C83 7 95 9 102 14 C109 13 116 15 117 18 C117 20 112 20 106 19 C100 18 93 22 86 19 C78 16 70 21 62 18 C52 15 44 22 33 19 C23 16 15 24 8 23 C4 22 3 19 4 16 Z"
        fill={`url(#aura-snowcap-${side}-${size})`}
      />
      <path
        d="M12 10 C18 7 25 7 32 9 M50 10 C57 8 64 8 70 11"
        stroke="#FFFFFF"
        strokeWidth="1.5"
        strokeLinecap="round"
        opacity="0.85"
      />
    </svg>
  );
}

/** Light tan snowflake watermark for warm parchment cards. */
export function SnowflakeWatermark({ className = '', style }: { className?: string; style?: CSSProperties }) {
  return (
    <svg
      viewBox="0 0 48 48"
      fill="none"
      className={`pointer-events-none select-none ${className}`}
      style={style}
      aria-hidden="true"
    >
      <g stroke="#B89B74" strokeWidth="2.1" strokeLinecap="round" strokeLinejoin="round">
        <line x1="24" y1="4" x2="24" y2="44" />
        <line x1="6.7" y1="14" x2="41.3" y2="34" />
        <line x1="6.7" y1="34" x2="41.3" y2="14" />
        <path d="M19 9 L24 14 L29 9 M19 39 L24 34 L29 39" />
        <path d="M10 21 L16 19 L14 13 M38 27 L32 29 L34 35" />
        <path d="M14 35 L16 29 L10 27 M34 13 L32 19 L38 21" />
        <circle cx="24" cy="24" r="3.5" fill="#B89B74" stroke="none" opacity="0.55" />
      </g>
    </svg>
  );
}

/** Decorated Christmas tree with star, garlands, baubles, snow tips, and tiny base gifts. */
export function ChristmasTreeArt({ className = 'h-20 w-16' }: IconProps) {
  return (
    <svg viewBox="0 0 92 112" fill="none" className={className} aria-hidden="true">
      <defs>
        <linearGradient id="aura-tree-l1" x1="20" y1="20" x2="72" y2="54" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#1E9E63" />
          <stop offset="55%" stopColor="#0E6F44" />
          <stop offset="100%" stopColor="#084B2E" />
        </linearGradient>
        <linearGradient id="aura-tree-l2" x1="12" y1="44" x2="80" y2="90" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#1B8F59" />
          <stop offset="58%" stopColor="#0B613B" />
          <stop offset="100%" stopColor="#063F26" />
        </linearGradient>
        <linearGradient id="aura-star-gold" x1="38" y1="2" x2="54" y2="20" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#FFF7CC" />
          <stop offset="55%" stopColor="#FFCB47" />
          <stop offset="100%" stopColor="#D68910" />
        </linearGradient>
        <radialGradient id="aura-tree-star-glow" cx="50%" cy="50%" r="50%">
          <stop offset="0%" stopColor="#FFE173" stopOpacity="0.6" />
          <stop offset="100%" stopColor="#FFE173" stopOpacity="0" />
        </radialGradient>
      </defs>

      {/* Shadow */}
      <ellipse cx="46" cy="105" rx="30" ry="4.5" fill="#17213A" opacity="0.22" />

      {/* Trunk */}
      <rect x="40" y="90" width="12" height="14" rx="2" fill="#6E4427" />

      {/* Bottom tier */}
      <path d="M46 44 C34 58 20 72 8 88 C23 93 69 93 84 88 C72 72 58 58 46 44 Z" fill="url(#aura-tree-l2)" />
      {/* Middle tier */}
      <path d="M46 28 C36 42 25 53 16 66 C30 71 62 71 76 66 C67 53 56 42 46 28 Z" fill="url(#aura-tree-l1)" />
      {/* Top tier */}
      <path d="M46 13 C39 26 32 35 25 46 C36 50 56 50 67 46 C60 35 53 26 46 13 Z" fill="url(#aura-tree-l1)" />

      {/* Snow tip highlights */}
      <path d="M26 46 C33 43 38 45 45 43 M49 44 C56 42 62 45 66 46" stroke="#EAF4FF" strokeWidth="2.4" strokeLinecap="round" opacity="0.8" />
      <path d="M17 66 C26 62 34 65 44 63 M50 64 C59 62 67 64 75 66" stroke="#EAF4FF" strokeWidth="2.4" strokeLinecap="round" opacity="0.72" />
      <path d="M10 88 C21 84 31 87 42 85 M52 85 C63 83 73 86 82 88" stroke="#EAF4FF" strokeWidth="2.2" strokeLinecap="round" opacity="0.65" />

      {/* Golden garland swags */}
      <path d="M31 41 Q46 50 61 40" stroke="#FCD34D" strokeWidth="1.8" fill="none" strokeLinecap="round" />
      <path d="M22 60 Q46 72 70 59" stroke="#FCD34D" strokeWidth="2.0" fill="none" strokeLinecap="round" />
      <path d="M15 80 Q46 92 77 79" stroke="#FCD34D" strokeWidth="2.1" fill="none" strokeLinecap="round" />

      {/* Ornaments */}
      <circle cx="38" cy="36" r="3.4" fill="#D92332" />
      <circle cx="36.8" cy="34.8" r="1.1" fill="#FFCCD2" />
      <circle cx="53" cy="39" r="3.0" fill="#FACC15" />
      <circle cx="30" cy="57" r="3.8" fill="#FACC15" />
      <circle cx="48" cy="54" r="3.9" fill="#D92332" />
      <circle cx="46.8" cy="52.6" r="1.2" fill="#FFD1D6" />
      <circle cx="62" cy="58" r="3.4" fill="#60A5FA" />
      <circle cx="24" cy="77" r="4.0" fill="#D92332" />
      <circle cx="22.8" cy="75.8" r="1.2" fill="#FFD1D6" />
      <circle cx="40" cy="80" r="3.6" fill="#FACC15" />
      <circle cx="56" cy="76" r="4.0" fill="#D92332" />
      <circle cx="54.8" cy="74.8" r="1.2" fill="#FFD1D6" />
      <circle cx="69" cy="81" r="3.3" fill="#FFF1D6" />

      {/* Tiny fairy light glows */}
      <circle cx="44" cy="45" r="1.8" fill="#FFF6B8" />
      <circle cx="37" cy="64" r="1.8" fill="#FFF6B8" />
      <circle cx="57" cy="64" r="1.8" fill="#FFF6B8" />
      <circle cx="31" cy="84" r="1.8" fill="#FFF6B8" />
      <circle cx="63" cy="84" r="1.8" fill="#FFF6B8" />

      {/* Tiny gifts at base */}
      <rect x="20" y="92" width="16" height="12" rx="1.8" fill="#D92332" />
      <rect x="27" y="92" width="2.5" height="12" fill="#FCD34D" />
      <rect x="57" y="94" width="13" height="10" rx="1.6" fill="#F59E0B" />
      <rect x="62.5" y="94" width="2.2" height="10" fill="#D92332" />

      {/* Star topper */}
      <circle cx="46" cy="11" r="11" fill="url(#aura-tree-star-glow)" />
      <path
        d="M46 2 L48.7 8 L55.2 8.7 L50.3 13 L51.7 19.4 L46 16 L40.3 19.4 L41.7 13 L36.8 8.7 L43.3 8 Z"
        fill="url(#aura-star-gold)"
        stroke="#FFF7D6"
        strokeWidth="0.6"
      />
    </svg>
  );
}

/** Wrapped red-and-gold Christmas gift box. */
export function GiftBoxArt({
  className = 'h-16 w-16',
  variant = 'card',
}: IconProps & { variant?: 'card' | 'horizon' | 'mini' }) {
  const isMini = variant === 'mini';
  const showSideGift = variant === 'horizon';

  return (
    <svg viewBox={showSideGift ? '0 0 116 88' : '0 0 88 88'} fill="none" className={className} aria-hidden="true">
      <defs>
        <linearGradient id={`aura-gift-red-${variant}`} x1="12" y1="26" x2="72" y2="82" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#EF3646" />
          <stop offset="55%" stopColor="#CC1B2B" />
          <stop offset="100%" stopColor="#8F101B" />
        </linearGradient>
        <linearGradient id={`aura-gift-lid-${variant}`} x1="10" y1="24" x2="74" y2="42" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#F54251" />
          <stop offset="100%" stopColor="#B81624" />
        </linearGradient>
        <linearGradient id={`aura-gift-gold-${variant}`} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stopColor="#FFE69B" />
          <stop offset="50%" stopColor="#F6BC45" />
          <stop offset="100%" stopColor="#C98A18" />
        </linearGradient>
      </defs>

      {/* Contact shadow */}
      {!isMini && (
        <ellipse
          cx={showSideGift ? 58 : 44}
          cy="80"
          rx={showSideGift ? 48 : 34}
          ry="5.5"
          fill="#17213A"
          opacity="0.22"
        />
      )}

      {/* Primary gift box */}
      <g>
        <rect x="14" y="34" width="60" height="44" rx="4" fill={`url(#aura-gift-red-${variant})`} />
        <rect x="38" y="34" width="12" height="44" fill={`url(#aura-gift-gold-${variant})`} />
        <rect x="14" y="51" width="60" height="9" fill={`url(#aura-gift-gold-${variant})`} opacity="0.92" />
        {/* Lid */}
        <rect x="10" y="25" width="68" height="15" rx="3.5" fill={`url(#aura-gift-lid-${variant})`} />
        <rect x="10" y="25" width="68" height="3" rx="1.5" fill="#FF9AA3" opacity="0.45" />
        <rect x="38" y="25" width="12" height="15" fill={`url(#aura-gift-gold-${variant})`} />
        {/* Sculpted bow */}
        <path
          d="M44 25 C34 10 18 11 22 22 C24 27 36 27 44 25 Z"
          fill={`url(#aura-gift-gold-${variant})`}
          stroke="#A86E0A"
          strokeWidth="1"
        />
        <path
          d="M44 25 C54 10 70 11 66 22 C64 27 52 27 44 25 Z"
          fill={`url(#aura-gift-gold-${variant})`}
          stroke="#A86E0A"
          strokeWidth="1"
        />
        <path d="M40 25 L31 35 M48 25 L57 35" stroke="#F6BC45" strokeWidth="4" strokeLinecap="round" opacity="0.9" />
        <circle cx="44" cy="24" r="5.5" fill="#FFE69B" stroke="#B57A0F" strokeWidth="1" />
      </g>

      {/* Secondary small gold gift for horizon ridge */}
      {showSideGift && (
        <g transform="translate(66 36)">
          <rect x="2" y="18" width="38" height="26" rx="3" fill="#E6A93C" stroke="#A67113" strokeWidth="0.8" />
          <rect x="17" y="18" width="8" height="26" fill="#D92332" />
          <rect x="0" y="12" width="42" height="9" rx="2.5" fill="#F2BE54" />
          <rect x="17" y="12" width="8" height="9" fill="#D92332" />
          <path d="M21 12 C14 3 6 4 9 11 C11 14 17 13 21 12 Z" fill="#E62B3C" />
          <path d="M21 12 C28 3 36 4 33 11 C31 14 25 13 21 12 Z" fill="#E62B3C" />
          <circle cx="21" cy="11.5" r="3" fill="#FF6B78" />
        </g>
      )}
    </svg>
  );
}

/** Glossy holly leaves and bright red berries for the Deadlock / Banker card. */
export function HollyArt({ className = 'h-16 w-20' }: IconProps) {
  return (
    <svg viewBox="0 0 112 88" fill="none" className={className} aria-hidden="true">
      <defs>
        <linearGradient id="aura-holly-leaf-a" x1="12" y1="16" x2="62" y2="54" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#26A269" />
          <stop offset="55%" stopColor="#0D6E43" />
          <stop offset="100%" stopColor="#064228" />
        </linearGradient>
        <linearGradient id="aura-holly-leaf-b" x1="56" y1="22" x2="104" y2="62" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#1E8E5A" />
          <stop offset="100%" stopColor="#074429" />
        </linearGradient>
        <radialGradient id="aura-berry-red" cx="35%" cy="32%" r="65%">
          <stop offset="0%" stopColor="#FF7A85" />
          <stop offset="40%" stopColor="#E12536" />
          <stop offset="100%" stopColor="#850E19" />
        </radialGradient>
      </defs>

      {/* Left scalloped holly leaf */}
      <path
        d="M52 44 C44 33 44 20 34 12 C28 19 20 19 10 19 C14 27 12 34 6 41 C17 44 24 50 28 60 C36 53 45 50 52 44 Z"
        fill="url(#aura-holly-leaf-a)"
        stroke="#053821"
        strokeWidth="1"
      />
      <path d="M48 42 Q32 34 16 22" stroke="#53C78F" strokeWidth="1.2" opacity="0.65" strokeLinecap="round" />

      {/* Right scalloped holly leaf */}
      <path
        d="M58 46 C64 33 74 25 87 18 C88 26 95 29 104 33 C98 40 98 48 102 57 C90 56 83 60 76 68 C68 60 62 54 58 46 Z"
        fill="url(#aura-holly-leaf-b)"
        stroke="#053821"
        strokeWidth="1"
      />
      <path d="M62 46 Q78 39 98 33" stroke="#4DC089" strokeWidth="1.2" opacity="0.6" strokeLinecap="round" />

      {/* Bottom leaf */}
      <path
        d="M54 52 C48 60 44 69 44 80 C52 76 59 77 67 82 C67 72 68 64 74 56 C66 55 60 53 54 52 Z"
        fill="url(#aura-holly-leaf-a)"
        stroke="#053821"
        strokeWidth="1"
      />

      {/* Berries cluster */}
      <circle cx="49" cy="48" r="8.2" fill="url(#aura-berry-red)" />
      <circle cx="46.2" cy="45" r="2.2" fill="#FFD1D5" opacity="0.88" />
      <circle cx="62" cy="49" r="7.8" fill="url(#aura-berry-red)" />
      <circle cx="59.4" cy="46.2" r="2.0" fill="#FFD1D5" opacity="0.88" />
      <circle cx="56" cy="37" r="8.4" fill="url(#aura-berry-red)" />
      <circle cx="53.1" cy="34.1" r="2.2" fill="#FFD9DC" opacity="0.9" />
    </svg>
  );
}

/** Festive red and white Christmas stocking for the Memory / Swap card. */
export function StockingArt({ className = 'h-20 w-16' }: IconProps) {
  return (
    <svg viewBox="0 0 88 104" fill="none" className={className} aria-hidden="true">
      <defs>
        <linearGradient id="aura-stocking-red" x1="22" y1="22" x2="72" y2="96" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#EF3646" />
          <stop offset="55%" stopColor="#CB1A2A" />
          <stop offset="100%" stopColor="#8F0E19" />
        </linearGradient>
        <linearGradient id="aura-stocking-cuff" x1="24" y1="12" x2="74" y2="30" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#FFFFFF" />
          <stop offset="100%" stopColor="#DCE7F7" />
        </linearGradient>
      </defs>

      {/* Contact shadow */}
      <ellipse cx="44" cy="96" rx="26" ry="4.5" fill="#17213A" opacity="0.2" />

      {/* Hanging loop */}
      <path d="M62 18 C67 8 76 12 72 22" stroke="#D92332" strokeWidth="3.5" strokeLinecap="round" fill="none" />

      {/* Tilted stocking */}
      <g transform="rotate(-12 44 58)">
        <path
          d="M32 24 L62 24 L62 66 C62 76 58 84 48 89 C36 95 22 93 17 85 C12 77 18 67 28 65 L32 64 Z"
          fill="url(#aura-stocking-red)"
          stroke="#7A0B15"
          strokeWidth="1"
        />
        {/* Toe cap */}
        <path
          d="M17 85 C12 77 18 67 28 65 L33 64 C28 73 28 82 32 91 C25 92 20 89 17 85 Z"
          fill="#FFF8EE"
        />
        {/* Heel patch */}
        <path
          d="M62 66 C62 74 59 81 52 86 C47 78 49 69 58 63 L62 63 Z"
          fill="#FFF4E0"
        />
        {/* Gold decorative trim line */}
        <path d="M32 32 L62 32" stroke="#F8C856" strokeWidth="2.2" />
        {/* Tiny snow dots & stitch */}
        <circle cx="42" cy="48" r="2" fill="#FFE6A3" opacity="0.85" />
        <circle cx="51" cy="56" r="1.7" fill="#FFE6A3" opacity="0.85" />
        <circle cx="38" cy="60" r="1.4" fill="#FFE6A3" opacity="0.85" />

        {/* Fluffy white cuff */}
        <rect x="27" y="13" width="40" height="16" rx="8" fill="url(#aura-stocking-cuff)" stroke="#C8D7EC" strokeWidth="1" />
        <path d="M34 19 Q47 24 60 19" stroke="#C8D7EC" strokeWidth="1.2" strokeLinecap="round" fill="none" opacity="0.7" />
      </g>
    </svg>
  );
}

/** Playful tilted Santa hat perched on the top-right corner of Run Goal. */
export function SantaHatOverlay({ className = 'h-9 w-11' }: IconProps) {
  return (
    <svg viewBox="0 0 64 52" fill="none" className={className} aria-hidden="true">
      <defs>
        <linearGradient id="aura-btn-hat" x1="12" y1="8" x2="52" y2="38" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#F23B4B" />
          <stop offset="60%" stopColor="#CF1B2B" />
          <stop offset="100%" stopColor="#940E1A" />
        </linearGradient>
        <linearGradient id="aura-btn-cuff" x1="4" y1="30" x2="48" y2="46" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#FFFFFF" />
          <stop offset="100%" stopColor="#DCE7F5" />
        </linearGradient>
      </defs>
      {/* Hat drop */}
      <path
        d="M8 32 C12 10 29 2 44 10 C52 14 56 22 57 32 C50 25 46 21 41 25 C38 28 38 33 40 37 L8 32 Z"
        fill="url(#aura-btn-hat)"
        stroke="#7D0C16"
        strokeWidth="0.9"
      />
      {/* Highlight */}
      <path d="M18 22 C23 11 33 8 42 13" stroke="#FF9BA3" strokeWidth="1.8" strokeLinecap="round" opacity="0.55" />
      {/* Fluffy cuff */}
      <rect
        x="4"
        y="29"
        width="40"
        height="12"
        rx="6"
        transform="rotate(14 24 35)"
        fill="url(#aura-btn-cuff)"
        stroke="#C5D5EA"
        strokeWidth="0.9"
      />
      {/* Pom-pom */}
      <circle cx="56" cy="34" r="6" fill="url(#aura-btn-cuff)" stroke="#C5D5EA" strokeWidth="0.9" />
    </svg>
  );
}

/** Crisp card icons (dark ink on cream parchment). */
export function CpuIcon({ className = 'h-4 w-4' }: IconProps) {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" className={className} aria-hidden="true">
      <rect x="6" y="6" width="12" height="12" rx="2" fill="currentColor" fillOpacity="0.12" />
      <rect x="9.5" y="9.5" width="5" height="5" rx="0.8" fill="currentColor" />
      <path d="M9 2v4M15 2v4M9 18v4M15 18v4M2 9h4M2 15h4M18 9h4M18 15h4" />
    </svg>
  );
}

export function LockIcon({ className = 'h-4 w-4' }: IconProps) {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" className={className} aria-hidden="true">
      <rect x="5" y="10.5" width="14" height="10.5" rx="2.5" fill="currentColor" />
      <path d="M8 10.5V7.5a4 4 0 0 1 8 0v3" />
      <circle cx="12" cy="15.5" r="1.4" fill="#FFF0D6" stroke="none" />
    </svg>
  );
}

export function WarningTriangleIcon({ className = 'h-4 w-4' }: IconProps) {
  return (
    <svg viewBox="0 0 24 24" fill="none" className={className} aria-hidden="true">
      <path
        d="M12 2.8 L22 20.2 H2 Z"
        fill="#D92332"
        stroke="#A41623"
        strokeWidth="1.2"
        strokeLinejoin="round"
      />
      <rect x="11" y="9" width="2" height="6" rx="1" fill="#FFF5E1" />
      <circle cx="12" cy="17.5" r="1.15" fill="#FFF5E1" />
    </svg>
  );
}

export function MemoryIcon({ className = 'h-4 w-4' }: IconProps) {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" className={className} aria-hidden="true">
      <rect x="2.5" y="6.5" width="19" height="10" rx="2" fill="currentColor" fillOpacity="0.14" />
      <rect x="5.5" y="9.5" width="3" height="4" rx="0.5" fill="currentColor" />
      <rect x="10.5" y="9.5" width="3" height="4" rx="0.5" fill="currentColor" />
      <rect x="15.5" y="9.5" width="3" height="4" rx="0.5" fill="currentColor" />
      <path d="M6 16.5v2.5M10 16.5v2.5M14 16.5v2.5M18 16.5v2.5" />
    </svg>
  );
}

export function PlayTriangleIcon({ className = 'h-3.5 w-3.5' }: IconProps) {
  return (
    <svg viewBox="0 0 16 16" fill="currentColor" className={className} aria-hidden="true">
      <path d="M3.5 2.4a.8.8 0 0 1 1.22-.68l9 5.6a.8.8 0 0 1 0 1.36l-9 5.6A.8.8 0 0 1 3.5 13.6V2.4Z" />
    </svg>
  );
}

/** Animated green equalizer wave bars shown inside the LIVE mode badge. */
export function EqualizerBars() {
  const heights = ['h-2.5', 'h-3.5', 'h-4', 'h-2.5'];
  const delays = ['0ms', '180ms', '340ms', '120ms'];

  return (
    <span className="inline-flex h-4 items-end gap-[2px]" aria-hidden="true">
      {heights.map((h, i) => (
        <span
          key={i}
          className={`aura-eq-bar w-[2.5px] rounded-full bg-[#2EE59D] ${h}`}
          style={{ animationDelay: delays[i] }}
        />
      ))}
    </span>
  );
}
