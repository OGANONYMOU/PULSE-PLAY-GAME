import { Users, Clock, CheckCircle2, AlertTriangle, AlertOctagon, ShieldAlert, Lock, Activity, Flag } from 'lucide-react';
import { Badge } from '@/components/ui/badge';
import { cn } from '@/lib/utils';
import { type HealthIndicator, type TournamentHealth, type TournamentStatus } from './types';
import { getFraudRiskColor, getHealthColor, getStatusColor, getStatusIcon } from './utils';

export function StatusBadge({ status }: { status: TournamentStatus }) {
  // eslint-disable-next-line react-hooks/static-components
  const Icon = getStatusIcon(status);
  const labels: Record<TournamentStatus, string> = {
    ongoing: 'Live',
    upcoming: 'Upcoming',
    completed: 'Completed',
    cancelled: 'Cancelled',
    locked: 'Locked',
  };

  return (
    <Badge className={cn("border font-medium", getStatusColor(status))}>
      {/* eslint-disable-next-line react-hooks/static-components */}
      <Icon className="w-3 h-3 mr-1" />
      {labels[status]}
    </Badge>
  );
}

export function HealthBadge({ health }: { health: TournamentHealth }) {
  const icons = {
    healthy: CheckCircle2,
    warning: AlertTriangle,
    critical: AlertOctagon,
    suspended: Lock,
  };
  const Icon = icons[health.status];
  
  return (
    <div className={cn(
      "inline-flex items-center gap-1.5 px-2 py-1 rounded-full border text-xs font-medium",
      getHealthColor(health.status)
    )}>
      <Icon className="w-3 h-3" />
      {health.status === 'healthy' ? 'Healthy' : health.status === 'warning' ? 'Warning' : 'Critical'}
      {health.fraud_risk !== 'none' && (
        <span className={cn("ml-1", getFraudRiskColor(health.fraud_risk))}>
          • {health.fraud_risk} risk
        </span>
      )}
    </div>
  );
}

export function DisputeBadge({ count }: { count: number }) {
  if (count === 0) return null;
  
  return (
    <Badge className={cn(
      "border",
      count > 5 ? 'bg-red-500/20 text-red-400 border-red-500/30' :
      count > 2 ? 'bg-orange-500/20 text-orange-400 border-orange-500/30' :
      'bg-yellow-500/20 text-yellow-400 border-yellow-500/30'
    )}>
      <Flag className="w-3 h-3 mr-1" />
      {count} dispute{count !== 1 ? 's' : ''}
    </Badge>
  );
}

export function HealthIndicatorCard({ indicator }: { indicator: HealthIndicator }) {
  const statusColors = {
    good: 'text-green-500',
    warning: 'text-yellow-500',
    critical: 'text-red-500',
  };
  
  const icons = {
    participation: Users,
    engagement: Activity,
    disputes: Flag,
    fraud: ShieldAlert,
    timing: Clock,
  };
  const Icon = icons[indicator.type];
  
  return (
    <div className="flex items-start gap-2 p-3 rounded-lg bg-card border border-border">
      <Icon className={cn("w-4 h-4 mt-0.5", statusColors[indicator.status])} />
      <div className="flex-1 min-w-0">
        <p className="text-xs text-muted-foreground capitalize">{indicator.type}</p>
        <p className={cn("text-sm font-medium truncate", statusColors[indicator.status])}>
          {indicator.message}
        </p>
      </div>
    </div>
  );
}

// ═══════════════════════════════════════════════════════════════════════════════
// FILTER PANEL
// ═══════════════════════════════════════════════════════════════════════════════

