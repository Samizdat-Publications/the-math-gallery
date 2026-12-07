interface ExhibitCardPreviewProps {
  id: string;
}

export function ExhibitCardPreview({ id }: ExhibitCardPreviewProps) {
  switch (id) {
    case 'every-ring-links':
      return (
        <svg viewBox="0 0 320 200" width="100%" height="100%" aria-hidden="true">
          <defs>
            <radialGradient id="hopfGlow" cx="50%" cy="50%" r="55%">
              <stop offset="0%" stopColor="#1e273d" stopOpacity="0.9" />
              <stop offset="100%" stopColor="#07080b" stopOpacity="1" />
            </radialGradient>
          </defs>
          <rect width="320" height="200" fill="url(#hopfGlow)" />
          {Array.from({ length: 14 }).map((_, i) => {
            const angle = (i / 14) * Math.PI * 2;
            const cx = 160 + Math.cos(angle) * 34;
            const cy = 100 + Math.sin(angle) * 14;
            const rot = (angle * 180) / Math.PI;
            const stroke = i % 3 === 0 ? '#e2bd76' : i % 3 === 1 ? '#72d6df' : '#c985a8';
            return (
              <ellipse
                key={i}
                cx={cx}
                cy={cy}
                rx={56}
                ry={26}
                transform={`rotate(${rot * 0.45} ${cx} ${cy})`}
                fill="none"
                stroke={stroke}
                strokeWidth="1.7"
                strokeOpacity="0.82"
              />
            );
          })}
        </svg>
      );

    case 'light-through-four-dimensions':
      return (
        <svg viewBox="0 0 320 200" width="100%" height="100%" aria-hidden="true">
          <rect width="320" height="200" fill="#090d14" />
          <polygon
            points="160,26 232,74 214,154 106,154 88,74"
            fill="rgba(130, 212, 245, 0.14)"
            stroke="#9be4ff"
            strokeWidth="1.6"
          />
          <polygon
            points="160,44 206,86 190,140 130,140 114,86"
            fill="rgba(255, 255, 255, 0.08)"
            stroke="#e8f7ff"
            strokeWidth="1.1"
          />
          <line x1="160" y1="26" x2="160" y2="44" stroke="#9be4ff" strokeWidth="1" opacity="0.7" />
          <line x1="232" y1="74" x2="206" y2="86" stroke="#9be4ff" strokeWidth="1" opacity="0.7" />
          <line x1="214" y1="154" x2="190" y2="140" stroke="#9be4ff" strokeWidth="1" opacity="0.7" />
          <line x1="106" y1="154" x2="130" y2="140" stroke="#9be4ff" strokeWidth="1" opacity="0.7" />
          <line x1="88" y1="74" x2="114" y2="86" stroke="#9be4ff" strokeWidth="1" opacity="0.7" />
        </svg>
      );

    case 'the-floor-that-goes-forever':
      return (
        <svg viewBox="0 0 320 200" width="100%" height="100%" aria-hidden="true">
          <rect width="320" height="200" fill="#07080d" />
          <circle cx="160" cy="100" r="82" fill="#0e1628" stroke="#c89e52" strokeWidth="2.5" />
          <circle cx="160" cy="100" r="76" fill="none" stroke="#1e2c4a" strokeWidth="1" />
          {Array.from({ length: 7 }).map((_, i) => {
            const a1 = (i / 7) * Math.PI * 2 - Math.PI / 2;
            const a2 = ((i + 1) / 7) * Math.PI * 2 - Math.PI / 2;
            const x1 = 160 + Math.cos(a1) * 32;
            const y1 = 100 + Math.sin(a1) * 32;
            const x2 = 160 + Math.cos(a2) * 32;
            const y2 = 100 + Math.sin(a2) * 32;
            const ox = 160 + Math.cos((a1 + a2) / 2) * 68;
            const oy = 100 + Math.sin((a1 + a2) / 2) * 68;
            const colors = ['#2b5b8c', '#a9483b', '#c68d3e', '#2f7265'];
            return (
              <g key={i}>
                <polygon
                  points={`160,100 ${x1},${y1} ${x2},${y2}`}
                  fill={colors[i % colors.length]}
                  fillOpacity="0.65"
                  stroke="#090b10"
                  strokeWidth="1.5"
                />
                <polygon
                  points={`${x1},${y1} ${ox},${oy} ${x2},${y2}`}
                  fill={colors[(i + 1) % colors.length]}
                  fillOpacity="0.45"
                  stroke="#090b10"
                  strokeWidth="1.4"
                />
              </g>
            );
          })}
        </svg>
      );

    case 'draw-something-alive':
      return (
        <svg viewBox="0 0 320 200" width="100%" height="100%" aria-hidden="true">
          <rect width="320" height="200" fill="#171614" />
          <g fill="none" stroke="#e4ddd0" strokeLinecap="round" strokeOpacity="0.82">
            <path d="M160,100 C180,82 200,114 218,94 C232,78 212,56 188,62" strokeWidth="7" />
            <path d="M160,100 C138,118 122,84 102,106 C88,122 108,144 132,138" strokeWidth="7" />
            <path d="M160,100 C148,74 176,56 160,36" strokeWidth="6" />
            <path d="M160,100 C172,126 144,144 160,164" strokeWidth="6" />
            <circle cx="96" cy="64" r="9" fill="#e4ddd0" stroke="none" opacity="0.72" />
            <circle cx="226" cy="142" r="8" fill="#e4ddd0" stroke="none" opacity="0.72" />
          </g>
        </svg>
      );

    case 'a-crystal-that-never-repeats':
      return (
        <svg viewBox="0 0 320 200" width="100%" height="100%" aria-hidden="true">
          <rect width="320" height="200" fill="#0d0f13" />
          {Array.from({ length: 10 }).map((_, i) => {
            const a = (i / 10) * Math.PI * 2;
            const b = ((i + 1) / 10) * Math.PI * 2;
            const m = (a + b) / 2;
            const p1x = 160 + Math.cos(a) * 44;
            const p1y = 100 + Math.sin(a) * 44;
            const p2x = 160 + Math.cos(b) * 44;
            const p2y = 100 + Math.sin(b) * 44;
            const tipx = 160 + Math.cos(m) * 76;
            const tipy = 100 + Math.sin(m) * 76;
            return (
              <polygon
                key={i}
                points={`160,100 ${p1x},${p1y} ${tipx},${tipy} ${p2x},${p2y}`}
                fill={i % 2 === 0 ? '#c99f51' : '#323741'}
                fillOpacity="0.86"
                stroke="#12141a"
                strokeWidth="1.4"
              />
            );
          })}
        </svg>
      );

    case 'three-destinations':
      return (
        <svg viewBox="0 0 320 200" width="100%" height="100%" aria-hidden="true">
          <rect width="320" height="200" fill="#080a12" />
          <path d="M160,100 L320,0 L320,200 Z" fill="#2c4c8c" fillOpacity="0.65" />
          <path d="M160,100 L0,0 L320,0 Z" fill="#b44643" fillOpacity="0.62" />
          <path d="M160,100 L0,200 L0,0 Z" fill="#c7953c" fillOpacity="0.62" />
          <circle cx="160" cy="100" r="24" fill="#080a12" fillOpacity="0.7" stroke="#f2e6cf" strokeWidth="1.2" />
          <circle cx="152" cy="96" r="3.5" fill="#72d6df" />
          <circle cx="164" cy="98" r="3.5" fill="#f3b659" />
        </svg>
      );

    case 'a-garden-of-mirrors':
      return (
        <svg viewBox="0 0 320 200" width="100%" height="100%" aria-hidden="true">
          <rect width="320" height="200" fill="#070a14" />
          <circle cx="160" cy="100" r="78" fill="none" stroke="#9fc4e8" strokeWidth="1.2" opacity="0.65" />
          <circle cx="121" cy="100" r="39" fill="none" stroke="#d9ebff" strokeWidth="1.1" opacity="0.85" />
          <circle cx="199" cy="100" r="39" fill="none" stroke="#d9ebff" strokeWidth="1.1" opacity="0.85" />
          <circle cx="160" cy="61" r="26" fill="none" stroke="#9fc4e8" strokeWidth="1" opacity="0.7" />
          <circle cx="160" cy="139" r="26" fill="none" stroke="#9fc4e8" strokeWidth="1" opacity="0.7" />
          <circle cx="160" cy="100" r="13" fill="none" stroke="#f0f6ff" strokeWidth="1" opacity="0.9" />
        </svg>
      );

    default:
      return (
        <svg viewBox="0 0 320 200" width="100%" height="100%" aria-hidden="true">
          <defs>
            <linearGradient id="domainGrad" x1="0%" y1="0%" x2="100%" y2="100%">
              <stop offset="0%" stopColor="#3568a6" />
              <stop offset="35%" stopColor="#3b9a8f" />
              <stop offset="68%" stopColor="#d19a47" />
              <stop offset="100%" stopColor="#a74463" />
            </linearGradient>
          </defs>
          <rect width="320" height="200" fill="url(#domainGrad)" opacity="0.65" />
          <circle cx="116" cy="100" r="36" fill="none" stroke="#f7f4eb" strokeWidth="1.4" strokeOpacity="0.7" />
          <circle cx="116" cy="100" r="18" fill="none" stroke="#f7f4eb" strokeWidth="1.2" strokeOpacity="0.8" />
          <circle cx="204" cy="100" r="36" fill="none" stroke="#08090c" strokeWidth="1.4" strokeOpacity="0.7" />
          <circle cx="204" cy="100" r="18" fill="none" stroke="#08090c" strokeWidth="1.2" strokeOpacity="0.8" />
        </svg>
      );
  }
}
