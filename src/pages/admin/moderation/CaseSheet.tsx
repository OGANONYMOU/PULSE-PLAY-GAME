import { useState } from 'react';
import { formatDistanceToNow } from 'date-fns';
import { ShieldAlert, ShieldCheck, AlertTriangle, AlertOctagon, CheckCircle2, XCircle, FileText, User, Ban, VolumeX, ExternalLink, Bot, Gavel, Trash2 } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { Avatar, AvatarFallback, AvatarImage } from '@/components/ui/avatar';
import { Sheet, SheetContent, SheetHeader, SheetTitle, SheetDescription } from '@/components/ui/sheet';
import { Textarea } from '@/components/ui/textarea';
import { Progress } from '@/components/ui/progress';
import { cn } from '@/lib/utils';
import type { ToxicityAnalysis } from '@/types/admin';
import { CONTENT_ICONS, PRIORITY_COLORS, REASON_LABELS, STATUS_COLORS, getSeverityColor, getSeverityFromToxicity, type ContentType, type ExtendedReport } from './types';

export function AIAnalysisPanel({ analysis }: { analysis?: ToxicityAnalysis }) {
  if (!analysis) return null;

  const severity = getSeverityFromToxicity(analysis.toxicity_score);
  const Icon = severity === 'severe' ? AlertOctagon : severity === 'high' ? AlertTriangle : Bot;

  return (
    <div className={cn(
      "p-4 rounded-lg border",
      severity === 'severe' ? 'bg-red-500/10 border-red-500/30' :
      severity === 'high' ? 'bg-orange-500/10 border-orange-500/30' :
      severity === 'medium' ? 'bg-yellow-500/10 border-yellow-500/30' :
      'bg-blue-500/10 border-blue-500/30'
    )}>
      <div className="flex items-center gap-2 mb-3">
        <Icon className={cn("w-5 h-5", getSeverityColor(severity))} />
        <h4 className="font-medium text-white">AI Analysis</h4>
        <Badge variant="outline" className="text-[11px] border-border">
          {analysis.ai_confidence * 100}% confidence
        </Badge>
      </div>

      <div className="space-y-3">
        {/* Toxicity Score */}
        <div>
          <div className="flex justify-between text-xs mb-1">
            <span className="text-muted-foreground">Toxicity Score</span>
            <span className={getSeverityColor(severity)}>{analysis.toxicity_score}/100</span>
          </div>
          <Progress value={analysis.toxicity_score} className="h-2" />
        </div>

        {/* Categories */}
        {analysis.categories && analysis.categories.length > 0 && (
          <div className="flex flex-wrap gap-1">
            {analysis.categories.map((cat, i) => (
              <Badge
                key={i}
                variant="outline"
                className={cn(
                  "text-[11px]",
                  cat.score > 50 ? 'border-red-500/30 text-red-400' :
                  cat.score > 25 ? 'border-orange-500/30 text-orange-400' :
                  'border-border text-muted-foreground'
                )}
              >
                {cat.name}: {cat.score}%
              </Badge>
            ))}
          </div>
        )}

        {/* Flagged Words */}
        {analysis.flagged_words && analysis.flagged_words.length > 0 && (
          <div className="pt-2 border-t border-border">
            <p className="text-xs text-muted-foreground mb-1">Flagged Terms</p>
            <div className="flex flex-wrap gap-1">
              {analysis.flagged_words.map((word, i) => (
                <Badge key={i} className="text-[11px] bg-red-500/20 text-red-400">
                  {word}
                </Badge>
              ))}
            </div>
          </div>
        )}

        <p className="text-xs text-muted-foreground">
          This is an automated assessment. Always review content manually before taking action.
        </p>
      </div>
    </div>
  );
}

