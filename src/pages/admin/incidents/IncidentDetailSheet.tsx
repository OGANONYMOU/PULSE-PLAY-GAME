import { useState } from 'react';
import { formatDistanceToNow, format } from 'date-fns';
import { AlertTriangle, CheckCircle2, Clock, Shield, MessageSquare, ExternalLink, Check, Zap, TrendingUp, TrendingDown } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { Avatar, AvatarFallback } from '@/components/ui/avatar';
import { Sheet, SheetContent, SheetHeader, SheetTitle, SheetDescription } from '@/components/ui/sheet';
import { Textarea } from '@/components/ui/textarea';
import { cn } from '@/lib/utils';
import { INCIDENT_TYPE_CONFIG, SEVERITY_CONFIG, STATUS_CONFIG, type Incident } from './types';

export function IncidentDetailSheet({
  incident,
  isOpen,
  onClose,
  onAction,
}: {
  incident: Incident | null;
  isOpen: boolean;
  onClose: () => void;
  onAction: (action: string, data?: object) => Promise<void>;
}) {
  const [newNote, setNewNote] = useState('');
  const [isProcessing, setIsProcessing] = useState(false);

  if (!incident) return null;

  const typeConfig = INCIDENT_TYPE_CONFIG[incident.type] ?? INCIDENT_TYPE_CONFIG.system_health;
  const severityConfig = SEVERITY_CONFIG[incident.severity] ?? SEVERITY_CONFIG.medium;
  const statusConfig = STATUS_CONFIG[incident.status] ?? STATUS_CONFIG.new;
  const TypeIcon = typeConfig.icon;

  const handleAction = async (action: string) => {
    setIsProcessing(true);
    try {
      await onAction(action, { note: newNote });
      if (action === 'add_note') {
        setNewNote('');
      }
    } finally {
      setIsProcessing(false);
    }
  };

  return (
    <Sheet open={isOpen} onOpenChange={onClose}>
      <SheetContent className="w-full sm:max-w-xl bg-card border-border overflow-y-auto">
        <SheetHeader className="pb-4 border-b border-border">
          <div className="flex items-center gap-3">
            <div className={cn("w-10 h-10 rounded-lg flex items-center justify-center", typeConfig.color)}>
              <TypeIcon className="w-5 h-5" />
            </div>
            <div>
              <SheetTitle className="text-white text-lg">{incident.title}</SheetTitle>
              <SheetDescription className="text-muted-foreground flex items-center gap-2">
                <span className={cn("inline-block w-2 h-2 rounded-full", incident.severity === 'critical' ? 'bg-red-500 animate-pulse' : 'bg-slate-500')} />
                Incident #{incident.id}
              </SheetDescription>
            </div>
          </div>
        </SheetHeader>

        <div className="space-y-6 py-6">
          {/* Status Badges */}
          <div className="flex flex-wrap gap-2">
            <Badge className={cn("border", severityConfig.color)}>
              {severityConfig.label} Severity
            </Badge>
            <Badge className={cn("border", statusConfig.color)}>
              {statusConfig.label}
            </Badge>
            {incident.automatedResponse && (
              <Badge variant="outline" className="border-cyan-500/30 text-cyan-400">
                <Zap className="w-3 h-3 mr-1" />
                Auto-Response
              </Badge>
            )}
          </div>

          {/* Timeline */}
          <div className="space-y-3">
            <h4 className="text-sm font-medium text-foreground/85">Timeline</h4>
            <div className="space-y-2 text-sm">
              <div className="flex items-center gap-2 text-muted-foreground">
                <Clock className="w-4 h-4 text-muted-foreground" />
                <span>Created {format(new Date(incident.createdAt), 'MMM d, yyyy HH:mm')}</span>
              </div>
              {incident.acknowledgedAt && (
                <div className="flex items-center gap-2 text-muted-foreground">
                  <Check className="w-4 h-4 text-yellow-500" />
                  <span>Acknowledged by {incident.acknowledgedBy} at {format(new Date(incident.acknowledgedAt), 'HH:mm')}</span>
                </div>
              )}
              {incident.resolvedAt && (
                <div className="flex items-center gap-2 text-muted-foreground">
                  <CheckCircle2 className="w-4 h-4 text-green-500" />
                  <span>Resolved by {incident.resolvedBy} at {format(new Date(incident.resolvedAt), 'HH:mm')}</span>
                </div>
              )}
            </div>
          </div>

          {/* Metrics */}
          {incident.metrics.length > 0 && (
            <div className="space-y-3">
              <h4 className="text-sm font-medium text-foreground/85">Metrics</h4>
              <div className="grid grid-cols-2 gap-3">
                {incident.metrics.map((metric, i) => (
                  <div key={i} className="p-3 rounded-lg bg-card border border-border">
                    <p className="text-lg font-semibold text-white">{metric.value}{metric.unit}</p>
                    <p className="text-xs text-muted-foreground">{metric.label}</p>
                    {metric.change !== undefined && metric.change !== 0 && (
                      <p className={cn(
                        "text-xs mt-1 flex items-center gap-1",
                        metric.change > 0 ? "text-red-400" : "text-green-400"
                      )}>
                        {metric.change > 0 ? <TrendingUp className="w-3 h-3" /> : <TrendingDown className="w-3 h-3" />}
                        {Math.abs(metric.change)}% vs baseline
                      </p>
                    )}
                  </div>
                ))}
              </div>
            </div>
          )}

          {/* Affected Entities */}
          <div className="space-y-3">
            <h4 className="text-sm font-medium text-foreground/85">Affected Entities</h4>
            <div className="space-y-2">
              {incident.affectedEntities.map((entity, i) => (
                <div key={i} className="flex items-center justify-between p-3 rounded-lg bg-card border border-border">
                  <div className="flex items-center gap-3">
                    <Badge variant="outline" className="text-[11px] border-border text-muted-foreground capitalize">
                      {entity.type}
                    </Badge>
                    <span className="text-sm text-foreground/85">{entity.name}</span>
                  </div>
                  <Button variant="ghost" size="sm" className="h-7 text-xs">
                    <ExternalLink className="w-3 h-3 mr-1" />
                    View
                  </Button>
                </div>
              ))}
            </div>
          </div>

          {/* Notes */}
          <div className="space-y-3">
            <h4 className="text-sm font-medium text-foreground/85">Notes</h4>
            <div className="space-y-3 max-h-60 overflow-y-auto">
              {incident.notes.map((note) => (
                <div key={note.id} className={cn(
                  "p-3 rounded-lg border",
                  note.isSystemGenerated
                    ? "bg-blue-500/5 border-blue-500/20"
                    : "bg-card border-border"
                )}>
                  <div className="flex items-center gap-2 mb-2">
                    <Avatar className="w-6 h-6">
                      <AvatarFallback className={cn(
                        "text-[11px]",
                        note.isSystemGenerated ? "bg-blue-500/20 text-blue-400" : "bg-accent text-foreground/85"
                      )}>
                        {note.isSystemGenerated ? 'S' : note.authorName[0]?.toUpperCase()}
                      </AvatarFallback>
                    </Avatar>
                    <span className="text-xs font-medium text-foreground/85">{note.authorName}</span>
                    <span className="text-xs text-muted-foreground">
                      {formatDistanceToNow(new Date(note.createdAt), { addSuffix: true })}
                    </span>
                  </div>
                  <p className="text-sm text-muted-foreground">{note.content}</p>
                </div>
              ))}
            </div>

            {/* Add Note */}
            <div className="space-y-2">
              <Textarea
                value={newNote}
                onChange={(e) => setNewNote(e.target.value)}
                placeholder="Add a note..."
                className="bg-card border-border text-foreground/85 placeholder:text-muted-foreground"
              />
              <Button
                onClick={() => handleAction('add_note')}
                disabled={!newNote.trim() || isProcessing}
                className="w-full"
              >
                <MessageSquare className="w-4 h-4 mr-2" />
                Add Note
              </Button>
            </div>
          </div>

          {/* Actions */}
          <div className="space-y-3 pt-4 border-t border-border">
            <h4 className="text-sm font-medium text-foreground/85">Actions</h4>
            <div className="grid grid-cols-2 gap-2">
              {incident.status === 'new' && (
                <Button
                  variant="outline"
                  onClick={() => handleAction('acknowledge')}
                  disabled={isProcessing}
                  className="border-yellow-500/30 text-yellow-400 hover:bg-yellow-500/10"
                >
                  <Check className="w-4 h-4 mr-2" />
                  Acknowledge
                </Button>
              )}
              {incident.status !== 'investigating' && incident.status !== 'resolved' && (
                <Button
                  variant="outline"
                  onClick={() => handleAction('investigate')}
                  disabled={isProcessing}
                  className="border-blue-500/30 text-blue-400 hover:bg-blue-500/10"
                >
                  <Shield className="w-4 h-4 mr-2" />
                  Start Investigation
                </Button>
              )}
              {incident.status !== 'resolved' && (
                <Button
                  variant="outline"
                  onClick={() => handleAction('resolve')}
                  disabled={isProcessing}
                  className="border-green-500/30 text-green-400 hover:bg-green-500/10"
                >
                  <CheckCircle2 className="w-4 h-4 mr-2" />
                  Resolve
                </Button>
              )}
              {incident.severity !== 'critical' && incident.status !== 'escalated' && (
                <Button
                  variant="outline"
                  onClick={() => handleAction('escalate')}
                  disabled={isProcessing}
                  className="border-purple-500/30 text-purple-400 hover:bg-purple-500/10"
                >
                  <AlertTriangle className="w-4 h-4 mr-2" />
                  Escalate
                </Button>
              )}
            </div>
          </div>
        </div>
      </SheetContent>
    </Sheet>
  );
}

// ═══════════════════════════════════════════════════════════════════════════════
// MAIN COMPONENT
// ═══════════════════════════════════════════════════════════════════════════════

