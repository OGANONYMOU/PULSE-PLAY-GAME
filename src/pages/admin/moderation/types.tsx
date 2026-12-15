import { Shield, MessageSquare, FileText, Video, User } from 'lucide-react';
import type { Report, ReportStatus, ReportPriority, ReportReason, ToxicityAnalysis } from '@/types/admin';

export type ContentType = 'post' | 'clip' | 'comment' | 'user' | 'tournament';

export type QueueType = 'all' | 'pending' | 'urgent' | 'ai_flagged' | 'repeat_offender' | 'resolved';

export type ExtendedReport = Report & {
  content_preview?: string;
  content_author?: {
    id: string;
    username: string;
    avatar_url: string | null;
    gamercred: number;
    risk_level: 'low' | 'medium' | 'high' | 'critical';
  };
  toxicity_analysis?: ToxicityAnalysis;
  prior_reports_count?: number;
  is_repeat_offender?: boolean;
};

export type ModerationFilters = {
  queue: QueueType;
  contentType: ContentType | 'all';
  reason: ReportReason | 'all';
  priority: ReportPriority | 'all';
  assignedToMe: boolean;
  aiAssisted: boolean | null;
  dateRange: 'all' | 'today' | 'week' | 'month';
};

export type ModerationStats = {
  totalPending: number;
  urgentCount: number;
  aiFlaggedCount: number;
  repeatOffenderCount: number;
  resolvedToday: number;
  avgResolutionTime: number;
  accuracy: number;
};

// ═══════════════════════════════════════════════════════════════════════════════
// CONSTANTS & HELPERS
// ═══════════════════════════════════════════════════════════════════════════════

export const CONTENT_ICONS: Record<ContentType, React.ElementType> = {
  post: FileText,
  clip: Video,
  comment: MessageSquare,
  user: User,
  tournament: Shield,
};

export const REASON_LABELS: Record<ReportReason, { label: string; severity: 'low' | 'medium' | 'high' | 'critical' }> = {
  harassment: { label: 'Harassment', severity: 'high' },
  hate_speech: { label: 'Hate Speech', severity: 'critical' },
  spam: { label: 'Spam', severity: 'low' },
  inappropriate_content: { label: 'Inappropriate', severity: 'medium' },
  cheating: { label: 'Cheating', severity: 'high' },
  impersonation: { label: 'Impersonation', severity: 'medium' },
  scam: { label: 'Scam/Fraud', severity: 'high' },
  other: { label: 'Other', severity: 'low' },
};

export const PRIORITY_COLORS: Record<ReportPriority, string> = {
  low: 'bg-slate-500/20 text-muted-foreground border-slate-500/30',
  medium: 'bg-blue-500/20 text-blue-400 border-blue-500/30',
  high: 'bg-orange-500/20 text-orange-400 border-orange-500/30',
  urgent: 'bg-red-500/20 text-red-400 border-red-500/30 animate-pulse',
};

export const STATUS_COLORS: Record<ReportStatus, string> = {
  pending: 'bg-yellow-500/20 text-yellow-400 border-yellow-500/30',
  under_review: 'bg-blue-500/20 text-blue-400 border-blue-500/30',
  resolved: 'bg-green-500/20 text-green-400 border-green-500/30',
  dismissed: 'bg-slate-500/20 text-muted-foreground border-slate-500/30',
};

export function getSeverityFromToxicity(score: number): 'none' | 'low' | 'medium' | 'high' | 'severe' {
  if (score >= 80) return 'severe';
  if (score >= 60) return 'high';
  if (score >= 40) return 'medium';
  if (score >= 20) return 'low';
  return 'none';
}

export function getSeverityColor(severity: string): string {
  switch (severity) {
    case 'severe': return 'text-red-500';
    case 'high': return 'text-orange-500';
    case 'medium': return 'text-yellow-500';
    case 'low': return 'text-blue-500';
    default: return 'text-green-500';
  }
}


// ═══════════════════════════════════════════════════════════════════════════════
// UI COMPONENTS
// ═══════════════════════════════════════════════════════════════════════════════

