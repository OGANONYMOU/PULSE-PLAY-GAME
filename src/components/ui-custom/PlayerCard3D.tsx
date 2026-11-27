import React, { useRef, useState } from 'react';
import { Shield, Trophy, Swords, Zap, Crown } from 'lucide-react';
import { Avatar, AvatarFallback, AvatarImage } from '@/components/ui/avatar';
import { cn } from '@/lib/utils';

export interface PlayerCard3DProps {
  username: string;
  avatarUrl?: string | null;
  gamerCred: number;
  level?: number;
  winRate?: number;
  matchesPlayed?: number;
  wins?: number;
  region?: string | null;
  verified?: boolean;
  compact?: boolean;
  className?: string;
}

function getTierMeta(cred: number) {
  if (cred >= 1500) return { label: 'APEX',     border: 'border-amber-400/50',  accent: 'text-amber-300',  badge: 'bg-amber-500/20 text-amber-300 border-amber-400/40',  sheen: 'rgba(251,191,36,0.22)' };
  if (cred >= 1200) return { label: 'ELITE',    border: 'border-sky-400/50',    accent: 'text-sky-300',    badge: 'bg-sky-500/20 text-sky-300 border-sky-400/40',        sheen: 'rgba(56,189,248,0.22)' };
  if (cred >= 900)  return { label: 'VERIFIED', border: 'border-primary/50',    accent: 'text-primary',    badge: 'bg-primary/20 text-sky-300 border-primary/40',        sheen: 'rgba(0,113,227,0.24)' };
  return               { label: 'CONTENDER', border: 'border-border',        accent: 'text-white/80',   badge: 'bg-white/10 text-white/75 border-border',             sheen: 'rgba(255,255,255,0.14)' };
}

/**
 * Total Showdown-inspired 3D Holographic GamerCred Player Card.
 * Uses pure GPU-composited CSS 3D transforms + radial specular sheen (0 KB WebGL, 60fps on mobile).
 */
export function PlayerCard3D({
  username,
  avatarUrl,
  gamerCred,
  level = 1,
  winRate = 0,
  matchesPlayed = 0,
  wins = 0,
  region,
  verified,
  compact = false,
  className,
}: PlayerCard3DProps) {
  const cardRef = useRef<HTMLDivElement>(null);
  const [tilt, setTilt] = useState({ rx: 0, ry: 0, gx: 50, gy: 50, active: false });
  const tier = getTierMeta(gamerCred);
  const ovr = Math.min(99, Math.max(60, Math.round(60 + (gamerCred / 1600) * 39)));

  const onMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    const el = cardRef.current;
    if (!el) return;
    const r = el.getBoundingClientRect();
    const px = (e.clientX - r.left) / r.width;
    const py = (e.clientY - r.top) / r.height;
    setTilt({
      rx: (0.5 - py) * 14,
      ry: (px - 0.5) * 16,
      gx: Math.round(px * 100),
      gy: Math.round(py * 100),
      active: true,
    });
  };

  const onLeave = () => setTilt({ rx: 0, ry: 0, gx: 50, gy: 50, active: false });

  return (
    <div style={{ perspective: '1000px' }} className={cn('inline-block w-full', compact ? 'max-w-[240px]' : 'max-w-[290px]', className)}>
      <div
        ref={cardRef}
        onPointerMove={onMove}
        onPointerLeave={onLeave}
        style={{
          transform: `rotateX(${tilt.rx}deg) rotateY(${tilt.ry}deg)`,
          transition: tilt.active ? 'transform 80ms ease-out' : 'transform 380ms cubic-bezier(0.22, 1, 0.36, 1)',
          transformStyle: 'preserve-3d',
        }}
        className={cn(
          'relative rounded-2xl border bg-gradient-to-b from-[#161b26] via-[#10131c] to-[#0b0d14] overflow-hidden shadow-float select-none',
          tier.border,
          compact ? 'p-4' : 'p-5',
        )}
      >
        {/* Dynamic holographic specular sheen */}
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-0 transition-opacity duration-300"
          style={{
            opacity: tilt.active ? 1 : 0.35,
            background: `radial-gradient(circle at ${tilt.gx}% ${tilt.gy}%, ${tier.sheen}, transparent 60%)`,
          }}
        />

        {/* Subtle diagonal esports stripe pattern */}
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-0 opacity-[0.04]"
          style={{
            backgroundImage: 'repeating-linear-gradient(135deg, #ffffff 0px, #ffffff 1px, transparent 1px, transparent 14px)',
          }}
        />

        <div className="relative z-10">
          {/* Top row: OVR rating + Tier badge */}
          <div className="flex items-start justify-between mb-3">
            <div>
              <div className={cn('font-orbitron font-bold leading-none tabular-nums', compact ? 'text-3xl' : 'text-4xl', tier.accent)}>
                {ovr}
              </div>
              <div className="text-[11px] uppercase tracking-wider text-white/60 font-semibold mt-0.5">
                OVR · LV {level}
              </div>
            </div>
            <div className="flex flex-col items-end gap-1">
              <span className={cn('inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-bold border tracking-wide', tier.badge)}>
                <Crown className="w-3 h-3" />
                {tier.label}
              </span>
              {region && (
                <span className="text-[11px] text-white/60 font-mono uppercase">{region}</span>
              )}
            </div>
          </div>

          {/* Center avatar + identity */}
          <div className="flex flex-col items-center text-center my-3">
            <Avatar className={cn('border-2 shadow-lg mb-2.5', tier.border, compact ? 'w-14 h-14' : 'w-16 h-16')}>
              <AvatarImage src={avatarUrl ?? undefined} alt={username} />
              <AvatarFallback className="bg-primary text-white font-bold text-lg">
                {username[0]?.toUpperCase() ?? 'P'}
              </AvatarFallback>
            </Avatar>
            <div className="flex items-center gap-1.5 max-w-full">
              <span className="font-semibold text-white text-base truncate">@{username}</span>
              {verified && <Shield className="w-3.5 h-3.5 text-sky-400 flex-shrink-0" aria-label="Verified player" />}
            </div>
            <div className="inline-flex items-center gap-1 text-xs text-white/65 mt-0.5 tabular-nums">
              <Zap className="w-3 h-3 text-amber-400" />
              {gamerCred.toLocaleString()} GamerCred
            </div>
          </div>

          {/* Bottom stat strip */}
          <div className="grid grid-cols-3 gap-1.5 pt-3 mt-3 border-t border-white/10 text-center">
            <div className="rounded-lg bg-white/[0.04] py-1.5 px-1">
              <div className="text-xs font-bold text-white tabular-nums">{winRate}%</div>
              <div className="text-[11px] text-white/55">Win</div>
            </div>
            <div className="rounded-lg bg-white/[0.04] py-1.5 px-1">
              <div className="text-xs font-bold text-white tabular-nums flex items-center justify-center gap-0.5">
                <Trophy className="w-3 h-3 text-amber-400" />{wins}
              </div>
              <div className="text-[11px] text-white/55">Wins</div>
            </div>
            <div className="rounded-lg bg-white/[0.04] py-1.5 px-1">
              <div className="text-xs font-bold text-white tabular-nums flex items-center justify-center gap-0.5">
                <Swords className="w-3 h-3 text-sky-400" />{matchesPlayed}
              </div>
              <div className="text-[11px] text-white/55">Played</div>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
