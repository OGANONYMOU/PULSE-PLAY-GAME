import type { TournamentDispute } from './tournaments/types';
import { useEffect, useState, useCallback, useMemo } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import { useNavigate } from 'react-router-dom';
import { useAdmin } from '@/contexts/AdminContext';
import { supabase } from '@/lib/supabase';
import { format, differenceInDays, isFuture } from 'date-fns';
import { toast } from 'sonner';
import { Search, Filter, Plus, Trophy, Users, Calendar, Clock, Flame, CheckCircle2, AlertTriangle, AlertOctagon, ShieldAlert, RefreshCw, ChevronRight, Trash2, DollarSign, Loader2, Crown } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Card, CardContent } from '@/components/ui/card';
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription, DialogFooter } from '@/components/ui/dialog';
import { Skeleton } from '@/components/ui/skeleton';
import { cn } from '@/lib/utils';
import { writeAudit } from '@/lib/audit';
import { DisputeBadge, HealthBadge, StatusBadge } from './tournaments/Badges';
import { FilterPanel } from './tournaments/FilterPanel';
import { TournamentDetailSheet } from './tournaments/TournamentDetailSheet';
import { type ExtendedTournamentDispute, type Game, type Participant, type Tournament, type TournamentFilters, type TournamentHealth, type TournamentMatch } from './tournaments/types';
import { calculateTournamentHealth } from './tournaments/utils';
import { CreateTournamentDialog, EditTournamentDialog } from './tournaments/TournamentFormDialogs';

// ═══════════════════════════════════════════════════════════════════════════════
// TYPES
// ═══════════════════════════════════════════════════════════════════════════════

