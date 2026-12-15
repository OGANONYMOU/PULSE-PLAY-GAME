import { useState } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import { Ban, UserCheck, AlertTriangle, CheckCircle2, Flag, Lock, Unlock, UserMinus, UserPlus, Loader2, Skull } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription, DialogFooter } from '@/components/ui/dialog';
import { Slider } from '@/components/ui/slider';
import { Textarea } from '@/components/ui/textarea';
import { cn } from '@/lib/utils';
import { type ExtendedUser, type UserFilters } from './types';

export function FilterPanel({ 
  filters, 
  onChange,
  isOpen,
}: { 
  filters: UserFilters; 
  onChange: (filters: UserFilters) => void;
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
            <div className="grid grid-cols-1 md:grid-cols-4 gap-4">
              <div className="space-y-2">
                <label className="text-xs text-muted-foreground uppercase tracking-wider">Role</label>
                <Select value={filters.role} onValueChange={(v) => onChange({ ...filters, role: v })}>
                  <SelectTrigger className="bg-muted border-border">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent className="bg-card border-border">
                    <SelectItem value="all">All Roles</SelectItem>
                    <SelectItem value="USER">User</SelectItem>
                    <SelectItem value="MODERATOR">Moderator</SelectItem>
                    <SelectItem value="ADMIN">Admin</SelectItem>
                    <SelectItem value="SUPER_ADMIN">Super Admin</SelectItem>
                  </SelectContent>
                </Select>
              </div>

              <div className="space-y-2">
                <label className="text-xs text-muted-foreground uppercase tracking-wider">Status</label>
                <Select value={filters.status} onValueChange={(v) => onChange({ ...filters, status: v as UserFilters['status'] })}>
                  <SelectTrigger className="bg-muted border-border">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent className="bg-card border-border">
                    <SelectItem value="all">All Statuses</SelectItem>
                    <SelectItem value="active">Active</SelectItem>
                    <SelectItem value="inactive">Inactive</SelectItem>
                    <SelectItem value="banned">Banned</SelectItem>
                    <SelectItem value="muted">Muted</SelectItem>
                    <SelectItem value="suspended">Suspended</SelectItem>
                  </SelectContent>
                </Select>
              </div>

              <div className="space-y-2">
                <label className="text-xs text-muted-foreground uppercase tracking-wider">Risk Level</label>
                <Select value={filters.riskLevel} onValueChange={(v) => onChange({ ...filters, riskLevel: v as UserFilters['riskLevel'] })}>
                  <SelectTrigger className="bg-muted border-border">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent className="bg-card border-border">
                    <SelectItem value="all">All Levels</SelectItem>
                    <SelectItem value="low">Low</SelectItem>
                    <SelectItem value="medium">Medium</SelectItem>
                    <SelectItem value="high">High</SelectItem>
                    <SelectItem value="critical">Critical</SelectItem>
                  </SelectContent>
                </Select>
              </div>

              <div className="space-y-2">
                <label className="text-xs text-muted-foreground uppercase tracking-wider">Sort By</label>
                <Select value={filters.sortBy} onValueChange={(v) => onChange({ ...filters, sortBy: v as UserFilters['sortBy'] })}>
                  <SelectTrigger className="bg-muted border-border">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent className="bg-card border-border">
                    <SelectItem value="created_desc">Newest First</SelectItem>
                    <SelectItem value="created_asc">Oldest First</SelectItem>
                    <SelectItem value="last_active">Last Active</SelectItem>
                    <SelectItem value="gamercred_high">Highest GamerCred</SelectItem>
                    <SelectItem value="gamercred_low">Lowest GamerCred</SelectItem>
                    <SelectItem value="risk_high">Highest Risk</SelectItem>
                  </SelectContent>
                </Select>
              </div>
            </div>

            <div className="space-y-2">
              <label className="text-xs text-muted-foreground uppercase tracking-wider">
                GamerCred Range: {filters.minGamerCred} - {filters.maxGamerCred}
              </label>
              <Slider
                value={[filters.minGamerCred, filters.maxGamerCred]}
                onValueChange={([min, max]) => onChange({ ...filters, minGamerCred: min, maxGamerCred: max })}
                max={1000}
                step={10}
                className="w-full"
              />
            </div>

            <div className="flex flex-wrap gap-3">
              <Button
                variant={filters.verifiedOnly ? 'default' : 'outline'}
                size="sm"
                onClick={() => onChange({ ...filters, verifiedOnly: !filters.verifiedOnly })}
                className={filters.verifiedOnly ? 'bg-cyan-500/20 text-cyan-400 border-cyan-500/30' : ''}
              >
                <CheckCircle2 className="w-4 h-4 mr-1" />
                Verified Only
              </Button>
              <Button
                variant={filters.flaggedOnly ? 'default' : 'outline'}
                size="sm"
                onClick={() => onChange({ ...filters, flaggedOnly: !filters.flaggedOnly })}
                className={filters.flaggedOnly ? 'bg-yellow-500/20 text-yellow-400 border-yellow-500/30' : ''}
              >
                <Flag className="w-4 h-4 mr-1" />
                Flagged Users
              </Button>
              <Button
                variant={filters.repeatOffenders ? 'default' : 'outline'}
                size="sm"
                onClick={() => onChange({ ...filters, repeatOffenders: !filters.repeatOffenders })}
                className={filters.repeatOffenders ? 'bg-red-500/20 text-red-400 border-red-500/30' : ''}
              >
                <Skull className="w-4 h-4 mr-1" />
                Repeat Offenders
              </Button>
            </div>
          </div>
        </motion.div>
      )}
    </AnimatePresence>
  );
}

