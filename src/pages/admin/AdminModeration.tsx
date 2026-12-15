import { useEffect, useState, useCallback, useMemo } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import { useNavigate } from 'react-router-dom';
import { useAdmin } from '@/contexts/AdminContext';
import { supabase } from '@/lib/supabase';
import { formatDistanceToNow } from 'date-fns';
import { toast } from 'sonner';
import { Shield, ShieldAlert, ShieldCheck, Flag, AlertTriangle, AlertOctagon, RefreshCw, Search, Filter, CheckCircle2, FileText, Clock, Sparkles, Bot, TrendingUp, ChevronRight } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Badge } from '@/components/ui/badge';
import { Card, CardContent } from '@/components/ui/card';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Skeleton } from '@/components/ui/skeleton';
import { cn } from '@/lib/utils';
import { writeAudit } from '@/lib/audit';
import type { ReportPriority, ReportReason } from '@/types/admin';
import { ModerationCaseSheet } from './moderation/CaseSheet';
import { CONTENT_ICONS, PRIORITY_COLORS, REASON_LABELS, STATUS_COLORS, type ContentType, type ExtendedReport, type ModerationFilters, type ModerationStats, type QueueType } from './moderation/types';

// ═══════════════════════════════════════════════════════════════════════════════
// TYPES
// ═══════════════════════════════════════════════════════════════════════════════

