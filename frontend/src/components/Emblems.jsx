import React from 'react';

export function ShieldEmblem({ className = 'w-9 h-9 text-[#38BDF8]' }) {
  return (
    <svg className={className} viewBox="0 0 64 64" fill="none" stroke="currentColor" strokeWidth="2">
      <circle cx="32" cy="32" r="28" />
      <circle cx="32" cy="32" r="22" strokeDasharray="4 3" />
      <path d="M14 26 L32 18 L50 26 L43 31 L32 26 L21 31 Z" fill="currentColor" fillOpacity="0.15" />
      <path d="M24 33 L32 30 L40 33 L32 49 Z" fill="currentColor" />
    </svg>
  );
}

export function DoomMaskEmblem({ className = 'w-24 h-24 text-[#10B981]' }) {
  return (
    <svg className={className} viewBox="0 0 120 130" fill="none" stroke="currentColor" strokeWidth="2.2">
      <path d="M60 8 C30 14, 16 42, 14 82 L34 118 L60 124 L86 118 L106 82 C104 42, 90 14, 60 8 Z" fill="#121815" />
      <path d="M60 20 C40 26, 30 48, 32 80 L46 108 L60 112 L74 108 L88 80 C90 48, 80 26, 60 20 Z" stroke="#CBD5E1" strokeWidth="1.6" />
      <polygon points="39,56 54,61 39,65" fill="#10B981" stroke="none" />
      <polygon points="81,56 66,61 81,65" fill="#10B981" stroke="none" />
      <line x1="46" y1="84" x2="74" y2="84" stroke="#CBD5E1" strokeWidth="1.6" />
      <line x1="48" y1="91" x2="72" y2="91" stroke="#CBD5E1" strokeWidth="1.6" />
      <line x1="50" y1="98" x2="70" y2="98" stroke="#CBD5E1" strokeWidth="1.6" />
    </svg>
  );
}

export function AvengersEmblem({ className = 'w-24 h-24' }) {
  return (
    <svg className={className} viewBox="0 0 120 120" fill="none">
      <circle cx="60" cy="60" r="52" stroke="#EF4444" strokeWidth="3" />
      <circle cx="60" cy="60" r="42" stroke="#F59E0B" strokeWidth="2" strokeDasharray="12 5" />
      <circle cx="60" cy="60" r="32" fill="#1B0E11" stroke="#EF4444" strokeWidth="1.5" />
      <path d="M60 22 L38 92 H49 L54 75 H68 L73 92 H84 L60 22 Z M57 64 L61 48 L65 64 H57 Z" fill="#F59E0B" />
      <path d="M44 68 L78 58 L74 66 L44 74 Z" fill="#EF4444" />
    </svg>
  );
}

export function CivilWarEmblem({ className = 'w-7 h-7 text-[#E2E8F0]' }) {
  return (
    <svg className={className} viewBox="0 0 64 64" fill="none" stroke="currentColor" strokeWidth="2">
      <path d="M29 6 A26 26 0 0 0 29 58" />
      <path d="M29 14 A18 18 0 0 0 29 50" />
      <path d="M35 6 A26 26 0 0 1 35 58" />
      <path d="M35 14 A18 18 0 0 1 35 50" />
      <polyline points="32,3 29,20 35,34 29,48 33,61" stroke="#F97316" strokeWidth="2.2" />
    </svg>
  );
}

export function BattleworldCrest({ className = 'w-24 h-24 text-[#EAB308]' }) {
  return (
    <svg className={className} viewBox="0 0 120 120" fill="none" stroke="currentColor" strokeWidth="2">
      <polygon points="60,6 106,32 106,88 60,114 14,88 14,32" fill="#0E1512" />
      <polygon points="60,16 96,38 96,82 60,104 24,82 24,38" stroke="#10B981" strokeWidth="1.5" />
      <polygon points="38,52 54,57 38,61" fill="#10B981" stroke="none" />
      <polygon points="82,52 66,57 82,61" fill="#10B981" stroke="none" />
      <line x1="44" y1="78" x2="76" y2="78" stroke="#EAB308" strokeWidth="2" />
      <line x1="47" y1="85" x2="73" y2="85" stroke="#EAB308" strokeWidth="2" />
    </svg>
  );
}

