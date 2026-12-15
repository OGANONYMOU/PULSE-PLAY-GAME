import { AlertOctagon, Activity, Shield, Users, Trophy, Flag, Eye, AlertCircle, ShieldAlert } from 'lucide-react';

export type IncidentType = 'report_spike' | 'dispute_spike' | 'suspicious_activity' |
  'failed_action' | 'moderation_backlog' | 'no_show_spike' | 'system_health' |
  'security_alert' | 'fraud_detected';

export type IncidentSeverity = 'low' | 'medium' | 'high' | 'critical';
export type IncidentStatus = 'new' | 'acknowledged' | 'investigating' | 'resolved' | 'escalated';

export interface Incident {
  id: string;
  type: IncidentType;
  severity: IncidentSeverity;
  status: IncidentStatus;
  title: string;
  description: string;
  affectedEntities: {
    type: 'user' | 'tournament' | 'match' | 'post' | 'system';
    id: string;
    name: string;
  }[];
  metrics: {
    label: string;
    value: number;
    change?: number;
    unit?: string;
  }[];
  createdAt: string;
  acknowledgedAt?: string;
  acknowledgedBy?: string;
  resolvedAt?: string;
  resolvedBy?: string;
  assignedTo?: string;
  notes: IncidentNote[];
  automatedResponse?: boolean;
  relatedIncidents?: string[];
}

export interface IncidentNote {
  id: string;
  authorId: string;
  authorName: string;
  content: string;
  createdAt: string;
  isSystemGenerated: boolean;
}

export interface IncidentStats {
  active: number;
  critical: number;
  high: number;
  acknowledged: number;
  resolvedToday: number;
  avgResolutionTime: number;
  topTypes: { type: string; count: number }[];
}

export interface RealTimeMetrics {
  activeUsers: number;
  reportsPerHour: number;
  tournamentsLive: number;
  systemHealth: number;
  moderationQueue: number;
  pendingDisputes: number;
}

// ═══════════════════════════════════════════════════════════════════════════════
// CONSTANTS
// ═══════════════════════════════════════════════════════════════════════════════

export const INCIDENT_TYPE_CONFIG: Record<IncidentType, { label: string; icon: React.ElementType; color: string }> = {
  report_spike: { label: 'Report Spike', icon: Flag, color: 'text-orange-400 bg-orange-500/10 border-orange-500/30' },
  dispute_spike: { label: 'Dispute Spike', icon: Trophy, color: 'text-red-400 bg-red-500/10 border-red-500/30' },
  suspicious_activity: { label: 'Suspicious Activity', icon: Eye, color: 'text-yellow-400 bg-yellow-500/10 border-yellow-500/30' },
  failed_action: { label: 'Failed Action', icon: AlertCircle, color: 'text-purple-400 bg-purple-500/10 border-purple-500/30' },
  moderation_backlog: { label: 'Moderation Backlog', icon: Shield, color: 'text-blue-400 bg-blue-500/10 border-blue-500/30' },
  no_show_spike: { label: 'No-Show Spike', icon: Users, color: 'text-pink-400 bg-pink-500/10 border-pink-500/30' },
  system_health: { label: 'System Health', icon: Activity, color: 'text-green-400 bg-green-500/10 border-green-500/30' },
  security_alert: { label: 'Security Alert', icon: ShieldAlert, color: 'text-red-500 bg-red-500/20 border-red-500/40' },
  fraud_detected: { label: 'Fraud Detected', icon: AlertOctagon, color: 'text-red-600 bg-red-500/20 border-red-500/40' },
};

export const SEVERITY_CONFIG: Record<IncidentSeverity, { label: string; color: string; pulse: boolean }> = {
  low: { label: 'Low', color: 'text-muted-foreground bg-slate-500/10 border-slate-500/30', pulse: false },
  medium: { label: 'Medium', color: 'text-blue-400 bg-blue-500/10 border-blue-500/30', pulse: false },
  high: { label: 'High', color: 'text-orange-400 bg-orange-500/10 border-orange-500/30', pulse: true },
  critical: { label: 'Critical', color: 'text-red-400 bg-red-500/20 border-red-500/40 animate-pulse', pulse: true },
};

export const STATUS_CONFIG: Record<IncidentStatus, { label: string; color: string }> = {
  new: { label: 'New', color: 'text-red-400 bg-red-500/10 border-red-500/30' },
  acknowledged: { label: 'Acknowledged', color: 'text-yellow-400 bg-yellow-500/10 border-yellow-500/30' },
  investigating: { label: 'Investigating', color: 'text-blue-400 bg-blue-500/10 border-blue-500/30' },
  resolved: { label: 'Resolved', color: 'text-green-400 bg-green-500/10 border-green-500/30' },
  escalated: { label: 'Escalated', color: 'text-purple-400 bg-purple-500/10 border-purple-500/30' },
};

// ═══════════════════════════════════════════════════════════════════════════════
// COMPONENTS
// ═══════════════════════════════════════════════════════════════════════════════

