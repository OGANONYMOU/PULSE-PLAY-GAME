import { useEffect, useState, useCallback, useMemo } from 'react';
import { AnimatePresence } from 'framer-motion';
import { useAdmin } from '@/contexts/AdminContext';
import { supabase } from '@/lib/supabase';
import { subscriptionManager } from '@/lib/realtime/subscriptionManager';
import { toast } from 'sonner';
import { AlertTriangle, CheckCircle2, RefreshCw, Filter, Activity, Shield, Users, Trophy, Flag } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Card, CardContent } from '@/components/ui/card';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Switch } from '@/components/ui/switch';
import { Skeleton } from '@/components/ui/skeleton';
import { cn } from '@/lib/utils';
import { IncidentCard, MetricCard } from './incidents/IncidentCards';
import { IncidentDetailSheet } from './incidents/IncidentDetailSheet';
import { INCIDENT_TYPE_CONFIG, type Incident, type IncidentSeverity, type IncidentStats, type IncidentStatus, type IncidentType, type RealTimeMetrics } from './incidents/types';

// ═══════════════════════════════════════════════════════════════════════════════
// TYPES
// ═══════════════════════════════════════════════════════════════════════════════

export function AdminIncidents(): React.ReactElement {
  const { profile } = useAdmin();
  const [incidents, setIncidents] = useState<Incident[]>([]);
  const [stats, setStats] = useState<IncidentStats | null>(null);
  const [metrics, setMetrics] = useState<RealTimeMetrics>({
    activeUsers: 0,
    reportsPerHour: 0,
    tournamentsLive: 0,
    systemHealth: 0,
    moderationQueue: 0,
    pendingDisputes: 0,
  });
  const [isLoading, setIsLoading] = useState(true);
  const [selectedIncident, setSelectedIncident] = useState<Incident | null>(null);
  const [isDetailOpen, setIsDetailOpen] = useState(false);
  const [filter, setFilter] = useState<{
    severity: IncidentSeverity | 'all';
    status: IncidentStatus | 'all';
    type: IncidentType | 'all';
  }>({
    severity: 'all',
    status: 'all',
    type: 'all',
  });
  const [autoRefresh, setAutoRefresh] = useState(true);

  // Fetch incidents from Supabase
  const fetchIncidents = useCallback(async () => {
    setIsLoading(true);
    try {
      let query = supabase
        .from('incidents')
        .select('*, incident_notes(*)')
        .order('created_at', { ascending: false })
        .limit(50);

      if (filter.severity !== 'all') {
        query = query.eq('severity', filter.severity);
      }
      if (filter.status !== 'all') {
        query = query.eq('status', filter.status);
      }
      if (filter.type !== 'all') {
        query = query.eq('type', filter.type);
      }

      const { data, error } = await query;

      if (error) {
        console.error('Error fetching incidents:', error);
        toast.error('Failed to load incidents');
        return;
      }

      // Transform data to match our Incident type
      const transformedIncidents: Incident[] = (data || []).map((inc: Record<string, unknown>) => ({
        id: inc.id as string,
        type: inc.type as IncidentType,
        severity: inc.severity as IncidentSeverity,
        status: inc.status as IncidentStatus,
        title: inc.title as string,
        description: inc.description as string,
        // the incident library stores affected entities as jsonb [{ type, id, name }] on the incident row
        affectedEntities: (inc.affected_entities as unknown[] || []).map((e) => ({
          type: (e as Record<string, unknown>).type as 'user' | 'tournament' | 'match' | 'post' | 'system',
          id: (e as Record<string, unknown>).id as string,
          name: (e as Record<string, unknown>).name as string,
        })),
        metrics: inc.metrics as { label: string; value: number; change?: number }[] || [],
        createdAt: inc.created_at as string,
        acknowledgedAt: inc.acknowledged_at as string | undefined,
        acknowledgedBy: inc.acknowledged_by as string | undefined,
        resolvedAt: inc.resolved_at as string | undefined,
        assignedTo: inc.assigned_to as string | undefined,
        notes: (inc.incident_notes as unknown[] || []).map((n) => ({
          id: (n as Record<string, unknown>).id as string,
          authorId: (n as Record<string, unknown>).author_id as string,
          authorName: (n as Record<string, unknown>).author_username as string,
          content: (n as Record<string, unknown>).content as string,
          createdAt: (n as Record<string, unknown>).created_at as string,
          isSystemGenerated: (n as Record<string, unknown>).is_system_generated as boolean,
        })),
        automatedResponse: inc.auto_response_triggered as boolean,
      }));

      setIncidents(transformedIncidents);

      // Calculate stats
      setStats({
        active: transformedIncidents.filter(i => i.status !== 'resolved').length,
        critical: transformedIncidents.filter(i => i.severity === 'critical' && i.status !== 'resolved').length,
        high: transformedIncidents.filter(i => i.severity === 'high' && i.status !== 'resolved').length,
        acknowledged: transformedIncidents.filter(i => i.status === 'acknowledged').length,
        resolvedToday: transformedIncidents.filter(i => {
          if (i.status !== 'resolved') return false;
          const today = new Date().toDateString();
          return new Date(i.resolvedAt || '').toDateString() === today;
        }).length,
        avgResolutionTime: (() => {
          const resolved = transformedIncidents.filter(i => i.status === 'resolved' && i.resolvedAt);
          if (resolved.length === 0) return 0;
          const totalMinutes = resolved.reduce((sum, i) =>
            sum + (new Date(i.resolvedAt!).getTime() - new Date(i.createdAt).getTime()) / 60000, 0);
          return Math.round(totalMinutes / resolved.length);
        })(),
        topTypes: Object.entries(
          transformedIncidents.reduce((acc, i) => {
            acc[i.type] = (acc[i.type] || 0) + 1;
            return acc;
          }, {} as Record<string, number>)
        ).map(([type, count]) => ({ type, count })).sort((a, b) => b.count - a.count).slice(0, 5),
      });

      // Real-time metrics computed directly from real tables — get_admin_metrics
      // is not a real RPC (no such function exists server-side; calling it
      // always errored and silently left this panel on its hardcoded defaults).
      const oneHourAgo = new Date(Date.now() - 60 * 60 * 1000).toISOString();
      const [
        { count: activeUsers },
        { count: reportsPerHour },
        { count: tournamentsLive },
        { count: moderationQueue },
        { count: pendingDisputes },
      ] = await Promise.all([
        supabase.from('profiles').select('id', { count: 'exact', head: true }).gt('updated_at', oneHourAgo),
        supabase.from('content_reports').select('id', { count: 'exact', head: true }).gt('created_at', oneHourAgo),
        supabase.from('tournaments').select('id', { count: 'exact', head: true }).eq('status', 'ongoing'),
        supabase.from('content_reports').select('id', { count: 'exact', head: true }).eq('status', 'pending'),
        supabase.from('disputes').select('id', { count: 'exact', head: true }).eq('state', 'open'),
      ]);

      const activeCriticalOrHigh = transformedIncidents.filter(
        i => i.status !== 'resolved' && (i.severity === 'critical' || i.severity === 'high')
      ).length;

      setMetrics({
        activeUsers: activeUsers ?? 0,
        reportsPerHour: reportsPerHour ?? 0,
        tournamentsLive: tournamentsLive ?? 0,
        // Derived from real open incidents, not a fabricated uptime figure —
        // there's no server health-check infra behind this SPA to source a
        // real percentage from.
        systemHealth: Math.max(50, 100 - activeCriticalOrHigh * 5),
        moderationQueue: moderationQueue ?? 0,
        pendingDisputes: pendingDisputes ?? 0,
      });
    } finally {
      setIsLoading(false);
    }
  }, [filter.severity, filter.status, filter.type]);

  useEffect(() => {
    fetchIncidents();
  }, [fetchIncidents]);

  // Real-time subscription for new incidents
  useEffect(() => {
    const channelId = subscriptionManager.subscribe({
      table: 'incidents',
      event: 'INSERT',
      callback: (payload) => {
        const newIncident = payload.new;
        toast.warning(`New incident: ${newIncident.title || 'Alert'}`, {
          description: 'Refresh to see updated incident list',
          action: {
            label: 'Refresh',
            onClick: () => fetchIncidents(),
          },
        });
      },
    });

    return () => {
      subscriptionManager.unsubscribe(channelId);
    };
  }, [fetchIncidents]);

  // Auto-refresh — re-fetches real incident data and metrics on an interval.
  // (Previously this simulated activity with Math.random() jitter on the
  // metric numbers instead of fetching anything; it looked live but wasn't.)
  useEffect(() => {
    if (!autoRefresh) return;
    const interval = setInterval(() => { fetchIncidents(); }, 30000);
    return () => clearInterval(interval);
  }, [autoRefresh, fetchIncidents]);

  // Handle incident action
  const handleIncidentAction = async (action: string, data?: object) => {
    if (!selectedIncident || !profile) return;

    try {
      const now = new Date().toISOString();
      const note = (data as { note?: string })?.note;

      setIncidents(prev => prev.map(inc => {
        if (inc.id !== selectedIncident.id) return inc;

        const updates: Partial<Incident> = {};

        switch (action) {
          case 'acknowledge':
            updates.status = 'acknowledged';
            updates.acknowledgedAt = now;
            updates.acknowledgedBy = profile.email || 'Unknown';
            break;
          case 'investigate':
            updates.status = 'investigating';
            updates.assignedTo = profile.email || 'Unknown';
            break;
          case 'resolve':
            updates.status = 'resolved';
            updates.resolvedAt = now;
            updates.resolvedBy = profile.email || 'Unknown';
            break;
          case 'escalate':
            updates.status = 'escalated';
            updates.severity = 'critical' as IncidentSeverity;
            break;
        }

        const newNotes = [...inc.notes];
        if (note) {
          newNotes.push({
            id: `note-${Date.now()}`,
            authorId: profile.id,
            authorName: profile.email || 'Admin',
            content: note,
            createdAt: now,
            isSystemGenerated: false,
          });
        }
        if (action !== 'add_note') {
          newNotes.push({
            id: `note-${Date.now()}-system`,
            authorId: 'system',
            authorName: 'System',
            content: `Incident ${action}d by ${profile.email}`,
            createdAt: now,
            isSystemGenerated: true,
          });
        }

        return { ...inc, ...updates, notes: newNotes };
      }));

      toast.success(`Incident ${action.replace('_', ' ')} successful`);

      if (action === 'resolve' || action === 'escalate') {
        setIsDetailOpen(false);
      }
    } catch (err) { console.error(err); toast.error('Action failed');
    }
  };

  // Filter incidents
  const filteredIncidents = useMemo(() => {
    return incidents.filter(inc => {
      if (filter.severity !== 'all' && inc.severity !== filter.severity) return false;
      if (filter.status !== 'all' && inc.status !== filter.status) return false;
      if (filter.type !== 'all' && inc.type !== filter.type) return false;
      return true;
    });
  }, [incidents, filter]);

  return (
    <div className="p-4 sm:p-6 lg:p-8 max-w-7xl mx-auto w-full space-y-6">
      {/* Header */}
      <div className="flex items-center justify-between">
        <div className="flex items-center gap-3">
          <div className="w-10 h-10 rounded-lg bg-red-500/10 border border-red-500/30 flex items-center justify-center">
            <Activity className="w-5 h-5 text-red-400 animate-pulse" />
          </div>
          <div>
            <h1 className="text-2xl font-bold text-white">Incident Center</h1>
            <p className="text-muted-foreground mt-1">Real-time operations monitoring</p>
          </div>
        </div>
        <div className="flex items-center gap-3">
          <label className="flex items-center gap-2 text-sm text-muted-foreground cursor-pointer">
            <Switch aria-label="Auto-refresh incidents" checked={autoRefresh} onCheckedChange={setAutoRefresh} />
            Auto-refresh
          </label>
          <Button variant="outline" onClick={fetchIncidents} disabled={isLoading}>
            <RefreshCw className={cn("w-4 h-4 mr-2", isLoading && "animate-spin")} />
            Refresh
          </Button>
        </div>
      </div>

      {/* Real-time Metrics */}
      <div className="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-6 gap-4">
        <MetricCard
          label="Active Users"
          value={metrics.activeUsers.toLocaleString()}
          icon={Users}
          color="text-cyan-400 bg-cyan-500/10 border-cyan-500/30"
        />
        <MetricCard
          label="Reports/Hour"
          value={metrics.reportsPerHour}
          change={15}
          icon={Flag}
          color="text-orange-400 bg-orange-500/10 border-orange-500/30"
          alert={metrics.reportsPerHour > 20}
        />
        <MetricCard
          label="Live Tournaments"
          value={metrics.tournamentsLive}
          icon={Trophy}
          color="text-green-400 bg-green-500/10 border-green-500/30"
        />
        <MetricCard
          label="System Health"
          value={`${metrics.systemHealth}%`}
          icon={Activity}
          color="text-green-400 bg-green-500/10 border-green-500/30"
        />
        <MetricCard
          label="Mod Queue"
          value={metrics.moderationQueue}
          icon={Shield}
          color="text-blue-400 bg-blue-500/10 border-blue-500/30"
          alert={metrics.moderationQueue > 50}
        />
        <MetricCard
          label="Pending Disputes"
          value={metrics.pendingDisputes}
          icon={AlertTriangle}
          color="text-yellow-400 bg-yellow-500/10 border-yellow-500/30"
        />
      </div>

      {/* Incident Stats */}
      <div className="grid grid-cols-2 md:grid-cols-5 gap-4">
        <Card className="bg-card border-border">
          <CardContent className="p-4 text-center">
            <p className="text-3xl font-bold text-white">{stats?.active ?? 0}</p>
            <p className="text-xs text-muted-foreground">Active Incidents</p>
          </CardContent>
        </Card>
        <Card className="bg-card border-red-500/30">
          <CardContent className="p-4 text-center">
            <p className="text-3xl font-bold text-red-400">{stats?.critical ?? 0}</p>
            <p className="text-xs text-red-400/60">Critical</p>
          </CardContent>
        </Card>
        <Card className="bg-card border-orange-500/30">
          <CardContent className="p-4 text-center">
            <p className="text-3xl font-bold text-orange-400">{stats?.high ?? 0}</p>
            <p className="text-xs text-orange-400/60">High Priority</p>
          </CardContent>
        </Card>
        <Card className="bg-card border-border">
          <CardContent className="p-4 text-center">
            <p className="text-3xl font-bold text-white">{stats?.acknowledged ?? 0}</p>
            <p className="text-xs text-muted-foreground">Acknowledged</p>
          </CardContent>
        </Card>
        <Card className="bg-card border-border">
          <CardContent className="p-4 text-center">
            <p className="text-3xl font-bold text-white">{stats?.resolvedToday ?? 0}</p>
            <p className="text-xs text-muted-foreground">Resolved Today</p>
          </CardContent>
        </Card>
      </div>

      {/* Filters */}
      <Card className="bg-card border-border">
        <CardContent className="p-4">
          <div className="flex flex-wrap gap-3">
            <Select
              value={filter.severity}
              onValueChange={(v) => setFilter(f => ({ ...f, severity: v as never }))}
            >
              <SelectTrigger className="w-[140px] bg-muted border-border text-foreground/85">
                <AlertTriangle className="w-4 h-4 mr-2" />
                <SelectValue placeholder="Severity" />
              </SelectTrigger>
              <SelectContent className="bg-card border-border">
                <SelectItem value="all">All Severities</SelectItem>
                <SelectItem value="critical">Critical</SelectItem>
                <SelectItem value="high">High</SelectItem>
                <SelectItem value="medium">Medium</SelectItem>
                <SelectItem value="low">Low</SelectItem>
              </SelectContent>
            </Select>
            <Select
              value={filter.status}
              onValueChange={(v) => setFilter(f => ({ ...f, status: v as never }))}
            >
              <SelectTrigger className="w-[140px] bg-muted border-border text-foreground/85">
                <SelectValue placeholder="Status" />
              </SelectTrigger>
              <SelectContent className="bg-card border-border">
                <SelectItem value="all">All Statuses</SelectItem>
                <SelectItem value="new">New</SelectItem>
                <SelectItem value="acknowledged">Acknowledged</SelectItem>
                <SelectItem value="investigating">Investigating</SelectItem>
                <SelectItem value="resolved">Resolved</SelectItem>
                <SelectItem value="escalated">Escalated</SelectItem>
              </SelectContent>
            </Select>
            <Select
              value={filter.type}
              onValueChange={(v) => setFilter(f => ({ ...f, type: v as never }))}
            >
              <SelectTrigger className="w-[180px] bg-muted border-border text-foreground/85">
                <Filter className="w-4 h-4 mr-2" />
                <SelectValue placeholder="Type" />
              </SelectTrigger>
              <SelectContent className="bg-card border-border">
                <SelectItem value="all">All Types</SelectItem>
                {Object.entries(INCIDENT_TYPE_CONFIG).map(([type, config]) => (
                  <SelectItem key={type} value={type}>{config.label}</SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
        </CardContent>
      </Card>

      {/* Incidents List */}
      <Tabs defaultValue="active" className="space-y-4">
        <TabsList className="bg-card border border-border">
          <TabsTrigger value="active" className="data-[state=active]:bg-cyan-500/20 data-[state=active]:text-cyan-400">
            Active ({filteredIncidents.filter(i => i.status !== 'resolved').length})
          </TabsTrigger>
          <TabsTrigger value="resolved" className="data-[state=active]:bg-green-500/20 data-[state=active]:text-green-400">
            Resolved ({filteredIncidents.filter(i => i.status === 'resolved').length})
          </TabsTrigger>
          <TabsTrigger value="all" className="data-[state=active]:bg-accent data-[state=active]:text-white">
            All ({filteredIncidents.length})
          </TabsTrigger>
        </TabsList>

        <TabsContent value="active" className="space-y-4">
          {isLoading ? (
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              {Array.from({ length: 4 }).map((_, i) => (
                <Skeleton key={i} className="h-40 bg-card" />
              ))}
            </div>
          ) : filteredIncidents.filter(i => i.status !== 'resolved').length === 0 ? (
            <Card className="bg-card border-border">
              <CardContent className="p-12 text-center">
                <CheckCircle2 className="w-12 h-12 text-green-500 mx-auto mb-4" />
                <h3 className="text-lg font-medium text-foreground/85">All Clear</h3>
                <p className="text-muted-foreground mt-1">No active incidents matching your filters</p>
              </CardContent>
            </Card>
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              <AnimatePresence mode="popLayout">
                {filteredIncidents
                  .filter(i => i.status !== 'resolved')
                  .map((incident) => (
                    <IncidentCard
                      key={incident.id}
                      incident={incident}
                      onSelect={() => {
                        setSelectedIncident(incident);
                        setIsDetailOpen(true);
                      }}
                    />
                  ))}
              </AnimatePresence>
            </div>
          )}
        </TabsContent>

        <TabsContent value="resolved" className="space-y-4">
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <AnimatePresence mode="popLayout">
              {filteredIncidents
                .filter(i => i.status === 'resolved')
                .map((incident) => (
                  <IncidentCard
                    key={incident.id}
                    incident={incident}
                    onSelect={() => {
                      setSelectedIncident(incident);
                      setIsDetailOpen(true);
                    }}
                  />
                ))}
            </AnimatePresence>
          </div>
        </TabsContent>

        <TabsContent value="all" className="space-y-4">
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <AnimatePresence mode="popLayout">
              {filteredIncidents.map((incident) => (
                <IncidentCard
                  key={incident.id}
                  incident={incident}
                  onSelect={() => {
                    setSelectedIncident(incident);
                    setIsDetailOpen(true);
                  }}
                />
              ))}
            </AnimatePresence>
          </div>
        </TabsContent>
      </Tabs>

      {/* Detail Sheet */}
      <IncidentDetailSheet
        incident={selectedIncident}
        isOpen={isDetailOpen}
        onClose={() => setIsDetailOpen(false)}
        onAction={handleIncidentAction}
      />
    </div>
  );
}

export default AdminIncidents;
