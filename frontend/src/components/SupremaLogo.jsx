export default function SupremaLogo({ size = 'md', showText = true, showSealText = false, dark = true }) {
  const dims = {
    sm: 'w-10 h-10',
    md: 'w-12 h-12',
    lg: 'w-28 h-28',
  };

  const gradId = `suprema-gold-${size}`;

  return (
    <div className="inline-flex items-center gap-3 select-none">
      <div
        className={`${dims[size] || dims.md} shrink-0 rounded-full bg-[#070707] p-0.5 shadow-lg shadow-black/50 ring-2 ring-[#E5A93C]/80 flex items-center justify-center`}
      >
        <svg viewBox="0 0 120 120" className="w-full h-full" fill="none" xmlns="http://www.w3.org/2000/svg">
          <defs>
            <linearGradient id={gradId} x1="15" y1="15" x2="105" y2="105" gradientUnits="userSpaceOnUse">
              <stop offset="0%" stopColor="#B8731C" />
              <stop offset="32%" stopColor="#FDE073" />
              <stop offset="62%" stopColor="#E5A93C" />
              <stop offset="85%" stopColor="#F8D264" />
              <stop offset="100%" stopColor="#9A5D12" />
            </linearGradient>
            <path id={`${gradId}-top`} d="M 22,60 A 38,38 0 1,1 98,60" />
            <path id={`${gradId}-bot`} d="M 18,62 A 42,42 0 1,0 102,62" />
          </defs>

          {/* Jet black medallion */}
          <circle cx="60" cy="60" r="58" fill="#070707" />
          <circle cx="60" cy="60" r="55" stroke={`url(#${gradId})`} strokeWidth="1.5" opacity="0.55" />

          {/* Optional arched seal text for large emblem */}
          {showSealText && (
            <>
              <text
                fill={`url(#${gradId})`}
                fontSize="11.5"
                fontWeight="900"
                letterSpacing="2.2"
                fontFamily="system-ui, sans-serif"
              >
                <textPath href={`#${gradId}-top`} startOffset="50%" textAnchor="middle">
                  CARNICERÍA
                </textPath>
              </text>
              <text
                fill={`url(#${gradId})`}
                fontSize="12"
                fontWeight="900"
                letterSpacing="2.8"
                fontFamily="system-ui, sans-serif"
              >
                <textPath href={`#${gradId}-bot`} startOffset="50%" textAnchor="middle">
                  SUPREMA
                </textPath>
              </text>
            </>
          )}

          {/* Side gold dots like reference emblem */}
          <circle cx="15" cy="60" r="3" fill={`url(#${gradId})`} />
          <circle cx="105" cy="60" r="3" fill={`url(#${gradId})`} />

          {/* Stylized Golden Bull Head & Neck Contour */}
          <g transform={showSealText ? 'translate(0, 2) scale(1)' : 'translate(-6, -4) scale(1.12)'}>
            {/* Neck / shield golden sweep behind jaw */}
            <path
              d="M44 62 C39 74 44 87 60 95 C72 86 78 73 73 61 L69 68 C67 74 64 78 60 79 C55 78 51 74 49 67 Z"
              fill={`url(#${gradId})`}
            />
            {/* Horns + Crown + Ears + Face */}
            <path
              d="M36 33 C25 39 24 49 32 52 C38 54 44 52 47 50 L36 56 L47 57 L49 71 C51 77 55 81 60 81 C65 81 69 77 71 71 L73 57 L84 56 L73 50 C76 52 82 54 88 52 C96 49 95 39 84 33 C88 40 86 45 78 46 C73 46 69 43 66 40 L54 40 C51 43 47 46 42 46 C34 45 32 40 36 33 Z"
              fill={`url(#${gradId})`}
            />
            {/* Fierce black inner facial cuts */}
            <path d="M57 50 L59 69 L56 71 L53 60 Z" fill="#070707" />
            <path d="M63 50 L61 69 L64 71 L67 60 Z" fill="#070707" />
            <path d="M50 53 L54 58 L51 60 Z" fill="#070707" />
            <path d="M70 53 L66 58 L69 60 Z" fill="#070707" />
            {/* Dark snout + golden nose ring highlight */}
            <path d="M53 71 C53 68 67 68 67 71 L66 77 C65 79 55 79 54 77 Z" fill="#070707" />
            <path d="M56 75 C57.5 77.2 62.5 77.2 64 75" stroke={`url(#${gradId})`} strokeWidth="2" strokeLinecap="round" />
          </g>
        </svg>
      </div>

      {showText && (
        <div className="leading-tight">
          <div className="flex items-center gap-1.5">
            <span
              className={`font-black tracking-tight uppercase ${
                size === 'lg' ? 'text-2xl' : 'text-sm sm:text-base'
              } ${dark ? 'text-white' : 'text-[#121212]'}`}
            >
              Carnicería{' '}
              <span className="bg-gradient-to-r from-[#FDE073] via-[#E5A93C] to-[#D9962B] bg-clip-text text-transparent">
                Suprema
              </span>
            </span>
          </div>
          <p
            className={`text-[10px] font-bold uppercase tracking-[0.22em] ${
              dark ? 'text-[#E5A93C]/85' : 'text-[#9A5D12]'
            }`}
          >
            Cortes Selectos
          </p>
        </div>
      )}
    </div>
  );
}
