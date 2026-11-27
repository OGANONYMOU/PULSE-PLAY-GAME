import { useState } from 'react';
import { formatDistanceToNow, format } from 'date-fns';
import { Trophy, Users, Calendar, CheckCircle2, ShieldAlert, ExternalLink, Lock, Unlock, Edit3, Trash2, Activity, Flag, DollarSign, FileText, Gavel, Crown, XCircle } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { Avatar, AvatarFallback, AvatarImage } from '@/components/ui/avatar';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription, DialogFooter } from '@/components/ui/dialog';
import { Sheet, SheetContent, SheetHeader, SheetTitle, SheetDescription } from '@/components/ui/sheet';
import { Textarea } from '@/components/ui/textarea';
import { Progress } from '@/components/ui/progress';
import { cn } from '@/lib/utils';
import { HealthBadge, HealthIndicatorCard, StatusBadge } from './Badges';
import { type ExtendedTournamentDispute, type Participant, type Tournament, type TournamentHealth } from './types';
import { getHealthColor } from './utils';

export function TournamentDetailSheet({
  tournament,
  health,
  participants,
  disputes,
  isOpen,
  onClose,
  onAction,
  canEdit,
  canDelete,
  canModerate,
}: {
  tournament: Tournament | null;
  health: TournamentHealth | null;
  participants: Participant[];
  disputes: ExtendedTournamentDispute[];
  isOpen: boolean;
  onClose: () => void;
  onAction: (action: string, data?: object) => void;
  canEdit: boolean;
  canDelete: boolean;
  canModerate: boolean;
}) {
  const [activeTab, setActiveTab] = useState('overview');
  const [selectedDispute, setSelectedDispute] = useState<ExtendedTournamentDispute | null>(null);
  const [resolutionNote, setResolutionNote] = useState('');
  
  if (!tournament || !health) return null;

  const fillPercentage = Math.round(health.participant_fill_rate);
  const checkInPercentage = Math.round(health.check_in_rate);
  
  return (
    <Sheet open={isOpen} onOpenChange={onClose}>
      <SheetContent className="w-full sm:max-w-2xl bg-card border-border overflow-y-auto">
        <SheetHeader className="pb-4 border-b border-border">
          <div className="flex items-start justify-between gap-4">
            <div className="flex-1 min-w-0">
              <div className="flex items-center gap-2 mb-2">
                <span className="text-2xl">{tournament.games?.icon ?? '🎮'}</span>
                <SheetTitle className="font-orbitron text-lg text-white truncate">
                  {tournament.name}
                </SheetTitle>
              </div>
              <SheetDescription className="text-muted-foreground">
                {tournament.games?.name} • {tournament.region || 'Online'} • Created {formatDistanceToNow(new Date(tournament.created_at), { addSuffix: true })}
              </SheetDescription>
            </div>
            <div className="flex flex-col items-end gap-2">
              <StatusBadge status={tournament.status} />
              <HealthBadge health={health} />
            </div>
          </div>
          
          {/* Quick Stats */}
          <div className="grid grid-cols-4 gap-2 mt-4">
            <div className="p-2 rounded-lg bg-card border border-border text-center">
              <Users className="w-4 h-4 mx-auto mb-1 text-cyan-400" />
              <p className="text-lg font-bold text-white">{participants.length}</p>
              <p className="text-[11px] text-muted-foreground">Players</p>
            </div>
            <div className="p-2 rounded-lg bg-card border border-border text-center">
              <DollarSign className="w-4 h-4 mx-auto mb-1 text-yellow-400" />
              <p className="text-lg font-bold text-white">{tournament.prize_pool}</p>
              <p className="text-[11px] text-muted-foreground">Prize Pool</p>
            </div>
            <div className="p-2 rounded-lg bg-card border border-border text-center">
              <Calendar className="w-4 h-4 mx-auto mb-1 text-purple-400" />
              <p className="text-sm font-bold text-white">{format(new Date(tournament.date), 'MMM d')}</p>
              <p className="text-[11px] text-muted-foreground">{format(new Date(tournament.date), 'h:mm a')}</p>
            </div>
            <div className="p-2 rounded-lg bg-card border border-border text-center">
              <Flag className="w-4 h-4 mx-auto mb-1 text-orange-400" />
              <p className="text-lg font-bold text-white">{disputes.filter(d => d.status === 'open' || d.status === 'under_review').length}</p>
              <p className="text-[11px] text-muted-foreground">Disputes</p>
            </div>
          </div>
        </SheetHeader>
        
        {/* Action Buttons */}
        <div className="flex flex-wrap gap-2 py-4 border-b border-border">
          {canEdit && tournament.status !== 'completed' && tournament.status !== 'cancelled' && (
            <Button
              size="sm"
              variant="outline"
              onClick={() => onAction('edit')}
              className="border-border hover:bg-muted"
            >
              <Edit3 className="w-4 h-4 mr-1" />
              Edit
            </Button>
          )}
          {canModerate && (
            <>
              {tournament.status === 'ongoing' && (
                <Button
                  size="sm"
                  variant="outline"
                  onClick={() => onAction('lock')}
                  className="border-purple-700 text-purple-400 hover:bg-purple-900/30"
                >
                  <Lock className="w-4 h-4 mr-1" />
                  Lock
                </Button>
              )}
              {tournament.status === 'locked' && (
                <Button
                  size="sm"
                  variant="outline"
                  onClick={() => onAction('unlock')}
                  className="border-green-700 text-green-400 hover:bg-green-900/30"
                >
                  <Unlock className="w-4 h-4 mr-1" />
                  Unlock
                </Button>
              )}
              {tournament.status !== 'cancelled' && tournament.status !== 'completed' && (
                <Button
                  size="sm"
                  variant="outline"
                  onClick={() => onAction('cancel')}
                  className="border-red-700 text-red-400 hover:bg-red-900/30"
                >
                  <XCircle className="w-4 h-4 mr-1" />
                  Cancel
                </Button>
              )}
            </>
          )}
          {canDelete && (
            <Button
              size="sm"
              variant="outline"
              onClick={() => onAction('delete')}
              className="border-red-900 text-red-500 hover:bg-red-900/30"
            >
              <Trash2 className="w-4 h-4 mr-1" />
              Delete
            </Button>
          )}
          <Button
            size="sm"
            variant="outline"
            onClick={() => onAction('view_public')}
            className="border-cyan-700 text-cyan-400 hover:bg-cyan-900/30 ml-auto"
          >
            <ExternalLink className="w-4 h-4 mr-1" />
            View Public
          </Button>
        </div>
        
        {/* Tabs */}
        <Tabs value={activeTab} onValueChange={setActiveTab} className="mt-4">
          <TabsList className="bg-card border border-border">
            <TabsTrigger value="overview" className="data-[state=active]:bg-muted">Overview</TabsTrigger>
            <TabsTrigger value="health" className="data-[state=active]:bg-muted">Health</TabsTrigger>
            <TabsTrigger value="participants" className="data-[state=active]:bg-muted">
              Participants ({participants.length})
            </TabsTrigger>
            <TabsTrigger value="disputes" className="data-[state=active]:bg-muted">
              Disputes ({disputes.length})
            </TabsTrigger>
          </TabsList>
          
          <TabsContent value="overview" className="mt-4 space-y-4">
            {/* Description */}
            {tournament.description && (
              <div className="p-4 rounded-lg bg-card border border-border">
                <h4 className="text-sm font-medium text-white mb-2 flex items-center gap-2">
                  <FileText className="w-4 h-4 text-cyan-400" />
                  Description
                </h4>
                <p className="text-sm text-muted-foreground">{tournament.description}</p>
              </div>
            )}
            
            {/* Rules */}
            {tournament.rules && (
              <div className="p-4 rounded-lg bg-card border border-border">
                <h4 className="text-sm font-medium text-white mb-2 flex items-center gap-2">
                  <Gavel className="w-4 h-4 text-yellow-400" />
                  Rules
                </h4>
                <p className="text-sm text-muted-foreground whitespace-pre-wrap">{tournament.rules}</p>
              </div>
            )}
            
            {/* Tournament Details Grid */}
            <div className="grid grid-cols-2 gap-3">
              <div className="p-3 rounded-lg bg-card border border-border">
                <p className="text-xs text-muted-foreground">Format</p>
                <p className="text-sm font-medium text-white">{tournament.format || 'Standard'}</p>
              </div>
              <div className="p-3 rounded-lg bg-card border border-border">
                <p className="text-xs text-muted-foreground">Duration</p>
                <p className="text-sm font-medium text-white">{tournament.duration}</p>
              </div>
              <div className="p-3 rounded-lg bg-card border border-border">
                <p className="text-xs text-muted-foreground">Entry Fee</p>
                <p className="text-sm font-medium text-white">{tournament.entry_fee || 'Free'}</p>
              </div>
              <div className="p-3 rounded-lg bg-card border border-border">
                <p className="text-xs text-muted-foreground">Verification Required</p>
                <p className="text-sm font-medium text-white">{tournament.requires_verification ? 'Yes' : 'No'}</p>
              </div>
            </div>
            
            {/* Organizer Info */}
            <div className="p-4 rounded-lg bg-card border border-border">
              <h4 className="text-sm font-medium text-white mb-3 flex items-center gap-2">
                <Crown className="w-4 h-4 text-yellow-400" />
                Organizer
              </h4>
              <div className="flex items-center gap-3">
                <Avatar className="w-10 h-10">
                  <AvatarImage src={tournament.profiles?.avatar_url || ''} alt="" />
                  <AvatarFallback className="bg-primary text-white">
                    {tournament.profiles?.username?.[0]?.toUpperCase() || '?'}
                  </AvatarFallback>
                </Avatar>
                <div>
                  <p className="text-sm font-medium text-white">{tournament.profiles?.username || 'Unknown'}</p>
                  {tournament.organizers && (
                    <p className="text-xs text-muted-foreground">
                      {tournament.organizers.name}
                      {['verified', 'featured'].includes(tournament.organizers.verified_status) && (
                        <span className="ml-2 text-cyan-400">✓ Verified</span>
                      )}
                    </p>
                  )}
                </div>
              </div>
            </div>
            
            {/* Winner Section */}
            {tournament.winner && (
              <div className="p-4 rounded-lg bg-yellow-500/10 border border-yellow-500/30">
                <h4 className="text-sm font-medium text-yellow-400 mb-2 flex items-center gap-2">
                  <Trophy className="w-4 h-4" />
                  Champion
                </h4>
                <p className="text-lg font-bold text-white">{tournament.winner}</p>
              </div>
            )}
          </TabsContent>
          
          <TabsContent value="health" className="mt-4 space-y-4">
            {/* Health Status Card */}
            <div className={cn(
              "p-4 rounded-lg border",
              getHealthColor(health.status)
            )}>
              <div className="flex items-center justify-between mb-4">
                <div className="flex items-center gap-2">
                  <Activity className="w-5 h-5" />
                  <span className="font-bold">Tournament Health</span>
                </div>
                <span className="text-xs opacity-75">
                  Assessed {formatDistanceToNow(new Date(health.last_assessed), { addSuffix: true })}
                </span>
              </div>
              
              <div className="grid grid-cols-2 gap-4">
                <div>
                  <p className="text-xs opacity-75 mb-1">Fill Rate</p>
                  <Progress value={fillPercentage} className="h-2" />
                  <p className="text-sm font-medium mt-1">{fillPercentage}%</p>
                </div>
                <div>
                  <p className="text-xs opacity-75 mb-1">Check-in Rate</p>
                  <Progress value={checkInPercentage} className="h-2" />
                  <p className="text-sm font-medium mt-1">{checkInPercentage}%</p>
                </div>
              </div>
            </div>
            
            {/* Health Indicators */}
            <div className="grid grid-cols-1 gap-2">
              {health.indicators.map((indicator, i) => (
                <HealthIndicatorCard key={i} indicator={indicator} />
              ))}
            </div>
            
            {/* Fraud Risk Assessment */}
            {health.fraud_risk !== 'none' && (
              <div className={cn(
                "p-4 rounded-lg border",
                health.fraud_risk === 'high' ? 'bg-red-500/10 border-red-500/30' :
                health.fraud_risk === 'medium' ? 'bg-orange-500/10 border-orange-500/30' :
                'bg-yellow-500/10 border-yellow-500/30'
              )}>
                <h4 className="text-sm font-medium mb-2 flex items-center gap-2">
                  <ShieldAlert className="w-4 h-4" />
                  Fraud Risk: {health.fraud_risk.toUpperCase()}
                </h4>
                <p className="text-xs opacity-75">
                  This tournament shows signals that may indicate fraudulent activity. Review disputes and player behavior carefully.
                </p>
              </div>
            )}
          </TabsContent>
          
          <TabsContent value="participants" className="mt-4">
            {participants.length === 0 ? (
              <div className="text-center py-8 text-muted-foreground">
                <Users className="w-12 h-12 mx-auto mb-3 opacity-20" />
                <p>No participants registered yet</p>
              </div>
            ) : (
              <div className="space-y-2">
                {participants.map((p, i) => (
                  <div key={p.id} className="flex items-center gap-3 p-3 rounded-lg bg-card border border-border">
                    <span className="text-xs text-muted-foreground w-6">{i + 1}</span>
                    <Avatar className="w-8 h-8">
                      <AvatarImage src={p.profiles?.avatar_url || ''} alt="" />
                      <AvatarFallback className="bg-primary text-white text-xs">
                        {p.profiles?.username?.[0]?.toUpperCase() || '?'}
                      </AvatarFallback>
                    </Avatar>
                    <div className="flex-1 min-w-0">
                      <p className="text-sm font-medium text-white truncate">{p.profiles?.username || 'Unknown'}</p>
                      <p className="text-xs text-muted-foreground">
                        GamerCred: {p.profiles?.gamercred || 0} • Registered {formatDistanceToNow(new Date(p.joined_at), { addSuffix: true })}
                      </p>
                    </div>
                    <div className="flex items-center gap-2">
                      {p.checked_in && (
                        <Badge className="bg-green-500/20 text-green-400 border-green-500/30 text-[11px]">
                          <CheckCircle2 className="w-3 h-3 mr-1" />
                          Checked In
                        </Badge>
                      )}
                      <Badge className={cn(
                        "text-[11px]",
                        p.status === 'winner' ? 'bg-yellow-500/20 text-yellow-400 border-yellow-500/30' :
                        p.status === 'eliminated' ? 'bg-red-500/20 text-red-400 border-red-500/30' :
                        p.status === 'withdrawn' ? 'bg-slate-500/20 text-muted-foreground border-slate-500/30' :
                        'bg-cyan-500/20 text-cyan-400 border-cyan-500/30'
                      )}>
                        {p.status}
                      </Badge>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </TabsContent>
          
          <TabsContent value="disputes" className="mt-4">
            {disputes.length === 0 ? (
              <div className="text-center py-8 text-muted-foreground">
                <CheckCircle2 className="w-12 h-12 mx-auto mb-3 opacity-20 text-green-500" />
                <p>No disputes reported</p>
              </div>
            ) : (
              <div className="space-y-3">
                {disputes.map((dispute) => (
                  <div
                    key={dispute.id}
                    className={cn(
                      "p-4 rounded-lg border",
                      dispute.status === 'open' ? 'bg-red-500/5 border-red-500/20' :
                      dispute.status === 'under_review' ? 'bg-yellow-500/5 border-yellow-500/20' :
                      dispute.status === 'resolved' ? 'bg-green-500/5 border-green-500/20' :
                      'bg-card border-border'
                    )}
                  >
                    <div className="flex items-start justify-between gap-3 mb-3">
                      <div>
                        <div className="flex items-center gap-2 mb-1">
                          <Badge className={cn(
                            "text-[11px]",
                            dispute.priority === 'urgent' ? 'bg-red-500/20 text-red-400' :
                            dispute.priority === 'high' ? 'bg-orange-500/20 text-orange-400' :
                            dispute.priority === 'medium' ? 'bg-yellow-500/20 text-yellow-400' :
                            'bg-slate-500/20 text-muted-foreground'
                          )}>
                            {dispute.priority}
                          </Badge>
                          <Badge className={cn(
                            "text-[11px]",
                            dispute.status === 'open' ? 'bg-red-500/20 text-red-400' :
                            dispute.status === 'under_review' ? 'bg-yellow-500/20 text-yellow-400' :
                            dispute.status === 'resolved' ? 'bg-green-500/20 text-green-400' :
                            'bg-slate-500/20 text-muted-foreground'
                          )}>
                            {dispute.status.replace('_', ' ')}
                          </Badge>
                        </div>
                        <p className="text-sm font-medium text-white">{dispute.type.replace('_', ' ')}</p>
                        <p className="text-xs text-muted-foreground">
                          Reported by {dispute.reported_by_username || dispute.reported_by} • {formatDistanceToNow(new Date(dispute.created_at), { addSuffix: true })}
                        </p>
                      </div>
                      {dispute.match_details && (
                        <div className="text-right">
                          <p className="text-xs text-muted-foreground">Match</p>
                          <p className="text-sm font-medium text-white">
                            Round {dispute.match_details.round} • Match {dispute.match_details.match_number}
                          </p>
                        </div>
                      )}
                    </div>
                    
                    <p className="text-sm text-muted-foreground mb-3">{dispute.description}</p>
                    
                    {dispute.evidence.length > 0 && (
                      <div className="flex flex-wrap gap-2 mb-3">
                        {dispute.evidence.map((_evidence, i) => (
                          <Badge key={i} variant="outline" className="text-[11px] border-border">
                            Evidence {i + 1}
                          </Badge>
                        ))}
                      </div>
                    )}
                    
                    {canModerate && dispute.status !== 'resolved' && dispute.status !== 'rejected' && (
                      <div className="flex gap-2 mt-3 pt-3 border-t border-border">
                        <Button
                          size="sm"
                          variant="outline"
                          onClick={() => setSelectedDispute(dispute)}
                          className="border-green-700 text-green-400 hover:bg-green-900/30"
                        >
                          <CheckCircle2 className="w-3 h-3 mr-1" />
                          Resolve
                        </Button>
                        <Button
                          size="sm"
                          variant="outline"
                          onClick={() => onAction('dismiss_dispute', { disputeId: dispute.id })}
                          className="border-border hover:bg-muted"
                        >
                          <XCircle className="w-3 h-3 mr-1" />
                          Dismiss
                        </Button>
                      </div>
                    )}
                    
                    {dispute.resolution && (
                      <div className="mt-3 p-3 rounded bg-card">
                        <p className="text-xs text-muted-foreground mb-1">Resolution</p>
                        <p className="text-sm text-foreground/85">{dispute.resolution}</p>
                        {dispute.resolved_by && (
                          <p className="text-xs text-muted-foreground mt-1">
                            Resolved by {dispute.resolved_by} • {dispute.resolved_at && formatDistanceToNow(new Date(dispute.resolved_at), { addSuffix: true })}
                          </p>
                        )}
                      </div>
                    )}
                  </div>
                ))}
              </div>
            )}
          </TabsContent>
        </Tabs>
        
        {/* Resolve Dispute Dialog */}
        <Dialog open={!!selectedDispute} onOpenChange={() => setSelectedDispute(null)}>
          <DialogContent className="bg-card border-border">
            <DialogHeader>
              <DialogTitle className="font-orbitron text-white">Resolve Dispute</DialogTitle>
              <DialogDescription className="text-muted-foreground">
                Provide a resolution for this dispute. This will be recorded in the audit log.
              </DialogDescription>
            </DialogHeader>
            <div className="space-y-4 py-4">
              <div className="p-3 rounded-lg bg-card border border-border">
                <p className="text-xs text-muted-foreground">Dispute</p>
                <p className="text-sm font-medium text-white">{selectedDispute?.type.replace('_', ' ')}</p>
                <p className="text-sm text-muted-foreground">{selectedDispute?.description}</p>
              </div>
              <div className="space-y-2">
                <label className="text-sm text-muted-foreground">Resolution Notes</label>
                <Textarea
                  value={resolutionNote}
                  onChange={(e) => setResolutionNote(e.target.value)}
                  placeholder="Describe how this dispute was resolved..."
                  className="bg-card border-border min-h-[100px]"
                />
              </div>
            </div>
            <DialogFooter>
              <Button variant="outline" onClick={() => setSelectedDispute(null)} className="border-border">
                Cancel
              </Button>
              <Button
                onClick={() => {
                  onAction('resolve_dispute', { disputeId: selectedDispute?.id, resolution: resolutionNote });
                  setSelectedDispute(null);
                  setResolutionNote('');
                }}
                className="bg-green-600 hover:bg-green-700"
                disabled={!resolutionNote.trim()}
              >
                <CheckCircle2 className="w-4 h-4 mr-1" />
                Resolve Dispute
              </Button>
            </DialogFooter>
          </DialogContent>
        </Dialog>
      </SheetContent>
    </Sheet>
  );
}

// ═══════════════════════════════════════════════════════════════════════════════
// MAIN COMPONENT
// ═══════════════════════════════════════════════════════════════════════════════