export function AdminTournaments(): React.ReactElement {
  const { hasPermission, role, profile } = useAdmin();
  const navigate = useNavigate();
  
  // Data states
  const [tournaments, setTournaments] = useState<Tournament[]>([]);
  const [games, setGames] = useState<Game[]>([]);
  const [participants, setParticipants] = useState<Record<string, Participant[]>>({});
  const [disputes, setDisputes] = useState<Record<string, ExtendedTournamentDispute[]>>({});
  const [_matches, _setMatches] = useState<Record<string, TournamentMatch[]>>({});
  const [healthData, setHealthData] = useState<Record<string, TournamentHealth>>({});
  
  // UI states
  const [isLoading, setIsLoading] = useState(true);
  const [searchQuery, setSearchQuery] = useState('');
  const [filters, setFilters] = useState<TournamentFilters>({
    status: 'all',
    game: 'all',
    organizer: 'all',
    region: 'all',
    healthStatus: 'all',
    fraudRisk: 'all',
    dateRange: 'all',
    hasDisputes: null,
    featuredOnly: false,
    sortBy: 'date_desc',
  });
  const [showFilters, setShowFilters] = useState(false);
  const [selectedTournament, setSelectedTournament] = useState<Tournament | null>(null);
  const [isDetailOpen, setIsDetailOpen] = useState(false);
  
  // Modal states
  const [createModalOpen, setCreateModalOpen] = useState(false);
  const [editModalOpen, setEditModalOpen] = useState(false);
  const [deleteConfirmOpen, setDeleteConfirmOpen] = useState(false);
  const [actionInProgress, setActionInProgress] = useState(false);

  const BLANK_FORM: Partial<Tournament> = {
    name: '', game_id: '', status: 'upcoming', date: '', prize_pool: '',
    max_players: 64, duration: '1 Day', description: '', rules: '',
    entry_fee: '₦0', format: 'single_elimination', region: 'online', requires_verification: false,
  };

  // Form states for create/edit
  const [formData, setFormData] = useState<Partial<Tournament>>(BLANK_FORM);

  // Permissions
  const canView = hasPermission('tournaments.view');
  const canCreate = hasPermission('tournaments.create');
  const canEdit = hasPermission('tournaments.edit');
  const canDelete = hasPermission('tournaments.delete') || role === 'SUPER_ADMIN' || role === 'ADMIN';
  const canModerate = hasPermission('tournaments.override_results') || role === 'SUPER_ADMIN' || role === 'ADMIN';

  // Fetch tournaments
  const fetchTournaments = useCallback(async () => {
    setIsLoading(true);
    try {
      const { data, error } = await supabase
        .from('tournaments')
        .select(`
          *,
          games(id, name, icon),
          profiles!tournaments_created_by_fkey(username, avatar_url),
          organizers(name, verified_status)
        `)
        .order('created_at', { ascending: false });
      
      if (error) throw error;
      setTournaments(data as Tournament[] || []);
    } catch (err) {
      console.error('Failed to fetch tournaments:', err);
      toast.error('Failed to load tournaments');
    } finally {
      setIsLoading(false);
    }
  }, []);

  // Fetch games
  const fetchGames = useCallback(async () => {
    try {
      const { data, error } = await supabase
        .from('games')
        .select('id, name, icon, category')
        .order('name');
      
      if (error) throw error;
      setGames(data || []);
    } catch (err) {
      console.error('Failed to fetch games:', err);
    }
  }, []);

  // Fetch tournament details
  const fetchTournamentDetails = useCallback(async (tournamentId: string) => {
    try {
      const [participantsRes, disputesRes, matchesRes] = await Promise.all([
        supabase
          .from('tournament_participants')
          .select('*, profiles(username, avatar_url, gamercred:gamercred_score)')
          .eq('tournament_id', tournamentId)
          .order('joined_at', { ascending: true }),
        supabase
          .from('disputes')
          .select('*')
          .eq('tournament_id', tournamentId)
          .order('created_at', { ascending: false }),
        supabase
          .from('matches')
          .select('*')
          .eq('tournament_id', tournamentId)
          .order('round', { ascending: true }),
      ]);

      setParticipants(prev => ({ ...prev, [tournamentId]: participantsRes.data || [] }));
      // The table stores state/reason/dispute_type; the admin views read status/description/type.
      const disputeRows = ((disputesRes.data || []) as unknown as Record<string, unknown>[]).map(d => ({
        ...d,
        status: d.state === 'canceled' ? 'dismissed' : d.state === 'needs_more_info' ? 'under_review' : d.state,
        type: (d.dispute_type as string) || 'other',
        title: 'Match dispute',
        description: d.reason as string,
        reported_by: d.opened_by as string,
        priority: 'medium',
        evidence: [],
      })) as unknown as TournamentDispute[];
      setDisputes(prev => ({ ...prev, [tournamentId]: disputeRows }));
      _setMatches((prev: Record<string, TournamentMatch[]>) => ({ ...prev, [tournamentId]: matchesRes.data || [] }));

      // Calculate health
      const tournament = tournaments.find(t => t.id === tournamentId);
      if (tournament) {
        const health = calculateTournamentHealth(
          tournament,
          participantsRes.data || [],
          disputeRows,
          matchesRes.data || []
        );
        setHealthData(prev => ({ ...prev, [tournamentId]: health }));
      }
    } catch (err) {
      console.error('Failed to fetch tournament details:', err);
    }
  }, [tournaments]);

  // Initial load
  useEffect(() => {
    fetchTournaments();
    fetchGames();
  }, [fetchTournaments, fetchGames]);

  // Fetch details when tournament selected
  useEffect(() => {
    if (selectedTournament && !participants[selectedTournament.id]) {
      fetchTournamentDetails(selectedTournament.id);
    }
  }, [selectedTournament, fetchTournamentDetails, participants]);

  // Filter tournaments
  const filteredTournaments = useMemo(() => {
    let filtered = [...tournaments];
    
    // Search filter
    if (searchQuery) {
      const query = searchQuery.toLowerCase();
      filtered = filtered.filter(t => 
        t.name.toLowerCase().includes(query) ||
        t.games?.name.toLowerCase().includes(query) ||
        t.region?.toLowerCase().includes(query)
      );
    }
    
    // Status filter
    if (filters.status !== 'all') {
      filtered = filtered.filter(t => t.status === filters.status);
    }
    
    // Game filter
    if (filters.game !== 'all') {
      filtered = filtered.filter(t => t.game_id === filters.game);
    }
    
    // Region filter
    if (filters.region !== 'all') {
      filtered = filtered.filter(t => t.region === filters.region);
    }
    
    // Health status filter
    if (filters.healthStatus !== 'all') {
      filtered = filtered.filter(t => {
        const health = healthData[t.id];
        return health?.status === filters.healthStatus;
      });
    }
    
    // Fraud risk filter
    if (filters.fraudRisk !== 'all') {
      filtered = filtered.filter(t => {
        const health = healthData[t.id];
        return health?.fraud_risk === filters.fraudRisk;
      });
    }
    
    // Date range filter
    if (filters.dateRange !== 'all') {
      const now = new Date();
      filtered = filtered.filter(t => {
        const date = new Date(t.date);
        switch (filters.dateRange) {
          case 'today':
            return format(date, 'yyyy-MM-dd') === format(now, 'yyyy-MM-dd');
          case 'week':
            return differenceInDays(date, now) <= 7;
          case 'month':
            return differenceInDays(date, now) <= 30;
          case 'upcoming':
            return isFuture(date);
          default:
            return true;
        }
      });
    }
    
    // Featured only filter
    if (filters.featuredOnly) {
      filtered = filtered.filter(t => t.is_featured);
    }
    
    // Has disputes filter
    if (filters.hasDisputes !== null) {
      filtered = filtered.filter(t => {
        const hasDisputes = disputes[t.id]?.length > 0;
        return filters.hasDisputes ? hasDisputes : !hasDisputes;
      });
    }
    
    // Sort
    filtered.sort((a, b) => {
      switch (filters.sortBy) {
        case 'date_desc':
          return new Date(b.date).getTime() - new Date(a.date).getTime();
        case 'date_asc':
          return new Date(a.date).getTime() - new Date(b.date).getTime();
        case 'prize_high':
          return parseFloat(String(b.prize_pool ?? "").replace(/[^0-9.]/g, '')) - parseFloat(String(a.prize_pool ?? "").replace(/[^0-9.]/g, ''));
        case 'prize_low':
          return parseFloat(String(a.prize_pool ?? "").replace(/[^0-9.]/g, '')) - parseFloat(String(b.prize_pool ?? "").replace(/[^0-9.]/g, ''));
        case 'players_high':
          return b.current_players - a.current_players;
        case 'created_desc':
          return new Date(b.created_at).getTime() - new Date(a.created_at).getTime();
        default:
          return 0;
      }
    });
    
    return filtered;
  }, [tournaments, searchQuery, filters, healthData, disputes]);

  // KPIs
  const kpis = useMemo(() => {
    const totalPrize = tournaments.reduce((sum, t) => {
      const value = parseFloat(String(t.prize_pool ?? "").replace(/[^0-9.]/g, ''));
      return sum + (isNaN(value) ? 0 : value);
    }, 0);
    
    return {
      total: tournaments.length,
      live: tournaments.filter(t => t.status === 'ongoing').length,
      upcoming: tournaments.filter(t => t.status === 'upcoming').length,
      completed: tournaments.filter(t => t.status === 'completed').length,
      critical: Object.values(healthData).filter(h => h.status === 'critical').length,
      totalPrize,
    };
  }, [tournaments, healthData]);

  // Handle tournament actions
  const handleAction = async (action: string, data?: object) => {
    if (!selectedTournament) return;
    
    setActionInProgress(true);
    try {
      switch (action) {
        case 'edit':
          setFormData({
            name:                  selectedTournament.name,
            game_id:               selectedTournament.game_id,
            status:                selectedTournament.status,
            date:                  selectedTournament.date?.slice(0, 16) ?? '',
            end_date:              selectedTournament.end_date?.slice(0, 16) ?? '',
            prize_pool:            selectedTournament.prize_pool,
            max_players:           selectedTournament.max_players,
            duration:              selectedTournament.duration,
            description:           selectedTournament.description ?? '',
            rules:                 selectedTournament.rules ?? '',
            entry_fee:             selectedTournament.entry_fee ?? '₦0',
            format:                selectedTournament.format,
            region:                selectedTournament.region ?? 'online',
            requires_verification: selectedTournament.requires_verification,
            is_featured:           selectedTournament.is_featured,
          });
          setEditModalOpen(true);
          break;
          
        case 'lock':
          await supabase.from('tournaments').update({ status: 'locked' } as never).eq('id', selectedTournament.id);
          await writeAudit(
            { actor_id: profile?.id || 'unknown', actor_email: profile?.email || 'unknown', actor_role: role || 'admin' },
            { action: 'lock_tournament', category: 'tournament', target_id: selectedTournament.id }
          );
          toast.success('Tournament locked');
          fetchTournaments();
          break;
          
        case 'unlock':
          await supabase.from('tournaments').update({ status: 'ongoing' } as never).eq('id', selectedTournament.id);
          await writeAudit(
            { actor_id: profile?.id || 'unknown', actor_email: profile?.email || 'unknown', actor_role: role || 'admin' },
            { action: 'unlock_tournament', category: 'tournament', target_id: selectedTournament.id }
          );
          toast.success('Tournament unlocked');
          fetchTournaments();
          break;
          
        case 'cancel':
          await supabase.from('tournaments').update({ status: 'cancelled' } as never).eq('id', selectedTournament.id);
          await writeAudit(
            { actor_id: profile?.id || 'unknown', actor_email: profile?.email || 'unknown', actor_role: role || 'admin' },
            { action: 'cancel_tournament', category: 'tournament', target_id: selectedTournament.id }
          );
          toast.success('Tournament cancelled');
          fetchTournaments();
          break;
          
        case 'delete':
          setDeleteConfirmOpen(true);
          break;
          
        case 'confirm_delete':
          await supabase.from('tournaments').delete().eq('id', selectedTournament.id);
          await writeAudit(
            { actor_id: profile?.id || 'unknown', actor_email: profile?.email || 'unknown', actor_role: role || 'admin' },
            { action: 'delete_tournament', category: 'tournament', target_id: selectedTournament.id }
          );
          toast.success('Tournament deleted');
          setDeleteConfirmOpen(false);
          setIsDetailOpen(false);
          fetchTournaments();
          break;
          
        case 'view_public':
          navigate(`/tournaments/${selectedTournament.id}`);
          break;
          
        case 'dismiss_dispute':
          if (data && 'disputeId' in data) {
            const { error } = await supabase.from('disputes')
              .update({ state: 'canceled', resolved_by: profile?.id, resolved_at: new Date().toISOString() } as never)
              .eq('id', data.disputeId as string);
            if (error) throw error;
            toast.success('Dispute dismissed');
            fetchTournamentDetails(selectedTournament.id);
          }
          break;
          
        case 'resolve_dispute':
          if (data && 'disputeId' in data && 'resolution' in data) {
            const { error } = await supabase.from('disputes')
              .update({
                state: 'resolved',
                resolution: data.resolution,
                resolved_by: profile?.id,
                resolved_at: new Date().toISOString(),
              } as never)
              .eq('id', data.disputeId as string);
            if (error) throw error;
            await writeAudit(
            { actor_id: profile?.id || 'unknown', actor_email: profile?.email || 'unknown', actor_role: role || 'admin' },
            { action: 'resolve_dispute', category: 'tournament', target_id: data.disputeId as string, metadata: { resolution: data.resolution } }
          );
            toast.success('Dispute resolved');
            fetchTournamentDetails(selectedTournament.id);
          }
          break;
      }
    } catch (err) {
      console.error('Action failed:', err);
      toast.error('Action failed');
    } finally {
      setActionInProgress(false);
    }
  };

  // Handle create tournament
  const handleCreate = async () => {
    if (!formData.name || !formData.game_id || !formData.date) {
      toast.error('Please fill in all required fields');
      return;
    }
    
    setActionInProgress(true);
    try {
      const { data, error } = await supabase.from('tournaments').insert({
        ...formData,
        created_at: new Date().toISOString(),
        current_players: 0,
      } as never).select().single();
      
      if (error) throw error;
      
      await writeAudit(
        { actor_id: profile?.id || 'unknown', actor_email: profile?.email || 'unknown', actor_role: role || 'admin' },
        { action: 'create_tournament', category: 'tournament', target_id: (data as { id: string }).id, metadata: { name: formData.name } }
      );
      toast.success('Tournament created successfully');
      setCreateModalOpen(false);
      setFormData(BLANK_FORM);
      fetchTournaments();
    } catch (err) {
      console.error('Failed to create tournament:', err);
      toast.error('Failed to create tournament');
    } finally {
      setActionInProgress(false);
    }
  };

  // Handle update tournament
  const handleUpdate = async () => {
    if (!selectedTournament) return;
    if (!formData.name || !formData.game_id || !formData.date) {
      toast.error('Please fill in all required fields');
      return;
    }
    setActionInProgress(true);
    try {
      const { error } = await supabase.from('tournaments')
        .update(formData as never)
        .eq('id', selectedTournament.id);
      if (error) throw error;
      await writeAudit(
        { actor_id: profile?.id || 'unknown', actor_email: profile?.email || 'unknown', actor_role: role || 'admin' },
        { action: 'edit_tournament', category: 'tournament', target_id: selectedTournament.id, metadata: { name: formData.name } }
      );
      toast.success('Tournament updated');
      setEditModalOpen(false);
      setFormData(BLANK_FORM);
      fetchTournaments();
    } catch (err) {
      console.error('Failed to update tournament:', err);
      toast.error('Failed to update tournament');
    } finally {
      setActionInProgress(false);
    }
  };

  if (!canView) {
    return (
      <div className="p-8 text-center">
        <ShieldAlert className="w-12 h-12 mx-auto mb-4 text-red-400" />
        <h2 className="text-xl font-bold text-white mb-2">Access Denied</h2>
        <p className="text-muted-foreground">You don't have permission to view tournaments.</p>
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
          <h1 className="font-orbitron text-2xl font-black text-white mb-1">Tournament Management</h1>
          <p className="text-muted-foreground text-sm">
            {kpis.total} total • {kpis.live} live • {kpis.upcoming} upcoming • {kpis.critical} critical health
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
            onClick={fetchTournaments}
            disabled={isLoading}
            aria-label="Refresh tournaments"
            className="border-border hover:bg-muted"
          >
            <RefreshCw className={cn("w-4 h-4", isLoading && "animate-spin")} />
          </Button>
          {canCreate && (
            <Button
              size="sm"
              onClick={() => setCreateModalOpen(true)}
              className="bg-primary hover:opacity-90"
            >
              <Plus className="w-4 h-4 mr-1" />
              Create Tournament
            </Button>
          )}
        </div>
      </motion.div>

      {/* KPI Cards */}
      <div className="grid grid-cols-2 md:grid-cols-4 lg:grid-cols-6 gap-3">
        {[
          { label: 'Total', value: kpis.total, icon: Trophy, color: 'cyan' },
          { label: 'Live', value: kpis.live, icon: Flame, color: 'red' },
          { label: 'Upcoming', value: kpis.upcoming, icon: Calendar, color: 'purple' },
          { label: 'Completed', value: kpis.completed, icon: CheckCircle2, color: 'green' },
          { label: 'Critical', value: kpis.critical, icon: AlertOctagon, color: 'orange' },
          { label: 'Prize Pool', value: `₦${Math.round(kpis.totalPrize / 1000).toLocaleString()}K`, icon: DollarSign, color: 'yellow' },
        ].map(({ label, value, icon: Icon, color }) => (
          <Card key={label} className="bg-card border-border">
            <CardContent className="p-4 flex items-center gap-3">
              <Icon className={cn("w-5 h-5", `text-${color}-400`)} />
              <div>
                <p className="text-lg font-bold text-white">{value}</p>
                <p className="text-[11px] text-muted-foreground">{label}</p>
              </div>
            </CardContent>
          </Card>
        ))}
      </div>

      {/* Search and Filters */}
      <div className="space-y-4">
        <div className="relative">
          <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-muted-foreground" />
          <Input
            aria-label="Search tournaments"
            placeholder="Search tournaments by name, game, or region..."
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            className="pl-10 bg-card border-border"
          />
        </div>
        
        <FilterPanel
          filters={filters}
          onChange={setFilters}
          games={games}
          isOpen={showFilters}
        />
      </div>

      {/* Tournament List */}
      {isLoading ? (
        <div className="space-y-2">
          {[...Array(4)].map((_, i) => (
            <Skeleton key={i} className="h-24 rounded-xl" />
          ))}
        </div>
      ) : filteredTournaments.length === 0 ? (
        <div className="text-center py-12">
          <Trophy className="w-16 h-16 mx-auto mb-4 text-slate-700" />
          <h2 className="text-lg font-medium text-white mb-2">No tournaments found</h2>
          <p className="text-muted-foreground">Try adjusting your filters or search query</p>
        </div>
      ) : (
        <div className="space-y-2">
          <AnimatePresence>
            {filteredTournaments.map((tournament, index) => {
              const health = healthData[tournament.id];
              const tournamentDisputes = disputes[tournament.id] || [];
              
              return (
                <motion.div
                  key={tournament.id}
                  initial={{ opacity: 0, x: -16 }}
                  animate={{ opacity: 1, x: 0 }}
                  exit={{ opacity: 0, x: 16 }}
                  transition={{ delay: index * 0.03 }}
                >
                  <Card 
                    className="bg-card border-border hover:border-border transition-colors cursor-pointer"
                    onClick={() => {
                      setSelectedTournament(tournament);
                      setIsDetailOpen(true);
                    }}
                  >
                    <CardContent className="p-4">
                      <div className="flex items-center gap-4">
                        {/* Game Icon */}
                        <div className="text-3xl flex-shrink-0">
                          {tournament.games?.icon || '🎮'}
                        </div>
                        
                        {/* Tournament Info */}
                        <div className="flex-1 min-w-0">
                          <div className="flex items-center gap-2 mb-1">
                            <h2 className="font-orbitron font-bold text-white truncate">
                              {tournament.name}
                            </h2>
                            {tournament.is_featured && (
                              <Crown className="w-4 h-4 text-yellow-400" />
                            )}
                          </div>
                          <div className="flex flex-wrap items-center gap-3 text-xs text-muted-foreground">
                            <span>{tournament.games?.name}</span>
                            <span>•</span>
                            <span className="flex items-center gap-1">
                              <DollarSign className="w-3 h-3" />
                              {tournament.prize_pool}
                            </span>
                            <span>•</span>
                            <span className="flex items-center gap-1">
                              <Users className="w-3 h-3" />
                              {tournament.current_players}/{tournament.max_players}
                            </span>
                            <span>•</span>
                            <span className="flex items-center gap-1">
                              <Clock className="w-3 h-3" />
                              {tournament.duration}
                            </span>
                            <span>•</span>
                            <span>{format(new Date(tournament.date), 'MMM d, yyyy')}</span>
                          </div>
                        </div>
                        
                        {/* Status Badges */}
                        <div className="flex flex-col items-end gap-2">
                          <StatusBadge status={tournament.status} />
                          {health && <HealthBadge health={health} />}
                          {tournamentDisputes.length > 0 && (
                            <DisputeBadge count={tournamentDisputes.length} />
                          )}
                        </div>
                        
                        {/* Actions */}
                        <div className="flex items-center gap-1">
                          <Button
                            size="sm"
                            variant="ghost"
                            onClick={(e) => {
                              e.stopPropagation();
                              setSelectedTournament(tournament);
                              setIsDetailOpen(true);
                            }}
                            className="text-muted-foreground hover:text-white"
                          >
                            <ChevronRight className="w-5 h-5" />
                          </Button>
                        </div>
                      </div>
                    </CardContent>
                  </Card>
                </motion.div>
              );
            })}
          </AnimatePresence>
        </div>
      )}

      {/* Tournament Detail Sheet */}
      <TournamentDetailSheet
        tournament={selectedTournament}
        health={selectedTournament ? healthData[selectedTournament.id] || null : null}
        participants={selectedTournament ? participants[selectedTournament.id] || [] : []}
        disputes={selectedTournament ? disputes[selectedTournament.id] || [] : []}
        isOpen={isDetailOpen}
        onClose={() => setIsDetailOpen(false)}
        onAction={handleAction}
        canEdit={canEdit}
        canDelete={canDelete}
        canModerate={canModerate}
      />

      {/* Create Tournament Modal */}
      <CreateTournamentDialog open={createModalOpen} onOpenChange={setCreateModalOpen} formData={formData} setFormData={setFormData} games={games} actionInProgress={actionInProgress} handleCreate={handleCreate} />

      {/* Delete Confirmation */}
      <Dialog open={deleteConfirmOpen} onOpenChange={setDeleteConfirmOpen}>
        <DialogContent className="bg-card border-border">
          <DialogHeader>
            <DialogTitle className="font-orbitron text-red-400 flex items-center gap-2">
              <AlertTriangle className="w-5 h-5" />
              Delete Tournament
            </DialogTitle>
            <DialogDescription className="text-muted-foreground">
              Are you sure you want to delete <strong>{selectedTournament?.name}</strong>? This action cannot be undone and will remove all associated data including participants, matches, and disputes.
            </DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button
              variant="outline"
              onClick={() => setDeleteConfirmOpen(false)}
              className="border-border"
            >
              Cancel
            </Button>
            <Button
              variant="destructive"
              onClick={() => handleAction('confirm_delete')}
              disabled={actionInProgress}
            >
              {actionInProgress ? <Loader2 className="w-4 h-4 animate-spin mr-1" /> : <Trash2 className="w-4 h-4 mr-1" />}
              Delete Tournament
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Edit Tournament Modal */}
      <EditTournamentDialog open={editModalOpen} onOpenChange={(o) => { if (!o) { setEditModalOpen(false); setFormData(BLANK_FORM); } }} formData={formData} setFormData={setFormData} games={games} selectedTournament={selectedTournament} actionInProgress={actionInProgress} handleUpdate={handleUpdate} />
    </div>
  );
}