export function AdminModeration(): React.ReactElement {
  const { hasPermission, role, profile } = useAdmin();
  const navigate = useNavigate();

  // Data states
  const [reports, setReports] = useState<ExtendedReport[]>([]);
  const [stats, setStats] = useState<ModerationStats>({
    totalPending: 0,
    urgentCount: 0,
    aiFlaggedCount: 0,
    repeatOffenderCount: 0,
    resolvedToday: 0,
    avgResolutionTime: 0,
    accuracy: 95,
  });

  // UI states
  const [isLoading, setIsLoading] = useState(true);
  const [searchQuery, setSearchQuery] = useState('');
  const [filters, setFilters] = useState<ModerationFilters>({
    queue: 'all',
    contentType: 'all',
    reason: 'all',
    priority: 'all',
    assignedToMe: false,
    aiAssisted: null,
    dateRange: 'all',
  });
  const [showFilters, setShowFilters] = useState(false);
  const [selectedReport, setSelectedReport] = useState<ExtendedReport | null>(null);
  const [isDetailOpen, setIsDetailOpen] = useState(false);
    
  // Permissions
  const canView = hasPermission('moderation.view');
  const canResolve = hasPermission('moderation.resolve');
  const canEscalate = hasPermission('moderation.escalate');
  const canBan = hasPermission('moderation.ban') || role === 'SUPER_ADMIN' || role === 'ADMIN';

  // Map DB reason values to ReportReason type
  const mapReason = (dbReason: string): ReportReason => {
    const map: Record<string, ReportReason> = {
      harassment: 'harassment',
      hate_speech: 'hate_speech',
      spam: 'spam',
      inappropriate_content: 'inappropriate_content',
      misinformation: 'other',
      adult_content: 'inappropriate_content',
      violence: 'harassment',
      cheating: 'cheating',
      other: 'other',
    };
    return map[dbReason] ?? 'other';
  };

  // Map DB status to ReportStatus type
  const mapStatus = (dbStatus: string): import('@/types/admin').ReportStatus => {
    const map: Record<string, import('@/types/admin').ReportStatus> = {
      pending: 'pending',
      reviewed: 'under_review',
      actioned: 'resolved',
      dismissed: 'dismissed',
    };
    return map[dbStatus] ?? 'pending';
  };

  // Derive priority from reason
  const priorityFromReason = (reason: ReportReason): import('@/types/admin').ReportPriority => {
    if (reason === 'hate_speech') return 'urgent';
    if (reason === 'harassment' || reason === 'cheating' || reason === 'scam') return 'high';
    if (reason === 'inappropriate_content' || reason === 'impersonation') return 'medium';
    return 'low';
  };

  // Fetch reports
  const fetchReports = useCallback(async () => {
    setIsLoading(true);
    try {
      const { data: reportsRaw, error } = await supabase
        .from('content_reports')
        .select('*')
        .order('created_at', { ascending: false })
        .limit(100);

      if (error) throw error;

      // Fetch reporter profiles
      const reporterIds = [...new Set((reportsRaw || []).map((r: Record<string, unknown>) => r.reporter_id as string))];
      const { data: profilesRaw } = reporterIds.length > 0
        ? await supabase.from('profiles').select('id, username, avatar_url, gamercred:gamercred_score').in('id', reporterIds)
        : { data: [] };

      const profileMap: Record<string, { id: string; username: string; avatar_url: string | null; gamercred?: number }> =
        Object.fromEntries((profilesRaw || []).map((p: Record<string, unknown>) => [p.id as string, p as { id: string; username: string; avatar_url: string | null; gamercred?: number }]));

      const reports: ExtendedReport[] = (reportsRaw || []).map((r: Record<string, unknown>) => {
        const reason = mapReason(r.reason as string);
        const status = mapStatus(r.status as string);
        const priority = priorityFromReason(reason);
        const reporter = profileMap[r.reporter_id as string];

        return {
          id: r.id as string,
          type: (r.content_type as string === 'profile' ? 'user' : r.content_type) as import('@/types/admin').ReportType,
          reason,
          status,
          priority,
          description: (r.description as string) || '',
          created_at: r.created_at as string,
          updated_at: (r.reviewed_at as string) || (r.created_at as string),
          reporter: {
            id: r.reporter_id as string,
            username: reporter?.username ?? 'Unknown',
            avatar_url: reporter?.avatar_url ?? null,
            risk_level: 'low',
          },
          target: {
            id: r.content_id as string,
            type: (r.content_type as string === 'profile' ? 'user' : r.content_type) as import('@/types/admin').ReportType,
            title: `Reported ${r.content_type}`,
            content: null,
            author: {
              id: r.content_id as string,
              username: 'Unknown',
              avatar_url: null,
              risk_level: 'low',
            },
          },
          evidence: [],
          assigned_to: null,
          resolution: r.action_taken
            ? {
                action: 'dismiss',
                reason: r.action_taken as string,
                moderator_id: (r.reviewed_by as string) || '',
                moderator_name: profileMap[r.reviewed_by as string]?.username ?? 'Moderator',
                created_at: (r.reviewed_at as string) || (r.created_at as string),
              }
            : null,
          prior_reports_count: 0,
          is_repeat_offender: false,
        };
      });

      setReports(reports);

      const pending = reports.filter(r => r.status === 'pending');
      const urgent = pending.filter(r => r.priority === 'urgent' || r.priority === 'high');

      setStats({
        totalPending: pending.length,
        urgentCount: urgent.length,
        aiFlaggedCount: 0,
        repeatOffenderCount: 0,
        resolvedToday: reports.filter(r => r.status === 'resolved').length,
        avgResolutionTime: 0,
        accuracy: 0,
      });
    } catch (err) {
      console.error('Failed to fetch reports:', err);
      toast.error('Failed to load moderation queue');
    } finally {
      setIsLoading(false);
    }
  }, []);

  useEffect(() => {
    fetchReports();
  }, [fetchReports]);

  // Filter reports
  const filteredReports = useMemo(() => {
    let filtered = [...reports];

    // Queue filter
    if (filters.queue !== 'all') {
      switch (filters.queue) {
        case 'pending':
          filtered = filtered.filter(r => r.status === 'pending');
          break;
        case 'urgent':
          filtered = filtered.filter(r => r.priority === 'urgent' || r.priority === 'high');
          break;
        case 'ai_flagged':
          filtered = filtered.filter(r => (r.toxicity_analysis?.toxicity_score || 0) > 50);
          break;
        case 'repeat_offender':
          filtered = filtered.filter(r => r.is_repeat_offender);
          break;
        case 'resolved':
          filtered = filtered.filter(r => r.status === 'resolved' || r.status === 'dismissed');
          break;
      }
    }

    // Content type filter
    if (filters.contentType !== 'all') {
      filtered = filtered.filter(r => r.type === filters.contentType);
    }

    // Reason filter
    if (filters.reason !== 'all') {
      filtered = filtered.filter(r => r.reason === filters.reason);
    }

    // Priority filter
    if (filters.priority !== 'all') {
      filtered = filtered.filter(r => r.priority === filters.priority);
    }

    // AI assisted filter
    if (filters.aiAssisted !== null) {
      filtered = filtered.filter(r =>
        filters.aiAssisted
          ? !!r.toxicity_analysis
          : !r.toxicity_analysis
      );
    }

    // Search
    if (searchQuery) {
      const query = searchQuery.toLowerCase();
      filtered = filtered.filter(r =>
        r.reporter?.username.toLowerCase().includes(query) ||
        r.content_author?.username.toLowerCase().includes(query) ||
        r.description?.toLowerCase().includes(query)
      );
    }

    return filtered;
  }, [reports, filters, searchQuery]);

  // Handle moderation actions
  const handleAction = async (action: string, data?: object) => {
    if (!selectedReport) return;

    // content_reports.status allows only pending | reviewed | actioned | dismissed.
    const closeReport = async (status: 'actioned' | 'dismissed' | 'reviewed', taken: string) => {
      const { error } = await supabase.from('content_reports')
        .update({ status, action_taken: taken, reviewed_by: profile?.id, reviewed_at: new Date().toISOString() } as never)
        .eq('id', selectedReport.id);
      if (error) throw error;
    };

    // Apply the sanction to the content's author (or the reported profile). The database
    // enforces who may moderate whom; zero rows back means it refused.
    const sanction = async (kind: 'mute' | 'ban' | 'delete') => {
      const { type, id } = selectedReport.target!;
      const source = { post: ['posts', 'author_id'], clip: ['clips', 'user_id'], comment: ['post_comments', 'author_id'] } as const;
      const src = type === 'user' ? null : source[type as keyof typeof source];
      if (kind === 'delete') {
        if (!src) throw new Error('A profile cannot be deleted from here; ban the user instead');
        const { data: gone, error } = await supabase.from(src[0]).delete().eq('id', id).select('id');
        if (error) throw error;
        if (!gone?.length) throw new Error('Content not found or already deleted');
        return;
      }
      let userId = id;
      if (src) {
        const { data: row, error } = await supabase.from(src[0]).select(src[1]).eq('id', id).single();
        if (error) throw error;
        userId = (row as unknown as Record<string, string>)[src[1]];
      }
      const patch = kind === 'ban'
        ? { is_banned: true, ban_reason: selectedReport.reason }
        : { is_muted: true, muted_until: new Date(Date.now() + 24 * 60 * 60 * 1000).toISOString() };
      const { data: changed, error } = await supabase.from('profiles').update(patch as never).eq('id', userId).select('id');
      if (error) throw error;
      if (!changed?.length) throw new Error('You are not allowed to moderate this user');
    };

    try {
      switch (action) {
        case 'dismiss':
          await closeReport('dismissed', 'dismissed');
          toast.success('Report dismissed');
          break;

        case 'warn':
          await closeReport('actioned', 'warning_recorded');
          toast.success('Warning recorded');
          break;

        case 'mute':
          await sanction('mute');
          await closeReport('actioned', 'muted_24h');
          toast.success('User muted for 24 hours');
          break;

        case 'delete_content':
          await sanction('delete');
          await closeReport('actioned', 'content_deleted');
          toast.success('Content deleted');
          break;

        case 'ban':
          if (!canBan) {
            toast.error('You do not have permission to ban users');
            return;
          }
          await sanction('ban');
          await closeReport('actioned', 'banned');
          toast.success('User banned');
          break;

        case 'escalate':
          if (!canEscalate) {
            toast.error('You do not have permission to escalate');
            return;
          }
          await closeReport('reviewed', 'escalated');
          toast.success('Escalated to admin team');
          break;

        case 'view_content':
          if (selectedReport.target) {
            navigate(`/${selectedReport.target.type}s/${selectedReport.target.id}`);
          }
          break;

        case 'view_author_history':
          if (selectedReport.content_author) {
            navigate(`/admin/users?id=${selectedReport.content_author.id}`);
          }
          break;
      }

      await writeAudit(
        { actor_id: profile?.id || 'unknown', actor_email: profile?.email || 'unknown', actor_role: role || 'moderator' },
        { action: `moderation_${action}`, category: 'moderation', target_id: selectedReport.id, metadata: (data || {}) as Record<string, unknown> }
      );
      fetchReports();
      setIsDetailOpen(false);
    } catch (err) {
      console.error('Action failed:', err);
      toast.error((err as { message?: string })?.message || 'Action failed');
    }
  };

  if (!canView) {
    return (
      <div className="p-8 text-center">
        <ShieldAlert className="w-12 h-12 mx-auto mb-4 text-red-400" />
        <h2 className="text-xl font-bold text-white mb-2">Access Denied</h2>
        <p className="text-muted-foreground">You don't have permission to access moderation.</p>
      </div>
    );
  }

  return (
    <div className="p-4 sm:p-6 lg:p-8 max-w-7xl mx-auto w-full space-y-6">
      {/* Header */}
      <motion.div
        initial={{ opacity: 0, y: -8 }}
        animate={{ opacity: 1, y: 0 }}
        className="flex flex-col sm:flex-row sm:items-start sm:justify-between gap-4"
      >
        <div>
          <h1 className="font-orbitron text-2xl font-black text-white mb-1 flex items-center gap-2">
            <Shield className="w-6 h-6 text-red-400" />
            Moderation Center
          </h1>
          <p className="text-muted-foreground text-sm">
            {stats.totalPending} pending • {stats.urgentCount} urgent • {stats.aiFlaggedCount} AI flagged
          </p>
        </div>
        <div className="flex gap-2">
          <Button
            size="sm"
            variant="outline"
            onClick={() => setShowFilters(!showFilters)}
            className={cn(
              "border-border hover:bg-muted",
              showFilters && "bg-muted"
            )}
          >
            <Filter className="w-4 h-4 mr-1" />
            Filters
          </Button>
          <Button
            size="sm"
            variant="outline"
            onClick={fetchReports}
            disabled={isLoading}
            aria-label="Refresh reports"
            className="border-border hover:bg-muted"
          >
            <RefreshCw className={cn("w-4 h-4", isLoading && "animate-spin")} />
          </Button>
        </div>
      </motion.div>

      {/* Stats Cards */}
      <div className="grid grid-cols-2 md:grid-cols-4 lg:grid-cols-7 gap-3">
        {[
          { label: 'Pending', value: stats.totalPending, icon: Flag, color: 'yellow' },
          { label: 'Urgent', value: stats.urgentCount, icon: AlertOctagon, color: 'red' },
          { label: 'AI Flagged', value: stats.aiFlaggedCount, icon: Bot, color: 'cyan' },
          { label: 'Repeat', value: stats.repeatOffenderCount, icon: AlertTriangle, color: 'orange' },
          { label: 'Resolved Today', value: stats.resolvedToday, icon: CheckCircle2, color: 'green' },
          { label: 'Avg Time', value: `${stats.avgResolutionTime}m`, icon: Clock, color: 'blue' },
          { label: 'Accuracy', value: `${stats.accuracy}%`, icon: TrendingUp, color: 'purple' },
        ].map(({ label, value, icon: Icon, color }) => (
          <Card key={label} className="bg-card border-border">
            <CardContent className="p-3 flex items-center gap-2">
              <Icon className={cn("w-4 h-4", `text-${color}-400`)} />
              <div>
                <p className="text-lg font-bold text-white">{value}</p>
                <p className="text-[11px] text-muted-foreground">{label}</p>
              </div>
            </CardContent>
          </Card>
        ))}
      </div>

      {/* Queue Tabs */}
      <div className="flex flex-wrap gap-2">
        {[
          { id: 'all', label: 'All Reports', count: reports.length },
          { id: 'pending', label: 'Pending', count: stats.totalPending },
          { id: 'urgent', label: 'Urgent', count: stats.urgentCount },
          { id: 'ai_flagged', label: 'AI Flagged', count: stats.aiFlaggedCount },
          { id: 'repeat_offender', label: 'Repeat Offenders', count: stats.repeatOffenderCount },
          { id: 'resolved', label: 'Resolved', count: reports.filter(r => r.status === 'resolved').length },
        ].map((queue) => (
          <button
            key={queue.id}
            onClick={() => setFilters({ ...filters, queue: queue.id as QueueType })}
            className={cn(
              "px-3 py-1.5 rounded-lg text-sm font-medium border transition-all",
              filters.queue === queue.id
                ? 'bg-cyan-500/20 text-cyan-400 border-cyan-500/30'
                : 'bg-card border-border text-muted-foreground hover:border-border'
            )}
          >
            {queue.label}
            <span className="ml-1.5 text-xs opacity-70">({queue.count})</span>
          </button>
        ))}
      </div>

      {/* Search */}
      <div className="relative">
        <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-muted-foreground" />
        <Input
          aria-label="Search moderation reports"
          placeholder="Search reports by reporter, content author, or description..."
          value={searchQuery}
          onChange={(e) => setSearchQuery(e.target.value)}
          className="pl-10 bg-card border-border"
        />
      </div>

      {/* Filters */}
      {showFilters && (
        <div className="p-4 rounded-lg bg-card border border-border space-y-4">
          <div className="grid grid-cols-1 md:grid-cols-4 gap-4">
            <div className="space-y-2">
              <label className="text-xs text-muted-foreground uppercase tracking-wider">Content Type</label>
              <Select
                value={filters.contentType}
                onValueChange={(v) => setFilters({ ...filters, contentType: v as ContentType | 'all' })}
              >
                <SelectTrigger className="bg-card border-border">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent className="bg-card border-border">
                  <SelectItem value="all">All Types</SelectItem>
                  <SelectItem value="post">Posts</SelectItem>
                  <SelectItem value="clip">Clips</SelectItem>
                  <SelectItem value="comment">Comments</SelectItem>
                  <SelectItem value="user">Users</SelectItem>
                  <SelectItem value="tournament">Tournaments</SelectItem>
                </SelectContent>
              </Select>
            </div>

            <div className="space-y-2">
              <label className="text-xs text-muted-foreground uppercase tracking-wider">Reason</label>
              <Select
                value={filters.reason}
                onValueChange={(v) => setFilters({ ...filters, reason: v as ReportReason | 'all' })}
              >
                <SelectTrigger className="bg-card border-border">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent className="bg-card border-border">
                  <SelectItem value="all">All Reasons</SelectItem>
                  {Object.entries(REASON_LABELS).map(([key, { label }]) => (
                    <SelectItem key={key} value={key}>{label}</SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>

            <div className="space-y-2">
              <label className="text-xs text-muted-foreground uppercase tracking-wider">Priority</label>
              <Select
                value={filters.priority}
                onValueChange={(v) => setFilters({ ...filters, priority: v as ReportPriority | 'all' })}
              >
                <SelectTrigger className="bg-card border-border">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent className="bg-card border-border">
                  <SelectItem value="all">All Priorities</SelectItem>
                  <SelectItem value="urgent">Urgent</SelectItem>
                  <SelectItem value="high">High</SelectItem>
                  <SelectItem value="medium">Medium</SelectItem>
                  <SelectItem value="low">Low</SelectItem>
                </SelectContent>
              </Select>
            </div>

            <div className="space-y-2">
              <label className="text-xs text-muted-foreground uppercase tracking-wider">AI Assisted</label>
              <Select
                value={filters.aiAssisted === null ? 'all' : filters.aiAssisted ? 'yes' : 'no'}
                onValueChange={(v) => setFilters({
                  ...filters,
                  aiAssisted: v === 'all' ? null : v === 'yes'
                })}
              >
                <SelectTrigger className="bg-card border-border">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent className="bg-card border-border">
                  <SelectItem value="all">All</SelectItem>
                  <SelectItem value="yes">AI Flagged</SelectItem>
                  <SelectItem value="no">Manual Only</SelectItem>
                </SelectContent>
              </Select>
            </div>
          </div>
        </div>
      )}

      {/* Reports List */}
      {isLoading ? (
        <div className="space-y-2">
          {[...Array(4)].map((_: unknown, i: number) => (
            <Skeleton key={i} className="h-24 rounded-xl" />
          ))}
        </div>
      ) : filteredReports.length === 0 ? (
        <div className="text-center py-12">
          <ShieldCheck className="w-16 h-16 mx-auto mb-4 text-slate-700" />
          <h2 className="text-lg font-medium text-white mb-2">No reports found</h2>
          <p className="text-muted-foreground">All caught up! Check back later.</p>
        </div>
      ) : (
        <div className="space-y-2">
          <AnimatePresence>
            {filteredReports.map((report: ExtendedReport, index: number) => {
              const ContentIcon = CONTENT_ICONS[report.type as ContentType] || FileText;
              const isUrgent = report.priority === 'urgent' || report.priority === 'high';

              return (
                <motion.div
                  key={report.id}
                  initial={{ opacity: 0, x: -16 }}
                  animate={{ opacity: 1, x: 0 }}
                  exit={{ opacity: 0, x: 16 }}
                  transition={{ delay: index * 0.03 }}
                >
                  <Card
                    className={cn(
                      "bg-card border-border hover:border-border transition-colors cursor-pointer",
                      isUrgent && "border-red-500/30 hover:border-red-500/50",
                      report.status === 'pending' && "bg-yellow-500/5"
                    )}
                    onClick={() => {
                      setSelectedReport(report);
                      setIsDetailOpen(true);
                    }}
                  >
                    <CardContent className="p-4">
                      <div className="flex items-center gap-4">
                        {/* Content Icon */}
                        <div className={cn(
                          "w-10 h-10 rounded-lg flex items-center justify-center flex-shrink-0",
                          isUrgent ? 'bg-red-500/15' : 'bg-muted'
                        )}>
                          <ContentIcon className={cn(
                            "w-5 h-5",
                            isUrgent ? 'text-red-400' : 'text-muted-foreground'
                          )} />
                        </div>

                        {/* Report Info */}
                        <div className="flex-1 min-w-0">
                          <div className="flex items-center gap-2 mb-1">
                            <h2 className="font-medium text-white capitalize">
                              {report.type} Report
                            </h2>
                            <Badge className={cn("border text-[11px]", PRIORITY_COLORS[report.priority])}>
                              {report.priority}
                            </Badge>
                            {report.is_repeat_offender && (
                              <Badge className="bg-red-500/20 text-red-400 border-red-500/30 text-[11px]">
                                Repeat
                              </Badge>
                            )}
                            {report.toxicity_analysis && (
                              <Badge className="bg-cyan-500/20 text-cyan-400 border-cyan-500/30 text-[11px]">
                                <Sparkles className="w-3 h-3 mr-1" />
                                AI
                              </Badge>
                            )}
                          </div>
                          <p className="text-sm text-muted-foreground truncate">
                            {REASON_LABELS[report.reason]?.label || report.reason}
                            {' · '}
                            by @{report.reporter?.username || 'Unknown'}
                            {report.content_author && ` · Target: @${report.content_author.username}`}
                          </p>
                          {report.description && (
                            <p className="text-xs text-muted-foreground truncate mt-0.5">
                              {report.description}
                            </p>
                          )}
                        </div>

                        {/* Right Side */}
                        <div className="flex flex-col items-end gap-2">
                          <Badge className={cn("border text-[11px]", STATUS_COLORS[report.status])}>
                            {report.status.replace('_', ' ')}
                          </Badge>
                          <span className="text-xs text-muted-foreground">
                            {formatDistanceToNow(new Date(report.created_at), { addSuffix: true })}
                          </span>
                        </div>

                        <ChevronRight className="w-5 h-5 text-muted-foreground" />
                      </div>
                    </CardContent>
                  </Card>
                </motion.div>
              );
            })}
          </AnimatePresence>
        </div>
      )}

      {/* Case Detail Sheet */}
      <ModerationCaseSheet
        report={selectedReport}
        isOpen={isDetailOpen}
        onClose={() => setIsDetailOpen(false)}
        onAction={handleAction}
        canModerate={canResolve}
      />
    </div>
  );
}
