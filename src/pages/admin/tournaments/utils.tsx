import { formatDistanceToNow, isPast } from 'date-fns';
import { Calendar, Flame, CheckCircle2, Lock, XCircle } from 'lucide-react';
import { type FraudRiskLevel, type HealthIndicator, type Participant, type Tournament, type TournamentDispute, type TournamentHealth, type TournamentHealthStatus, type TournamentMatch, type TournamentStatus } from './types';

export function calculateTournamentHealth(
  tournament: Tournament,
  participants: Participant[],
  disputes: TournamentDispute[],
  matches: TournamentMatch[]
): TournamentHealth {
  const totalParticipants = tournament.max_players;
  const registered = participants.length;
  const checkedIn = participants.filter(p => p.checked_in).length;
  const fillRate = totalParticipants > 0 ? (registered / totalParticipants) * 100 : 0;
  const checkInRate = registered > 0 ? (checkedIn / registered) * 100 : 0;
  
  // Calculate dispute metrics
  const activeDisputes = disputes.filter(d => d.status === 'open' || d.status === 'under_review').length;
  const disputeRate = registered > 0 ? (disputes.length / registered) * 100 : 0;
  
  // Calculate match completion rate
  const totalMatches = matches.length;
  const completedMatches = matches.filter(m => m.status === 'completed').length;
  const completionRate = totalMatches > 0 ? (completedMatches / totalMatches) * 100 : 100;
  
  // Detect no-shows (registered but not checked in after tournament starts)
  const noShows = tournament.status === 'ongoing' || tournament.status === 'completed'
    ? registered - checkedIn
    : 0;
  const noShowRate = registered > 0 ? (noShows / registered) * 100 : 0;
  
  // Fraud risk assessment
  let fraudRisk: FraudRiskLevel = 'none' as FraudRiskLevel;
  const fraudFactors: string[] = [];
  
  if (disputeRate > 20) {
    fraudRisk = 'high';
    fraudFactors.push('High dispute rate');
  } else if (disputeRate > 10) {
    fraudRisk = 'medium';
    fraudFactors.push('Elevated disputes');
  }
  
  if (noShowRate > 30) {
    fraudRisk = fraudRisk === 'high' ? 'high' : 'medium';
    fraudFactors.push('High no-show rate');
  }
  
  // Determine overall health status
  let status: TournamentHealthStatus = 'healthy';
  
  if (activeDisputes > 5 || fraudRisk === 'high' || completionRate < 50) {
    status = 'critical';
  } else if (activeDisputes > 2 || fraudRisk === 'medium' || fillRate < 30 || noShowRate > 20) {
    status = 'warning';
  }
  
  // Build health indicators
  const indicators: HealthIndicator[] = [
    {
      type: 'participation',
      status: fillRate >= 70 ? 'good' : fillRate >= 40 ? 'warning' : 'critical',
      message: `${Math.round(fillRate)}% fill rate (${registered}/${totalParticipants})`,
      value: fillRate,
    },
    {
      type: 'engagement',
      status: checkInRate >= 80 ? 'good' : checkInRate >= 50 ? 'warning' : 'critical',
      message: `${Math.round(checkInRate)}% check-in rate`,
      value: checkInRate,
    },
    {
      type: 'disputes',
      status: activeDisputes === 0 ? 'good' : activeDisputes <= 2 ? 'warning' : 'critical',
      message: `${activeDisputes} active dispute${activeDisputes !== 1 ? 's' : ''}`,
      value: activeDisputes,
    },
    {
      type: 'fraud',
      status: fraudRisk === 'none' ? 'good' : fraudRisk === 'low' ? 'warning' : 'critical',
      message: fraudFactors.length > 0 ? fraudFactors.join(', ') : 'No fraud signals',
      value: fraudRisk === 'high' ? 3 : fraudRisk === 'medium' ? 2 : fraudRisk === 'low' ? 1 : 0,
    },
    {
      type: 'timing',
      status: tournament.status === 'ongoing' ? 'good' : isPast(new Date(tournament.date)) && tournament.status === 'upcoming' ? 'critical' : 'good',
      message: tournament.status === 'upcoming' 
        ? `Starts ${formatDistanceToNow(new Date(tournament.date), { addSuffix: true })}`
        : tournament.status === 'ongoing'
        ? 'Tournament in progress'
        : `Ended ${formatDistanceToNow(new Date(tournament.date), { addSuffix: true })}`,
      value: 0,
    },
  ];
  
  return {
    tournament_id: tournament.id,
    status,
    participant_fill_rate: fillRate,
    check_in_rate: checkInRate,
    dispute_count: activeDisputes,
    pending_reports: disputes.filter(d => d.status === 'open').length,
    fraud_risk: fraudRisk,
    last_assessed: new Date().toISOString(),
    indicators,
  };
}

export function getHealthColor(status: TournamentHealthStatus): string {
  switch (status) {
    case 'healthy': return 'text-green-500 bg-green-500/10 border-green-500/30';
    case 'warning': return 'text-yellow-500 bg-yellow-500/10 border-yellow-500/30';
    case 'critical': return 'text-red-500 bg-red-500/10 border-red-500/30';
    case 'suspended': return 'text-muted-foreground bg-slate-500/10 border-slate-500/30';
    default: return 'text-muted-foreground bg-slate-500/10 border-slate-500/30';
  }
}

export function getFraudRiskColor(risk: FraudRiskLevel): string {
  switch (risk) {
    case 'high': return 'text-red-500';
    case 'medium': return 'text-orange-500';
    case 'low': return 'text-yellow-500';
    default: return 'text-green-500';
  }
}

export function getStatusIcon(status: TournamentStatus) {
  switch (status) {
    case 'ongoing': return Flame;
    case 'upcoming': return Calendar;
    case 'completed': return CheckCircle2;
    case 'cancelled': return XCircle;
    case 'locked': return Lock;
    default: return Calendar;
  }
}

export function getStatusColor(status: TournamentStatus): string {
  switch (status) {
    case 'ongoing': return 'bg-red-500/20 text-red-400 border-red-500/40 animate-pulse';
    case 'upcoming': return 'bg-cyan-500/20 text-cyan-400 border-cyan-500/40';
    case 'completed': return 'bg-green-500/20 text-green-400 border-green-500/40';
    case 'cancelled': return 'bg-slate-500/20 text-muted-foreground border-slate-500/40';
    case 'locked': return 'bg-purple-500/20 text-purple-400 border-purple-500/40';
    default: return 'bg-slate-500/20 text-muted-foreground border-slate-500/40';
  }
}

// ═══════════════════════════════════════════════════════════════════════════════
// UI COMPONENTS
// ═══════════════════════════════════════════════════════════════════════════════

