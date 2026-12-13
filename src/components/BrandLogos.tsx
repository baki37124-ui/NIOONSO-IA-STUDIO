import React from 'react';

interface LogoProps {
  size?: number;
  variant?: 'roundedSquare' | 'monochrome' | 'maskable';
  className?: string;
}

export const NionsoOkapiLogo: React.FC<LogoProps> = ({ size = 44, variant = 'roundedSquare', className = '' }) => {
  if (variant === 'monochrome') {
    return (
      <svg
        width={size}
        height={size}
        viewBox="0 0 512 512"
        fill="none"
        className={className}
        aria-label="NIONSO IA Studio — L’Okapi du monde"
      >
        <rect x="24" y="24" width="464" height="464" rx="104" stroke="currentColor" strokeWidth="24" />
        <circle cx="256" cy="256" r="186" stroke="currentColor" strokeWidth="10" opacity="0.35" />
        <ellipse cx="256" cy="256" rx="102" ry="186" stroke="currentColor" strokeWidth="8" opacity="0.3" />
        <path d="M80 198H432M70 256H442M80 314H432" stroke="currentColor" strokeWidth="8" opacity="0.3" />
        <path d="M168 176C124 146 92 106 88 76C118 76 164 102 194 146Z" fill="currentColor" />
        <path d="M344 176C388 146 420 106 424 76C394 76 348 102 318 146Z" fill="currentColor" />
        <path d="M214 128L204 86C202 80 208 76 213 80L230 122Z" fill="currentColor" />
        <path d="M298 128L308 86C310 80 304 76 299 80L282 122Z" fill="currentColor" />
        <path d="M188 340L168 456H344L324 340Z" fill="currentColor" />
        <path
          d="M256 112C206 112 168 150 168 206C168 242 184 274 198 304L214 356C220 374 236 384 256 384C276 384 292 374 298 356L314 304C328 274 344 242 344 206C344 150 306 112 256 112Z"
          fill="currentColor"
        />
        <circle cx="212" cy="214" r="11" fill="#FFFFFF" />
        <circle cx="300" cy="214" r="11" fill="#FFFFFF" />
      </svg>
    );
  }

  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 512 512"
      fill="none"
      className={className}
      aria-label="NIONSO IA Studio — L’Okapi du monde"
    >
      <rect
        width="512"
        height="512"
        rx={variant === 'maskable' ? 0 : 112}
        fill="#F2B705"
      />
      <g transform={variant === 'maskable' ? 'translate(64,64) scale(0.75)' : undefined}>
        {/* Stylized Globe / World behind the Okapi ("L’Okapi du monde") */}
        <circle cx="256" cy="256" r="196" stroke="#3B2A1A" strokeWidth="10" opacity="0.24" />
        <ellipse cx="256" cy="256" rx="108" ry="196" stroke="#3B2A1A" strokeWidth="8" opacity="0.2" />
        <path d="M72 192H440M60 256H452M72 320H440" stroke="#3B2A1A" strokeWidth="8" opacity="0.2" />
        <circle cx="256" cy="256" r="168" fill="#FFF8E7" opacity="0.22" />

        <path d="M168 176C124 146 92 106 88 76C118 76 164 102 194 146Z" fill="#3B2A1A" />
        <path d="M164 162C136 142 114 114 108 94C130 96 160 116 180 144Z" fill="#FFF8E7" opacity="0.88" />
        <path d="M344 176C388 146 420 106 424 76C394 76 348 102 318 146Z" fill="#3B2A1A" />
        <path d="M348 162C376 142 398 114 404 94C382 96 352 116 332 144Z" fill="#FFF8E7" opacity="0.88" />
        <path d="M214 128L204 86C202 80 208 76 213 80L230 122Z" fill="#3B2A1A" />
        <path d="M298 128L308 86C310 80 304 76 299 80L282 122Z" fill="#3B2A1A" />
        <path d="M188 340L168 456H344L324 340Z" fill="#3B2A1A" />
        <path d="M181 388H222L218 402H179Z" fill="#FFF8E7" opacity="0.92" />
        <path d="M175 426H226L222 440H173Z" fill="#FFF8E7" opacity="0.92" />
        <path d="M331 388H290L294 402H333Z" fill="#FFF8E7" opacity="0.92" />
        <path d="M337 426H286L290 440H339Z" fill="#FFF8E7" opacity="0.92" />
        <path
          d="M256 112C206 112 168 150 168 206C168 242 184 274 198 304L214 356C220 374 236 384 256 384C276 384 292 374 298 356L314 304C328 274 344 242 344 206C344 150 306 112 256 112Z"
          fill="#3B2A1A"
        />
        <path d="M176 226C192 226 206 244 206 270C206 290 198 302 188 294C178 272 172 248 176 226Z" fill="#FFF8E7" opacity="0.92" />
        <path d="M336 226C320 226 306 244 306 270C306 290 314 302 324 294C334 272 340 248 336 226Z" fill="#FFF8E7" opacity="0.92" />
        <path d="M256 128L236 208L256 232L276 208Z" fill="#C9A227" opacity="0.55" />
        <path d="M226 306C226 290 238 280 256 280C274 280 286 290 286 306L278 352C274 366 266 372 256 372C246 372 238 366 234 352Z" fill="#5A4028" />
        <ellipse cx="241" cy="344" rx="5.5" ry="8" transform="rotate(-14 241 344)" fill="#1A1A1A" />
        <ellipse cx="271" cy="344" rx="5.5" ry="8" transform="rotate(14 271 344)" fill="#1A1A1A" />
        <circle cx="212" cy="214" r="11" fill="#FFF8E7" />
        <circle cx="213" cy="214" r="6" fill="#1A1A1A" />
        <circle cx="300" cy="214" r="11" fill="#FFF8E7" />
        <circle cx="299" cy="214" r="6" fill="#1A1A1A" />
      </g>
    </svg>
  );
};

