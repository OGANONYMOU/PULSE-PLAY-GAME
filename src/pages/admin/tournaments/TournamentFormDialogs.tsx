import { Plus, Edit3, Loader2 } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription, DialogFooter } from '@/components/ui/dialog';
import { Textarea } from '@/components/ui/textarea';
import { type Game, type Tournament, type TournamentStatus } from './types';

export function CreateTournamentDialog({ open, onOpenChange, formData, setFormData, games, actionInProgress, handleCreate }: { open: boolean; onOpenChange: (open: boolean) => void; formData: Partial<Tournament>; setFormData: React.Dispatch<React.SetStateAction<Partial<Tournament>>>; games: Game[]; actionInProgress: boolean; handleCreate: () => void | Promise<void> }): React.ReactElement {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
        <DialogContent className="bg-card border-border max-w-2xl max-h-[90vh] overflow-y-auto">
          <DialogHeader>
            <DialogTitle className="font-orbitron text-white">Create Tournament</DialogTitle>
            <DialogDescription className="text-muted-foreground">
              Create a new tournament. All fields marked with * are required.
            </DialogDescription>
          </DialogHeader>
          
          <div className="grid grid-cols-2 gap-4 py-4">
            <div className="col-span-2 space-y-2">
              <label className="text-sm text-muted-foreground">Tournament Name *</label>
              <Input
                value={formData.name}
                onChange={(e) => setFormData({ ...formData, name: e.target.value })}
                placeholder="e.g., eFootball Premier League Season 1"
                className="bg-card border-border"
              />
            </div>
            
            <div className="space-y-2">
              <label className="text-sm text-muted-foreground">Game *</label>
              <Select
                value={formData.game_id}
                onValueChange={(v) => setFormData({ ...formData, game_id: v })}
              >
                <SelectTrigger className="bg-card border-border">
                  <SelectValue placeholder="Select game" />
                </SelectTrigger>
                <SelectContent className="bg-card border-border">
                  {games.map(g => (
                    <SelectItem key={g.id} value={g.id}>
                      {g.icon} {g.name}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            
            <div className="space-y-2">
              <label className="text-sm text-muted-foreground">Date & Time *</label>
              <Input
                type="datetime-local"
                value={formData.date}
                onChange={(e) => setFormData({ ...formData, date: e.target.value })}
                className="bg-card border-border"
              />
            </div>
            
            <div className="space-y-2">
              <label className="text-sm text-muted-foreground">Prize Pool *</label>
              <Input
                value={formData.prize_pool}
                onChange={(e) => setFormData({ ...formData, prize_pool: e.target.value })}
                placeholder="e.g., ₦500,000"
                className="bg-card border-border"
              />
            </div>
            
            <div className="space-y-2">
              <label className="text-sm text-muted-foreground">Max Players</label>
              <Input
                type="number"
                value={formData.max_players}
                onChange={(e) => setFormData({ ...formData, max_players: parseInt(e.target.value) })}
                className="bg-card border-border"
              />
            </div>
            
            <div className="space-y-2">
              <label className="text-sm text-muted-foreground">Duration</label>
              <Select
                value={formData.duration}
                onValueChange={(v) => setFormData({ ...formData, duration: v })}
              >
                <SelectTrigger className="bg-card border-border">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent className="bg-card border-border">
                  <SelectItem value="1 Day">1 Day</SelectItem>
                  <SelectItem value="2 Days">2 Days</SelectItem>
                  <SelectItem value="3 Days">3 Days</SelectItem>
                  <SelectItem value="1 Week">1 Week</SelectItem>
                  <SelectItem value="2 Weeks">2 Weeks</SelectItem>
                </SelectContent>
              </Select>
            </div>
            
            <div className="space-y-2">
              <label className="text-sm text-muted-foreground">Format</label>
              <Select
                value={formData.format}
                onValueChange={(v) => setFormData({ ...formData, format: v })}
              >
                <SelectTrigger className="bg-card border-border">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent className="bg-card border-border">
                  <SelectItem value="single_elimination">Single Elimination</SelectItem>
                  <SelectItem value="double_elimination">Double Elimination</SelectItem>
                  <SelectItem value="round_robin">Round Robin</SelectItem>
                  <SelectItem value="swiss">Swiss</SelectItem>
                  <SelectItem value="bracket">Bracket</SelectItem>
                </SelectContent>
              </Select>
            </div>
            
            <div className="space-y-2">
              <label className="text-sm text-muted-foreground">Region</label>
              <Select
                value={formData.region || undefined}
                onValueChange={(v) => setFormData({ ...formData, region: v })}
              >
                <SelectTrigger className="bg-card border-border">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent className="bg-card border-border">
                  <SelectItem value="online">Online</SelectItem>
                  <SelectItem value="lagos">Lagos</SelectItem>
                  <SelectItem value="abuja">Abuja</SelectItem>
                  <SelectItem value="port-harcourt">Port Harcourt</SelectItem>
                  <SelectItem value="ibadan">Ibadan</SelectItem>
                  <SelectItem value="kano">Kano</SelectItem>
                </SelectContent>
              </Select>
            </div>
            
            <div className="col-span-2 space-y-2">
              <label className="text-sm text-muted-foreground">Description</label>
              <Textarea
                value={formData.description || undefined}
                onChange={(e) => setFormData({ ...formData, description: e.target.value })}
                placeholder="Describe the tournament..."
                className="bg-card border-border min-h-[80px]"
              />
            </div>
            
            <div className="col-span-2 space-y-2">
              <label className="text-sm text-muted-foreground">Rules</label>
              <Textarea
                value={formData.rules || undefined}
                onChange={(e) => setFormData({ ...formData, rules: e.target.value })}
                placeholder="Tournament rules and regulations..."
                className="bg-card border-border min-h-[80px]"
              />
            </div>
          </div>
          
          <DialogFooter>
            <Button
              variant="outline"
              onClick={() => onOpenChange(false)}
              className="border-border"
            >
              Cancel
            </Button>
            <Button
              onClick={handleCreate}
              disabled={actionInProgress}
              className="bg-primary hover:opacity-90"
            >
              {actionInProgress ? (
                <Loader2 className="w-4 h-4 animate-spin mr-1" />
              ) : (
                <Plus className="w-4 h-4 mr-1" />
              )}
              Create Tournament
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
  );
}

export function EditTournamentDialog({ open, onOpenChange, formData, setFormData, games, selectedTournament, actionInProgress, handleUpdate }: { open: boolean; onOpenChange: (open: boolean) => void; formData: Partial<Tournament>; setFormData: React.Dispatch<React.SetStateAction<Partial<Tournament>>>; games: Game[]; selectedTournament: Tournament | null; actionInProgress: boolean; handleUpdate: () => void | Promise<void> }): React.ReactElement {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
        <DialogContent className="bg-card border-border max-w-2xl max-h-[90vh] overflow-y-auto">
          <DialogHeader>
            <DialogTitle className="font-orbitron text-white flex items-center gap-2">
              <Edit3 className="w-5 h-5 text-cyan-400" />
              Edit Tournament
            </DialogTitle>
            <DialogDescription className="text-muted-foreground">
              Update details for <strong>{selectedTournament?.name}</strong>.
            </DialogDescription>
          </DialogHeader>

          <div className="grid grid-cols-2 gap-4 py-4">
            <div className="col-span-2 space-y-2">
              <label className="text-sm text-muted-foreground">Tournament Name *</label>
              <Input value={formData.name} onChange={e => setFormData({ ...formData, name: e.target.value })}
                placeholder="e.g., eFootball Premier League Season 1" className="bg-card border-border" />
            </div>

            <div className="space-y-2">
              <label className="text-sm text-muted-foreground">Game *</label>
              <Select value={formData.game_id} onValueChange={v => setFormData({ ...formData, game_id: v })}>
                <SelectTrigger className="bg-card border-border"><SelectValue placeholder="Select game" /></SelectTrigger>
                <SelectContent className="bg-card border-border">
                  {games.map(g => <SelectItem key={g.id} value={g.id}>{g.icon} {g.name}</SelectItem>)}
                </SelectContent>
              </Select>
            </div>

            <div className="space-y-2">
              <label className="text-sm text-muted-foreground">Status</label>
              <Select value={formData.status} onValueChange={v => setFormData({ ...formData, status: v as TournamentStatus })}>
                <SelectTrigger className="bg-card border-border"><SelectValue /></SelectTrigger>
                <SelectContent className="bg-card border-border">
                  <SelectItem value="upcoming">Upcoming</SelectItem>
                  <SelectItem value="ongoing">Ongoing</SelectItem>
                  <SelectItem value="completed">Completed</SelectItem>
                  <SelectItem value="cancelled">Cancelled</SelectItem>
                  <SelectItem value="locked">Locked</SelectItem>
                </SelectContent>
              </Select>
            </div>

            <div className="space-y-2">
              <label className="text-sm text-muted-foreground">Start Date & Time *</label>
              <Input type="datetime-local" value={formData.date as string}
                onChange={e => setFormData({ ...formData, date: e.target.value })} className="bg-card border-border" />
            </div>

            <div className="space-y-2">
              <label className="text-sm text-muted-foreground">End Date & Time</label>
              <Input type="datetime-local" value={(formData.end_date as string) ?? ''}
                onChange={e => setFormData({ ...formData, end_date: e.target.value || null })} className="bg-card border-border" />
            </div>

            <div className="space-y-2">
              <label className="text-sm text-muted-foreground">Prize Pool *</label>
              <Input value={formData.prize_pool} onChange={e => setFormData({ ...formData, prize_pool: e.target.value })}
                placeholder="e.g., ₦500,000" className="bg-card border-border" />
            </div>

            <div className="space-y-2">
              <label className="text-sm text-muted-foreground">Max Players</label>
              <Input type="number" value={formData.max_players}
                onChange={e => setFormData({ ...formData, max_players: parseInt(e.target.value) })} className="bg-card border-border" />
            </div>

            <div className="space-y-2">
              <label className="text-sm text-muted-foreground">Duration</label>
              <Select value={formData.duration} onValueChange={v => setFormData({ ...formData, duration: v })}>
                <SelectTrigger className="bg-card border-border"><SelectValue /></SelectTrigger>
                <SelectContent className="bg-card border-border">
                  <SelectItem value="1 Day">1 Day</SelectItem>
                  <SelectItem value="2 Days">2 Days</SelectItem>
                  <SelectItem value="3 Days">3 Days</SelectItem>
                  <SelectItem value="1 Week">1 Week</SelectItem>
                  <SelectItem value="2 Weeks">2 Weeks</SelectItem>
                </SelectContent>
              </Select>
            </div>

            <div className="space-y-2">
              <label className="text-sm text-muted-foreground">Format</label>
              <Select value={formData.format} onValueChange={v => setFormData({ ...formData, format: v })}>
                <SelectTrigger className="bg-card border-border"><SelectValue /></SelectTrigger>
                <SelectContent className="bg-card border-border">
                  <SelectItem value="single_elimination">Single Elimination</SelectItem>
                  <SelectItem value="double_elimination">Double Elimination</SelectItem>
                  <SelectItem value="round_robin">Round Robin</SelectItem>
                  <SelectItem value="swiss">Swiss</SelectItem>
                  <SelectItem value="bracket">Bracket</SelectItem>
                </SelectContent>
              </Select>
            </div>

            <div className="space-y-2">
              <label className="text-sm text-muted-foreground">Region</label>
              <Select value={formData.region ?? 'online'} onValueChange={v => setFormData({ ...formData, region: v })}>
                <SelectTrigger className="bg-card border-border"><SelectValue /></SelectTrigger>
                <SelectContent className="bg-card border-border">
                  <SelectItem value="online">Online</SelectItem>
                  <SelectItem value="lagos">Lagos</SelectItem>
                  <SelectItem value="abuja">Abuja</SelectItem>
                  <SelectItem value="port-harcourt">Port Harcourt</SelectItem>
                  <SelectItem value="ibadan">Ibadan</SelectItem>
                  <SelectItem value="kano">Kano</SelectItem>
                </SelectContent>
              </Select>
            </div>

            <div className="space-y-2">
              <label className="text-sm text-muted-foreground">Entry Fee</label>
              <Input value={formData.entry_fee ?? ''} onChange={e => setFormData({ ...formData, entry_fee: e.target.value })}
                placeholder="e.g., ₦500 or Free" className="bg-card border-border" />
            </div>

            <div className="col-span-2 space-y-2">
              <label className="text-sm text-muted-foreground">Description</label>
              <Textarea value={formData.description ?? ''} onChange={e => setFormData({ ...formData, description: e.target.value })}
                placeholder="Describe the tournament..." className="bg-card border-border min-h-[80px]" />
            </div>

            <div className="col-span-2 space-y-2">
              <label className="text-sm text-muted-foreground">Rules</label>
              <Textarea value={formData.rules ?? ''} onChange={e => setFormData({ ...formData, rules: e.target.value })}
                placeholder="Tournament rules and regulations..." className="bg-card border-border min-h-[80px]" />
            </div>

            <div className="col-span-2 flex items-center gap-3">
              <input type="checkbox" id="edit-featured" checked={!!formData.is_featured}
                onChange={e => setFormData({ ...formData, is_featured: e.target.checked })}
                className="w-4 h-4 accent-cyan-500" />
              <label htmlFor="edit-featured" className="text-sm text-muted-foreground">Featured tournament</label>
              <input type="checkbox" id="edit-verify" checked={!!formData.requires_verification}
                onChange={e => setFormData({ ...formData, requires_verification: e.target.checked })}
                className="w-4 h-4 accent-cyan-500 ml-4" />
              <label htmlFor="edit-verify" className="text-sm text-muted-foreground">Requires verification</label>
            </div>
          </div>

          <DialogFooter>
            <Button variant="outline" onClick={() => onOpenChange(false)} className="border-border">
              Cancel
            </Button>
            <Button onClick={handleUpdate} disabled={actionInProgress}
              className="bg-primary hover:opacity-90">
              {actionInProgress ? <Loader2 className="w-4 h-4 animate-spin mr-1" /> : <Edit3 className="w-4 h-4 mr-1" />}
              Save Changes
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
  );
}