export function YggdrasilTree({ mode = 'loki' }) {
  const isDoom = mode === 'doom';
  const mainColor = isDoom ? '#10B981' : '#EAB308';
  const branchColor = isDoom ? '#34D399' : '#10B981';
  const prunedColor = '#EF4444';

  return (
    <svg className="w-80 h-48 mx-auto" viewBox="0 0 360 220" fill="none">
      {/* Roots */}
      <path d="M180 155 C160 180, 120 195, 70 205" stroke={mainColor} strokeWidth="2.5" strokeOpacity="0.6" />
      <path d="M180 155 C175 185, 165 200, 145 212" stroke={branchColor} strokeWidth="2" strokeOpacity="0.6" />
      <path d="M180 155 C200 180, 240 195, 290 205" stroke={mainColor} strokeWidth="2.5" strokeOpacity="0.6" />
      <path d="M180 155 C185 185, 195 200, 215 212" stroke={branchColor} strokeWidth="2" strokeOpacity="0.6" />

      {/* Central Yggdrasil Trunk */}
      <path d="M172 160 C170 120, 174 95, 180 60 C186 95, 190 120, 188 160 Z" fill={mainColor} fillOpacity="0.22" stroke={mainColor} strokeWidth="2" />
      <path d="M180 160 V42" stroke={branchColor} strokeWidth="2.5" />

      {/* Healthy Golden / Emerald Timeline Branches */}
      <path d="M180 105 C155 88, 125 70, 95 40" stroke={mainColor} strokeWidth="2.4" />
      <path d="M132 72 C125 50, 130 32, 140 18" stroke={branchColor} strokeWidth="1.8" />
      <path d="M180 85 C168 62, 160 40, 165 14" stroke={mainColor} strokeWidth="2" />
      <path d="M180 85 C195 60, 205 38, 198 14" stroke={branchColor} strokeWidth="2" />
      <path d="M180 100 C210 82, 238 62, 265 36" stroke={mainColor} strokeWidth="2.4" />
      <path d="M225 70 C235 48, 232 30, 224 18" stroke={branchColor} strokeWidth="1.8" />

      {/* Pruned / Fracturing Rogue Branch */}
      <path
        d="M184 115 C220 112, 260 115, 310 92"
        stroke={prunedColor}
        strokeWidth="2.6"
        strokeDasharray="6 4"
      />
      <path d="M258 110 L282 132" stroke={prunedColor} strokeWidth="2" strokeDasharray="4 4" />
      <circle cx="288" cy="102" r="5" fill={prunedColor} />
      <circle cx="312" cy="92" r="3.5" fill="#F59E0B" />

      {/* Timeline Canopy Nodes */}
      <circle cx="95" cy="40" r="4" fill={mainColor} />
      <circle cx="140" cy="18" r="3.5" fill={branchColor} />
      <circle cx="165" cy="14" r="4" fill={mainColor} />
      <circle cx="198" cy="14" r="4" fill={branchColor} />
      <circle cx="224" cy="18" r="3.5" fill={branchColor} />
      <circle cx="265" cy="36" r="4" fill={mainColor} />
    </svg>
  );
}

export function StarkExtractionHUD() {
  return (
    <svg className="w-64 h-40 mx-auto" viewBox="0 0 260 160" fill="none">
      <circle cx="130" cy="80" r="58" stroke="#EF4444" strokeWidth="2" strokeDasharray="10 6" />
      <circle cx="130" cy="80" r="44" stroke="#F59E0B" strokeWidth="2.5" />
      <circle cx="130" cy="80" r="28" fill="#1B0E11" stroke="#38BDF8" strokeWidth="1.5" />
      <polyline
        points="16,80 65,80 82,42 98,118 114,58 130,80 146,35 162,122 178,66 194,80 244,80"
        stroke="#F59E0B"
        strokeWidth="2.4"
      />
      <circle cx="130" cy="80" r="6" fill="#38BDF8" />
    </svg>
  );
}

export function PixelLifeboat({ boarded = false, className = 'w-32 h-24 mx-auto' }) {
  const hull = boarded ? '#10B981' : '#475569';
  const trim = boarded ? '#EAB308' : '#334155';
  const sail = boarded ? '#F8FAFC' : '#1E293B';
  const wave = boarded ? '#38BDF8' : '#1E293B';

  return (
    <svg className={className} viewBox="0 0 32 24" shapeRendering="crispEdges">
      {/* Mast & Pixel Flag */}
      <rect x="15" y="2" width="2" height="12" fill={trim} />
      <rect x="17" y="2" width="5" height="3" fill={boarded ? '#F97316' : '#334155'} />
      {/* Pixel Sail */}
      <rect x="9" y="5" width="6" height="2" fill={sail} />
      <rect x="7" y="7" width="8" height="3" fill={sail} />
      <rect x="6" y="10" width="9" height="3" fill={sail} />
      {/* Cabin / Lifeboat Canopy */}
      <rect x="17" y="9" width="6" height="4" fill={trim} />
      <rect x="19" y="10" width="2" height="2" fill={boarded ? '#38BDF8' : '#0F172A'} />
      {/* Pixel Hull */}
      <rect x="3" y="14" width="26" height="2" fill={hull} />
      <rect x="5" y="16" width="22" height="2" fill={hull} />
      <rect x="7" y="18" width="18" height="2" fill={trim} />
      {/* Retro Pixel Water */}
      <rect x="1" y="20" width="4" height="2" fill={wave} />
      <rect x="7" y="20" width="6" height="2" fill={wave} />
      <rect x="15" y="20" width="6" height="2" fill={wave} />
      <rect x="23" y="20" width="8" height="2" fill={wave} />
      <rect x="4" y="22" width="5" height="1" fill={wave} />
      <rect x="13" y="22" width="7" height="1" fill={wave} />
      <rect x="24" y="22" width="5" height="1" fill={wave} />
    </svg>
  );
}

export function UltronHeadEmblem({ className = 'w-28 h-28 mx-auto' }) {
  return (
    <svg className={className} viewBox="0 0 120 130" fill="none" strokeWidth="2">
      <polygon points="60,8 98,28 104,76 82,118 60,124 38,118 16,76 22,28" fill="#141418" stroke="#94A3B8" />
      <polygon points="60,18 88,34 92,72 74,106 60,110 46,106 28,72 32,34" fill="#0B0B0F" stroke="#EF4444" strokeWidth="1.5" />
      {/* Glowing Crimson Eyes */}
      <polygon points="34,50 53,58 37,63" fill="#EF4444" />
      <polygon points="86,50 67,58 83,63" fill="#EF4444" />
      {/* Crimson Reactor Core & Jaw Grille */}
      <circle cx="60" cy="40" r="4" fill="#EF4444" />
      <polygon points="44,78 76,78 70,100 50,100" fill="#1B0E11" stroke="#EF4444" strokeWidth="1.5" />
      <line x1="50" y1="78" x2="50" y2="100" stroke="#EF4444" strokeWidth="2" />
      <line x1="60" y1="78" x2="60" y2="100" stroke="#EF4444" strokeWidth="2" />
      <line x1="70" y1="78" x2="70" y2="100" stroke="#EF4444" strokeWidth="2" />
    </svg>
  );
}