export const HimaraGiraffeLogo: React.FC<{ size?: number; className?: string }> = ({ size = 24, className = '' }) => (
  <svg width={size} height={size} viewBox="0 0 64 64" fill="none" className={className} aria-label="Himara Group">
    <rect width="64" height="64" rx="14" fill="#3B2A1A" />
    <path d="M27 54L30 28L22 22L24 16L31 18L34 10H37L36 16L40 10H43L40 19L47 22L44 26L38 26L35 54H27Z" fill="#F2B705" />
    <circle cx="36" cy="21" r="1.5" fill="#3B2A1A" />
    <circle cx="32" cy="36" r="2" fill="#3B2A1A" opacity="0.65" />
    <circle cx="33" cy="45" r="2.2" fill="#3B2A1A" opacity="0.65" />
  </svg>
);

export const HimaraAndNionsoLockup: React.FC<{ compact?: boolean }> = ({ compact = false }) => (
  <div className="flex flex-col items-center text-center">
    {/* Himara Group au-dessus */}
    <div className="flex items-center gap-2 text-[#3B2A1A] dark:text-[#FFF8E7]">
      <HimaraGiraffeLogo size={compact ? 18 : 26} />
      <span className={compact ? 'text-[11px] font-semibold tracking-wide' : 'text-sm font-semibold tracking-wide'}>
        Himara Group
      </span>
    </div>
    {/* L'Okapi du monde (logo NIONSO) en dessous de Himara Group */}
    <div className={compact ? 'mt-1.5 flex items-center gap-2' : 'mt-3 flex flex-col items-center gap-2'}>
      <NionsoOkapiLogo size={compact ? 26 : 56} />
      <div>
        <div className={compact ? 'font-display text-xs font-bold text-[#3B2A1A] dark:text-[#FFF8E7]' : 'font-display text-lg font-bold text-[#3B2A1A] dark:text-[#FFF8E7]'}>
          NIONSO IA Studio
        </div>
        {!compact && (
          <div className="text-xs font-medium text-[#B8860B]">
            L’Okapi du monde · « Tout créer. Tout produire. Tout réunir. »
          </div>
        )}
      </div>
    </div>
  </div>
);