// ═══════════════════════════════════════════════════════════════════════════════
// ACTION MODAL
// ═══════════════════════════════════════════════════════════════════════════════

export function ActionModal({
  isOpen,
  onClose,
  onConfirm,
  user,
  action,
  isLoading,
}: {
  isOpen: boolean;
  onClose: () => void;
  onConfirm: (data: { reason: string; duration?: number; durationUnit?: 'hours' | 'days' | 'weeks' }) => void;
  user: ExtendedUser | null;
  action: string;
  isLoading: boolean;
}) {
  const [reason, setReason] = useState('');
  const [duration, setDuration] = useState(24);
  const [durationUnit, setDurationUnit] = useState<'hours' | 'days' | 'weeks'>('hours');

  if (!user) return null;

  const actionConfig: Record<string, { title: string; color: string; icon: React.ElementType; description: string }> = {
    ban: { title: 'Ban User', color: 'text-red-400', icon: Ban, description: 'This will prevent the user from accessing the platform. All their content will remain but they cannot log in.' },
    unban: { title: 'Unban User', color: 'text-green-400', icon: UserCheck, description: 'Restore full access to the platform.' },
    mute: { title: 'Mute User', color: 'text-yellow-400', icon: Lock, description: 'Prevent the user from posting, commenting, or chatting for the specified duration.' },
    unmute: { title: 'Unmute User', color: 'text-green-400', icon: Unlock, description: 'Restore posting and commenting privileges.' },
    suspend: { title: 'Suspend Account', color: 'text-orange-400', icon: UserMinus, description: 'Temporarily disable the account. The user will be logged out and cannot access any features.' },
    unsuspend: { title: 'Unsuspend Account', color: 'text-green-400', icon: UserPlus, description: 'Restore full account access.' },
    warn: { title: 'Issue Warning', color: 'text-yellow-400', icon: AlertTriangle, description: 'Send a formal warning to the user. This will be recorded in their moderation history.' },
  };

  const config = actionConfig[action] || actionConfig.ban;

  return (
    <Dialog open={isOpen} onOpenChange={onClose}>
      <DialogContent className="glass border-border/50 max-w-md bg-card">
        <DialogHeader>
          <DialogTitle className={cn("flex items-center gap-2 font-orbitron", config.color)}>
            <config.icon className="w-5 h-5" />
            {config.title}
          </DialogTitle>
          <DialogDescription className="text-muted-foreground">
            {config.description}
          </DialogDescription>
        </DialogHeader>

        <div className="space-y-4 py-4">
          <div className="p-3 rounded-lg bg-card border border-border">
            <p className="text-sm text-muted-foreground">Target User</p>
            <p className="font-medium text-white">{user.username}</p>
            <p className="text-xs text-muted-foreground">{user.email}</p>
          </div>

          {(action === 'mute' || action === 'suspend') && (
            <div className="space-y-2">
              <label className="text-sm text-muted-foreground">Duration</label>
              <div className="flex gap-2">
                <Input
                  type="number"
                  value={duration}
                  onChange={(e: React.ChangeEvent<HTMLInputElement>) => setDuration(parseInt(e.target.value))}
                  className="bg-muted border-border w-24"
                />
                <Select value={durationUnit} onValueChange={(v) => setDurationUnit(v as typeof durationUnit)}>
                  <SelectTrigger className="bg-muted border-border flex-1">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent className="bg-card border-border">
                    <SelectItem value="hours">Hours</SelectItem>
                    <SelectItem value="days">Days</SelectItem>
                    <SelectItem value="weeks">Weeks</SelectItem>
                  </SelectContent>
                </Select>
              </div>
            </div>
          )}

          <div className="space-y-2">
            <label className="text-sm text-muted-foreground">Reason {action !== 'unban' && action !== 'unmute' && action !== 'unsuspend' && <span className="text-red-400">*</span>}</label>
            <Textarea
              value={reason}
              onChange={(e: React.ChangeEvent<HTMLTextAreaElement>) => setReason(e.target.value)}
              placeholder="Enter the reason for this action..."
              className="bg-muted border-border min-h-[100px]"
            />
            <p className="text-xs text-muted-foreground">This will be logged in the audit trail and may be visible to the user.</p>
          </div>
        </div>

        <DialogFooter>
          <Button variant="outline" onClick={onClose} disabled={isLoading}>
            Cancel
          </Button>
          <Button
            onClick={() => onConfirm({ reason, duration, durationUnit })}
            disabled={isLoading || (!reason && action !== 'unban' && action !== 'unmute' && action !== 'unsuspend')}
            className={cn(
              config.color.includes('red') && "bg-red-500/20 text-red-400 hover:bg-red-500/30 border-red-500/30",
              config.color.includes('yellow') && "bg-yellow-500/20 text-yellow-400 hover:bg-yellow-500/30 border-yellow-500/30",
              config.color.includes('green') && "bg-green-500/20 text-green-400 hover:bg-green-500/30 border-green-500/30",
              config.color.includes('orange') && "bg-orange-500/20 text-orange-400 hover:bg-orange-500/30 border-orange-500/30",
            )}
          >
            {isLoading ? <Loader2 className="w-4 h-4 animate-spin mr-2" /> : null}
            Confirm
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

// ═══════════════════════════════════════════════════════════════════════════════
// MAIN COMPONENT
// ═══════════════════════════════════════════════════════════════════════════════

