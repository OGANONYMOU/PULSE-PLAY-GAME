import { motion, AnimatePresence } from 'framer-motion';
import { Flag, Crown } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { type Game, type TournamentFilters } from './types';

export function FilterPanel({
  filters,
  onChange,
  games,
  isOpen,
}: {
  filters: TournamentFilters;
  onChange: (filters: TournamentFilters) => void;
  games: Game[];
  isOpen: boolean;
}) {
  return (
    <AnimatePresence>
      {isOpen && (
        <motion.div
          initial={{ height: 0, opacity: 0 }}
          animate={{ height: 'auto', opacity: 1 }}
          exit={{ height: 0, opacity: 0 }}
          className="overflow-hidden border-b border-border"
        >
          <div className="p-4 space-y-4 bg-card">
            <div className="grid grid-cols-1 md:grid-cols-3 lg:grid-cols-4 gap-4">
              <div className="space-y-2">
                <label className="text-xs text-muted-foreground uppercase tracking-wider">Status</label>
                <Select value={filters.status} onValueChange={(v) => onChange({ ...filters, status: v as TournamentFilters['status'] })}>
                  <SelectTrigger className="bg-muted border-border">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent className="bg-card border-border">
                    <SelectItem value="all">All Statuses</SelectItem>
                    <SelectItem value="upcoming">Upcoming</SelectItem>
                    <SelectItem value="ongoing">Live</SelectItem>
                    <SelectItem value="completed">Completed</SelectItem>
                    <SelectItem value="cancelled">Cancelled</SelectItem>
                    <SelectItem value="locked">Locked</SelectItem>
                  </SelectContent>
                </Select>
              </div>

              <div className="space-y-2">
                <label className="text-xs text-muted-foreground uppercase tracking-wider">Game</label>
                <Select value={filters.game} onValueChange={(v) => onChange({ ...filters, game: v })}>
                  <SelectTrigger className="bg-muted border-border">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent className="bg-card border-border">
                    <SelectItem value="all">All Games</SelectItem>
                    {games.map(g => (
                      <SelectItem key={g.id} value={g.id}>{g.icon} {g.name}</SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>

              <div className="space-y-2">
                <label className="text-xs text-muted-foreground uppercase tracking-wider">Health Status</label>
                <Select value={filters.healthStatus} onValueChange={(v) => onChange({ ...filters, healthStatus: v as TournamentFilters['healthStatus'] })}>
                  <SelectTrigger className="bg-muted border-border">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent className="bg-card border-border">
                    <SelectItem value="all">All Health</SelectItem>
                    <SelectItem value="healthy">Healthy</SelectItem>
                    <SelectItem value="warning">Warning</SelectItem>
                    <SelectItem value="critical">Critical</SelectItem>
                    <SelectItem value="suspended">Suspended</SelectItem>
                  </SelectContent>
                </Select>
              </div>

              <div className="space-y-2">
                <label className="text-xs text-muted-foreground uppercase tracking-wider">Fraud Risk</label>
                <Select value={filters.fraudRisk} onValueChange={(v) => onChange({ ...filters, fraudRisk: v as TournamentFilters['fraudRisk'] })}>
                  <SelectTrigger className="bg-muted border-border">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent className="bg-card border-border">
                    <SelectItem value="all">All Risks</SelectItem>
                    <SelectItem value="none">No Risk</SelectItem>
                    <SelectItem value="low">Low Risk</SelectItem>
                    <SelectItem value="medium">Medium Risk</SelectItem>
                    <SelectItem value="high">High Risk</SelectItem>
                  </SelectContent>
                </Select>
              </div>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
              <div className="space-y-2">
                <label className="text-xs text-muted-foreground uppercase tracking-wider">Date Range</label>
                <Select value={filters.dateRange} onValueChange={(v) => onChange({ ...filters, dateRange: v as TournamentFilters['dateRange'] })}>
                  <SelectTrigger className="bg-muted border-border">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent className="bg-card border-border">
                    <SelectItem value="all">All Time</SelectItem>
                    <SelectItem value="today">Today</SelectItem>
                    <SelectItem value="week">This Week</SelectItem>
                    <SelectItem value="month">This Month</SelectItem>
                    <SelectItem value="upcoming">Upcoming Only</SelectItem>
                  </SelectContent>
                </Select>
              </div>

              <div className="space-y-2">
                <label className="text-xs text-muted-foreground uppercase tracking-wider">Sort By</label>
                <Select value={filters.sortBy} onValueChange={(v) => onChange({ ...filters, sortBy: v as TournamentFilters['sortBy'] })}>
                  <SelectTrigger className="bg-muted border-border">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent className="bg-card border-border">
                    <SelectItem value="date_desc">Date (Newest)</SelectItem>
                    <SelectItem value="date_asc">Date (Oldest)</SelectItem>
                    <SelectItem value="prize_high">Prize (High-Low)</SelectItem>
                    <SelectItem value="prize_low">Prize (Low-High)</SelectItem>
                    <SelectItem value="players_high">Most Players</SelectItem>
                    <SelectItem value="created_desc">Recently Created</SelectItem>
                  </SelectContent>
                </Select>
              </div>

              <div className="space-y-2">
                <label className="text-xs text-muted-foreground uppercase tracking-wider">Region</label>
                <Select value={filters.region} onValueChange={(v) => onChange({ ...filters, region: v })}>
                  <SelectTrigger className="bg-muted border-border">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent className="bg-card border-border">
                    <SelectItem value="all">All Regions</SelectItem>
                    <SelectItem value="lagos">Lagos</SelectItem>
                    <SelectItem value="abuja">Abuja</SelectItem>
                    <SelectItem value="port-harcourt">Port Harcourt</SelectItem>
                    <SelectItem value="ibadan">Ibadan</SelectItem>
                    <SelectItem value="kano">Kano</SelectItem>
                    <SelectItem value="online">Online</SelectItem>
                  </SelectContent>
                </Select>
              </div>
            </div>

            <div className="flex flex-wrap gap-3">
              <Button
                variant={filters.hasDisputes === true ? 'default' : 'outline'}
                size="sm"
                onClick={() => onChange({ ...filters, hasDisputes: filters.hasDisputes === true ? null : true })}
                className={filters.hasDisputes === true ? 'bg-red-500/20 text-red-400 border-red-500/30' : ''}
              >
                <Flag className="w-4 h-4 mr-1" />
                Has Disputes
              </Button>
              <Button
                variant={filters.featuredOnly ? 'default' : 'outline'}
                size="sm"
                onClick={() => onChange({ ...filters, featuredOnly: !filters.featuredOnly })}
                className={filters.featuredOnly ? 'bg-cyan-500/20 text-cyan-400 border-cyan-500/30' : ''}
              >
                <Crown className="w-4 h-4 mr-1" />
                Featured Only
              </Button>
            </div>
          </div>
        </motion.div>
      )}
    </AnimatePresence>
  );
}

// ═══════════════════════════════════════════════════════════════════════════════
// TOURNAMENT DETAIL SHEET
// ═══════════════════════════════════════════════════════════════════════════════

