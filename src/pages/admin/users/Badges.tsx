import { Shield, AlertTriangle, CheckCircle2, AlertOctagon, Skull, Star } from 'lucide-react';
import { Avatar, AvatarFallback, AvatarImage } from '@/components/ui/avatar';
import { cn } from '@/lib/utils';
import { getRiskColor, getTrustScoreColor, type ExtendedUser, type Role, type UserRiskProfile } from './types';

export function RolePill({ role }: { role: Role }) {
  const cls = role === 'ADMIN' || role === 'SUPER_ADMIN'
    ? 'bg-red-500/20 text-red-400 border-red-500/30'
    : role === 'MODERATOR'
      ? 'bg-yellow-500/20 text-yellow-400 border-yellow-500/30'
      : 'bg-cyan-500/20 text-cyan-400 border-cyan-500/30';
  return <span className={`text-[11px] px-2 py-0.5 rounded-full border font-bold ${cls}`}>{role}</span>;
}

export function RiskBadge({ score, level }: { score: number; level: UserRiskProfile['level'] }) {
  return (
    <div className={cn(
      "inline-flex items-center gap-1.5 px-2 py-1 rounded-full border text-xs font-medium",
      getRiskColor(level)
    )}>
      {level === 'critical' && <Skull className="w-3 h-3" />}
      {level === 'high' && <AlertTriangle className="w-3 h-3" />}
      {level === 'medium' && <AlertOctagon className="w-3 h-3" />}
      {level === 'low' && <Shield className="w-3 h-3" />}
      Risk {score}
    </div>
  );
}

export function TrustScoreBadge({ score }: { score: number }) {
  return (
    <div className="flex items-center gap-2">
      <div className="flex items-center gap-1">
        {[1, 2, 3, 4, 5].map((star) => (
          <Star
            key={star}
            className={cn(
              "w-3 h-3",
              star <= Math.ceil(score / 20) ? getTrustScoreColor(score) : "text-muted-foreground"
            )}
            fill={star <= Math.ceil(score / 20) ? "currentColor" : "none"}
          />
        ))}
      </div>
      <span className={cn("text-xs font-medium", getTrustScoreColor(score))}>
        {score}/100
      </span>
    </div>
  );
}

export function UserAvatar({ user, size = 'md' }: { user: ExtendedUser; size?: 'sm' | 'md' | 'lg' | 'xl' }) {
  const sizes = {
    sm: 'w-8 h-8',
    md: 'w-10 h-10',
    lg: 'w-16 h-16',
    xl: 'w-24 h-24',
  };
  
  return (
    <div className="relative">
      <Avatar className={cn(sizes[size], "border-2", user.verified ? "border-cyan-500" : "border-border")}>
        <AvatarImage src={user.avatarUrl || ''} alt="" />
        <AvatarFallback className="bg-primary text-white font-bold">
          {user.username[0]?.toUpperCase()}
        </AvatarFallback>
      </Avatar>
      {user.verified && (
        <div className="absolute -bottom-1 -right-1 w-5 h-5 rounded-full bg-cyan-500 flex items-center justify-center">
          <CheckCircle2 className="w-3 h-3 text-white" />
        </div>
      )}
    </div>
  );
}

// ═══════════════════════════════════════════════════════════════════════════════
// FILTER PANEL
// ═══════════════════════════════════════════════════════════════════════════════