export function ModerationCaseSheet({
  report,
  isOpen,
  onClose,
  onAction,
  canModerate,
}: {
  report: ExtendedReport | null;
  isOpen: boolean;
  onClose: () => void;
  onAction: (action: string, data?: object) => void;
  canModerate: boolean;
}) {
  const [moderatorNote, setModeratorNote] = useState('');
  const [selectedAction, setSelectedAction] = useState<string>('');

  if (!report) return null;

  const ContentIcon = CONTENT_ICONS[report.type as ContentType] || FileText;
  const reasonConfig = REASON_LABELS[report.reason];

  const MODERATION_ACTIONS = [
    { id: 'dismiss', label: 'Dismiss Report', icon: XCircle, color: 'text-muted-foreground', bg: 'bg-slate-500/10' },
    { id: 'warn', label: 'Warn User', icon: AlertTriangle, color: 'text-yellow-400', bg: 'bg-yellow-500/10' },
    { id: 'mute', label: 'Mute User (24h)', icon: VolumeX, color: 'text-orange-400', bg: 'bg-orange-500/10' },
    { id: 'delete_content', label: 'Delete Content', icon: Trash2, color: 'text-red-400', bg: 'bg-red-500/10' },
    { id: 'ban', label: 'Ban User', icon: Ban, color: 'text-red-500', bg: 'bg-red-500/20' },
    { id: 'escalate', label: 'Escalate to Admin', icon: ShieldAlert, color: 'text-purple-400', bg: 'bg-purple-500/10' },
  ];

  return (
    <Sheet open={isOpen} onOpenChange={onClose}>
      <SheetContent className="w-full sm:max-w-xl bg-card border-border overflow-y-auto">
        <SheetHeader className="pb-4 border-b border-border">
          <div className="flex items-start justify-between gap-4">
            <div className="flex items-center gap-3">
              <div className={cn(
                "w-10 h-10 rounded-lg flex items-center justify-center",
                STATUS_COLORS[report.status].split(' ')[0]
              )}>
                <ContentIcon className="w-5 h-5" />
              </div>
              <div>
                <SheetTitle className="font-orbitron text-lg text-white">
                  {report.type} Report
                </SheetTitle>
                <SheetDescription className="text-muted-foreground">
                  Reported {formatDistanceToNow(new Date(report.created_at), { addSuffix: true })}
                </SheetDescription>
              </div>
            </div>
            <Badge className={cn("border", PRIORITY_COLORS[report.priority])}>
              {report.priority}
            </Badge>
          </div>

          {/* Quick Info Row */}
          <div className="flex flex-wrap gap-2 mt-4">
            <Badge className={cn("border", STATUS_COLORS[report.status])}>
              {report.status.replace('_', ' ')}
            </Badge>
            {reasonConfig && (
              <Badge
                className={cn(
                  "border",
                  reasonConfig.severity === 'critical' ? 'bg-red-500/20 text-red-400' :
                  reasonConfig.severity === 'high' ? 'bg-orange-500/20 text-orange-400' :
                  reasonConfig.severity === 'medium' ? 'bg-yellow-500/20 text-yellow-400' :
                  'bg-slate-500/20 text-muted-foreground'
                )}
              >
                {reasonConfig.label}
              </Badge>
            )}
            {report.is_repeat_offender && (
              <Badge className="bg-red-500/20 text-red-400 border-red-500/30">
                <AlertTriangle className="w-3 h-3 mr-1" />
                Repeat Offender
              </Badge>
            )}
          </div>
        </SheetHeader>

        <div className="space-y-6 py-4">
          {/* Reporter Info */}
          <div className="p-4 rounded-lg bg-card border border-border">
            <h4 className="text-sm font-medium text-white mb-3">Reporter</h4>
            <div className="flex items-center gap-3">
              <Avatar className="w-10 h-10">
                <AvatarImage src={report.reporter?.avatar_url || ''} alt="" />
                <AvatarFallback className="bg-primary text-white">
                  {report.reporter?.username?.[0]?.toUpperCase() || '?'}
                </AvatarFallback>
              </Avatar>
              <div>
                <p className="text-sm font-medium text-white">@{report.reporter?.username || 'Unknown'}</p>
                <p className="text-xs text-muted-foreground">
                  Risk Level: <span className={cn(
                    report.reporter?.risk_level === 'critical' ? 'text-red-400' :
                    report.reporter?.risk_level === 'high' ? 'text-orange-400' :
                    report.reporter?.risk_level === 'medium' ? 'text-yellow-400' :
                    'text-green-400'
                  )}>{report.reporter?.risk_level || 'unknown'}</span>
                </p>
              </div>
            </div>
          </div>

          {/* Content Preview */}
          <div className="p-4 rounded-lg bg-card border border-border">
            <div className="flex items-center justify-between mb-3">
              <h4 className="text-sm font-medium text-white">Reported Content</h4>
              {report.content_author && (
                <div className="flex items-center gap-2">
                  <Avatar className="w-6 h-6">
                    <AvatarImage src={report.content_author.avatar_url || ''} alt="" />
                    <AvatarFallback className="text-[11px] bg-accent">
                      {report.content_author.username[0]?.toUpperCase()}
                    </AvatarFallback>
                  </Avatar>
                  <span className="text-xs text-muted-foreground">@{report.content_author.username}</span>
                </div>
              )}
            </div>

            {report.content_preview ? (
              <div className="p-3 rounded bg-card border border-border">
                <p className="text-sm text-foreground/85 whitespace-pre-wrap">{report.content_preview}</p>
              </div>
            ) : (
              <p className="text-sm text-muted-foreground italic">Content preview not available</p>
            )}

            <div className="flex gap-2 mt-3">
              <Button
                size="sm"
                variant="outline"
                onClick={() => onAction('view_content')}
                className="border-border text-muted-foreground"
              >
                <ExternalLink className="w-3 h-3 mr-1" />
                View Content
              </Button>
              <Button
                size="sm"
                variant="outline"
                onClick={() => onAction('view_author_history')}
                className="border-border text-muted-foreground"
              >
                <User className="w-3 h-3 mr-1" />
                Author History
              </Button>
            </div>
          </div>

          {/* AI Analysis */}
          <AIAnalysisPanel analysis={report.toxicity_analysis} />

          {/* Description */}
          <div className="p-4 rounded-lg bg-card border border-border">
            <h4 className="text-sm font-medium text-white mb-2">Report Description</h4>
            <p className="text-sm text-muted-foreground">{report.description || 'No additional description provided'}</p>
          </div>

          {/* Prior Reports */}
          {report.prior_reports_count && report.prior_reports_count > 0 && (
            <div className="p-4 rounded-lg bg-red-500/5 border border-red-500/20">
              <div className="flex items-center gap-2 mb-2">
                <AlertTriangle className="w-4 h-4 text-red-400" />
                <h4 className="text-sm font-medium text-red-400">Prior Reports</h4>
              </div>
              <p className="text-sm text-muted-foreground">
                This {report.type} has <strong>{report.prior_reports_count}</strong> previous reports.
              </p>
            </div>
          )}

          {/* Moderation Actions */}
          {canModerate && report.status !== 'resolved' && report.status !== 'dismissed' && (
            <div className="space-y-4">
              <h4 className="text-sm font-medium text-white flex items-center gap-2">
                <Gavel className="w-4 h-4 text-cyan-400" />
                Moderation Actions
              </h4>

              <div className="grid grid-cols-2 gap-2">
                {MODERATION_ACTIONS.map((action) => (
                  <button
                    key={action.id}
                    onClick={() => setSelectedAction(action.id)}
                    className={cn(
                      "flex items-center gap-2 p-3 rounded-lg border text-left transition-all",
                      selectedAction === action.id
                        ? `${action.bg} ${action.color} border-current`
                        : 'bg-card border-border text-muted-foreground hover:border-border'
                    )}
                  >
                    <action.icon className="w-4 h-4" />
                    <span className="text-sm font-medium">{action.label}</span>
                  </button>
                ))}
              </div>

              {/* Moderator Note */}
              <div className="space-y-2">
                <label className="text-sm text-muted-foreground">Moderator Note (Optional)</label>
                <Textarea
                  value={moderatorNote}
                  onChange={(e) => setModeratorNote(e.target.value)}
                  placeholder="Add notes about your decision..."
                  className="bg-card border-border min-h-[80px]"
                />
              </div>

              {/* Submit Button */}
              <Button
                className="w-full bg-primary hover:opacity-90"
                disabled={!selectedAction}
                onClick={() => {
                  onAction(selectedAction, { note: moderatorNote });
                  setModeratorNote('');
                  setSelectedAction('');
                }}
              >
                <ShieldCheck className="w-4 h-4 mr-2" />
                Submit Decision
              </Button>
            </div>
          )}

          {/* Resolution Info */}
          {report.resolution && (
            <div className="p-4 rounded-lg bg-green-500/10 border border-green-500/30">
              <h4 className="text-sm font-medium text-green-400 mb-2 flex items-center gap-2">
                <CheckCircle2 className="w-4 h-4" />
                Resolution
              </h4>
              <p className="text-sm text-foreground/85">{report.resolution.reason}</p>
              <p className="text-xs text-muted-foreground mt-2">
                Resolved by {report.resolution.moderator_name} • {' '}
                {formatDistanceToNow(new Date(report.resolution.created_at), { addSuffix: true })}
              </p>
            </div>
          )}
        </div>
      </SheetContent>
    </Sheet>
  );
}

// ═══════════════════════════════════════════════════════════════════════════════
// MAIN COMPONENT
// ═══════════════════════════════════════════════════════════════════════════════

