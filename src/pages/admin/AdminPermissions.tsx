// ═══════════════════════════════════════════════════════════════════════════════
// PulsePlay Admin System - Permissions & Role Management Module
// ═══════════════════════════════════════════════════════════════════════════════

import { Fragment, useEffect, useState, useCallback, useMemo } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import { useAdmin } from '@/contexts/AdminContext';
import { supabase } from '@/lib/supabase';
import { toast } from 'sonner';
import {
  Shield, ShieldAlert, Crown, Users, Trophy, Search,
  RefreshCw,
  FileText, Settings,  CheckCircle2, Edit3, Loader2, XCircle,
  LayoutGrid, Key,
} from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Badge } from '@/components/ui/badge';
import { Avatar, AvatarFallback, AvatarImage } from '@/components/ui/avatar';
import { Checkbox } from '@/components/ui/checkbox';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import {
  Select, SelectContent, SelectItem, SelectTrigger, SelectValue,
} from '@/components/ui/select';
import {
  Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription, DialogFooter,
} from '@/components/ui/dialog';
import { Skeleton } from '@/components/ui/skeleton';
import { cn } from '@/lib/utils';
import { writeAudit } from '@/lib/audit';

type AdminRole = 'SUPER_ADMIN' | 'ADMIN' | 'MODERATOR' | 'HOST' | 'USER';

type AdminUser = {
  id: string;
  username: string;
  email: string;
  avatar_url: string | null;
  role: AdminRole;
  permissions: string[];
  created_at: string;
  last_active?: string;
  two_factor_enabled?: boolean;
};

type RoleStats = {
  totalUsers: number;
  roleDistribution: Record<AdminRole, number>;
  permissionCount: number;
  recentChanges: number;
};

const ROLE_CONFIG: Record<AdminRole, {
  label: string;
  description: string;
  color: string;
  bgColor: string;
  icon: React.ElementType;
  level: number;
}> = {
  SUPER_ADMIN: {
    label: 'Super Admin',
    description: 'Full system access, cannot be restricted',
    color: 'text-purple-400',
    bgColor: 'bg-purple-500/20',
    icon: Crown,
    level: 100,
  },
  ADMIN: {
    label: 'Admin',
    description: 'Full admin access except super admin functions',
    color: 'text-red-400',
    bgColor: 'bg-red-500/20',
    icon: ShieldAlert,
    level: 80,
  },
  MODERATOR: {
    label: 'Moderator',
    description: 'Content moderation and user management',
    color: 'text-orange-400',
    bgColor: 'bg-orange-500/20',
    icon: Shield,
    level: 60,
  },
  HOST: {
    label: 'Host',
    description: 'Can create and manage tournaments',
    color: 'text-cyan-400',
    bgColor: 'bg-cyan-500/20',
    icon: Trophy,
    level: 40,
  },
  USER: {
    label: 'User',
    description: 'Standard user with no admin privileges',
    color: 'text-muted-foreground',
    bgColor: 'bg-slate-500/20',
    icon: Users,
    level: 0,
  },
};

const PERMISSION_CATEGORIES = [
  {
    id: 'users',
    label: 'User Management',
    icon: Users,
    permissions: [
      { id: 'users.view', label: 'View Users', description: 'Access user profiles' },
      { id: 'users.edit', label: 'Edit Users', description: 'Modify user profiles' },
      { id: 'users.ban', label: 'Ban Users', description: 'Ban/suspend accounts' },
      { id: 'users.mute', label: 'Mute Users', description: 'Mute from chat' },
      { id: 'users.delete', label: 'Delete Users', description: 'Delete accounts' },
    ],
  },
  {
    id: 'tournaments',
    label: 'Tournaments',
    icon: Trophy,
    permissions: [
      { id: 'tournaments.view', label: 'View Tournaments', description: 'View all tournaments' },
      { id: 'tournaments.create', label: 'Create Tournaments', description: 'Create tournaments' },
      { id: 'tournaments.edit', label: 'Edit Tournaments', description: 'Modify tournaments' },
      { id: 'tournaments.delete', label: 'Delete Tournaments', description: 'Remove tournaments' },
      { id: 'tournaments.override_results', label: 'Override Results', description: 'Change match results' },
    ],
  },
  {
    id: 'moderation',
    label: 'Moderation',
    icon: Shield,
    permissions: [
      { id: 'moderation.view', label: 'View Reports', description: 'Access reports' },
      { id: 'moderation.resolve', label: 'Resolve Reports', description: 'Take action' },
      { id: 'moderation.ban', label: 'Ban via Moderation', description: 'Ban from reports' },
      { id: 'moderation.escalate', label: 'Escalate', description: 'Escalate to admins' },
    ],
  },
  {
    id: 'content',
    label: 'Content',
    icon: FileText,
    permissions: [
      { id: 'content.posts.view', label: 'View Posts', description: 'Access posts' },
      { id: 'content.posts.delete', label: 'Delete Posts', description: 'Remove posts' },
      { id: 'content.clips.view', label: 'View Clips', description: 'Access clips' },
      { id: 'content.clips.delete', label: 'Delete Clips', description: 'Remove clips' },
    ],
  },
  {
    id: 'system',
    label: 'System',
    icon: Settings,
    permissions: [
      { id: 'system.admin_access', label: 'Admin Panel', description: 'Access admin' },
      { id: 'system.audit_logs', label: 'Audit Logs', description: 'View logs' },
      { id: 'system.permissions', label: 'Manage Permissions', description: 'Manage RBAC' },
      { id: 'system.settings', label: 'System Settings', description: 'System config' },
    ],
  },
];

const ROLE_TEMPLATES = [
  { id: 'super_admin', name: 'Super Admin', role: 'SUPER_ADMIN', permissions: PERMISSION_CATEGORIES.flatMap(c => c.permissions.map(p => p.id)) },
  { id: 'admin', name: 'Admin', role: 'ADMIN', permissions: PERMISSION_CATEGORIES.flatMap(c => c.permissions.map(p => p.id)).filter(p => p !== 'users.delete') },
  { id: 'senior_moderator', name: 'Senior Moderator', role: 'MODERATOR', permissions: ['users.view', 'users.edit', 'users.ban', 'users.mute', 'moderation.view', 'moderation.resolve', 'moderation.ban', 'content.posts.view', 'content.posts.delete'] },
  { id: 'junior_moderator', name: 'Junior Moderator', role: 'MODERATOR', permissions: ['users.view', 'moderation.view', 'moderation.resolve', 'content.posts.view'] },
  { id: 'tournament_host', name: 'Tournament Host', role: 'HOST', permissions: ['tournaments.view', 'tournaments.create', 'tournaments.edit', 'users.view'] },
];

function RoleBadge({ role }: { role: AdminRole }) {
  const config = ROLE_CONFIG[role];
  const Icon = config.icon;
  return (
    <Badge className={cn("border", config.bgColor, config.color)}>
      <Icon className="w-3 h-3 mr-1" />
      {config.label}
    </Badge>
  );
}

export function AdminPermissions(): React.ReactElement {
  const { hasPermission, role, profile } = useAdmin();

  const [users, setUsers] = useState<AdminUser[]>([]);
  const [stats, setStats] = useState<RoleStats>({
    totalUsers: 0,
    roleDistribution: { SUPER_ADMIN: 0, ADMIN: 0, MODERATOR: 0, HOST: 0, USER: 0 },
    permissionCount: 0,
    recentChanges: 0,
  });

  const [isLoading, setIsLoading] = useState(true);
  const [searchQuery, setSearchQuery] = useState('');
  const [activeTab, setActiveTab] = useState('users');
  const [selectedUser, setSelectedUser] = useState<AdminUser | null>(null);
  const [isEditDialogOpen, setIsEditDialogOpen] = useState(false);
  const [isBulkDialogOpen, setIsBulkDialogOpen] = useState(false);
  const [tempRole, setTempRole] = useState<AdminRole>('USER');
  const [saving, setSaving] = useState(false);
  const [selectedUserIds, setSelectedUserIds] = useState<Set<string>>(new Set());
  const [bulkRole, setBulkRole] = useState<AdminRole>('USER');
  const [bulkSaving, setBulkSaving] = useState(false);

  const toggleUserSelected = (id: string) => {
    setSelectedUserIds(prev => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id); else next.add(id);
      return next;
    });
  };

  const canManagePermissions = hasPermission('system.admin_access') || role === 'SUPER_ADMIN' || role === 'ADMIN';
  const isSuperAdmin = role === 'SUPER_ADMIN';
  const assignableRoles = (Object.keys(ROLE_CONFIG) as AdminRole[]).filter(
    (r) => isSuperAdmin || r !== 'SUPER_ADMIN'
  );

  const fetchUsers = useCallback(async () => {
    setIsLoading(true);
    try {
      const { data: profiles, error } = await supabase
        .from('admin_profiles')
        .select('id, username, email, avatar_url, role, created_at, updated_at')
        .order('created_at', { ascending: false });

      if (error) throw error;

      const adminUsers: AdminUser[] = (profiles || []).map((p: Record<string, unknown>) => ({
        id: p.id as string,
        username: p.username as string,
        email: p.email as string,
        avatar_url: p.avatar_url as string | null,
        role: (p.role as AdminRole) || 'USER',
        permissions: [],
        created_at: p.created_at as string,
        last_active: p.updated_at as string,
      }));

      setUsers(adminUsers);

      const distribution = adminUsers.reduce((acc, u) => {
        acc[u.role] = (acc[u.role] || 0) + 1;
        return acc;
      }, {} as Record<AdminRole, number>);

      const sevenDaysAgo = new Date(Date.now() - 7 * 24 * 60 * 60 * 1000).toISOString();
      const { count: recentChanges } = await supabase
        .from('audit_logs')
        .select('id', { count: 'exact', head: true })
        .eq('action', 'role_change')
        .gt('created_at', sevenDaysAgo);

      setStats({
        totalUsers: adminUsers.length,
        roleDistribution: distribution,
        permissionCount: PERMISSION_CATEGORIES.reduce((sum, c) => sum + c.permissions.length, 0),
        recentChanges: recentChanges ?? 0,
      });
    } catch (err) {
      console.error('Failed to fetch users:', err);
      toast.error('Failed to load users');
    } finally {
      setIsLoading(false);
    }
  }, []);

  useEffect(() => {
    fetchUsers();
  }, [fetchUsers]);

  const filteredUsers = useMemo(() => {
    if (!searchQuery) return users;
    const query = searchQuery.toLowerCase();
    return users.filter(u =>
      u.username.toLowerCase().includes(query) ||
      u.email.toLowerCase().includes(query)
    );
  }, [users, searchQuery]);

  const handleEditUser = (user: AdminUser) => {
    setSelectedUser(user);
    setTempRole(user.role);
    setIsEditDialogOpen(true);
  };

  const handleSaveUser = async () => {
    if (!selectedUser) return;
    setSaving(true);
    try {
      const { error } = await supabase
        .from('profiles')
        .update({ role: tempRole } as never)
        .eq('id', selectedUser.id);

      if (error) throw error;

      if (tempRole !== selectedUser.role) {
        await writeAudit(
          { actor_id: profile?.id || 'unknown', actor_email: profile?.email || 'unknown', actor_role: role || 'admin' },
          { action: 'role_change', category: 'user', target_id: selectedUser.id, metadata: { old_role: selectedUser.role, new_role: tempRole } }
        );
      }

      toast.success('User permissions updated');
      fetchUsers();
      setIsEditDialogOpen(false);
    } catch (err) {
      console.error('Failed to update user:', err);
      toast.error('Failed to update permissions');
    } finally {
      setSaving(false);
    }
  };

  const handleBulkSave = async () => {
    if (selectedUserIds.size === 0) return;
    setBulkSaving(true);
    try {
      const ids = Array.from(selectedUserIds);
      const targets = users.filter(u => ids.includes(u.id));

      const { error } = await supabase
        .from('profiles')
        .update({ role: bulkRole } as never)
        .in('id', ids);

      if (error) throw error;

      await Promise.all(
        targets
          .filter(u => u.role !== bulkRole)
          .map(u => writeAudit(
            { actor_id: profile?.id || 'unknown', actor_email: profile?.email || 'unknown', actor_role: role || 'admin' },
            { action: 'role_change', category: 'user', target_id: u.id, metadata: { old_role: u.role, new_role: bulkRole, bulk: true } }
          ))
      );

      toast.success(`Updated role for ${ids.length} user${ids.length === 1 ? '' : 's'}`);
      fetchUsers();
      setSelectedUserIds(new Set());
      setIsBulkDialogOpen(false);
    } catch (err) {
      console.error('Failed to bulk update users:', err);
      toast.error('Failed to update selected users');
    } finally {
      setBulkSaving(false);
    }
  };

  if (!canManagePermissions) {
    return (
      <div className="p-8 text-center">
        <ShieldAlert className="w-12 h-12 mx-auto mb-4 text-red-400" />
        <h2 className="text-xl font-bold text-white mb-2">Access Denied</h2>
        <p className="text-muted-foreground">Only administrators can manage permissions.</p>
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
            <Shield className="w-6 h-6 text-cyan-400" />
            Permissions & Roles
          </h1>
          <p className="text-muted-foreground text-sm">
            {stats.totalUsers} users • {Object.keys(stats.roleDistribution).filter(r => stats.roleDistribution[r as AdminRole] > 0).length} active roles
          </p>
        </div>
        <div className="flex gap-2">
          <Button
            size="sm"
            variant="outline"
            onClick={() => setIsBulkDialogOpen(true)}
            disabled={selectedUserIds.size === 0}
            className="border-border hover:bg-muted disabled:opacity-50"
          >
            <Users className="w-4 h-4 mr-1" />
            Bulk Edit{selectedUserIds.size > 0 ? ` (${selectedUserIds.size})` : ''}
          </Button>
          <Button
            size="sm"
            variant="outline"
            onClick={fetchUsers}
            disabled={isLoading}
            aria-label="Refresh users"
            className="border-border hover:bg-muted"
          >
            <RefreshCw className={cn("w-4 h-4", isLoading && "animate-spin")} />
          </Button>
        </div>
      </motion.div>

      {/* Role Distribution */}
      <div className="grid grid-cols-2 md:grid-cols-5 gap-3">
        {(Object.keys(ROLE_CONFIG) as AdminRole[]).map((roleKey) => {
          const config = ROLE_CONFIG[roleKey];
          const count = stats.roleDistribution[roleKey] || 0;
          const Icon = config.icon;
          return (
            <Card key={roleKey} className="bg-card border-border">
              <CardContent className="p-3 flex items-center gap-2">
                <Icon className={cn("w-5 h-5", config.color)} />
                <div>
                  <p className="text-lg font-bold text-white">{count}</p>
                  <p className="text-[11px] text-muted-foreground">{config.label}</p>
                </div>
              </CardContent>
            </Card>
          );
        })}
      </div>

      {/* Tabs */}
      <Tabs value={activeTab} onValueChange={setActiveTab}>
        <TabsList className="bg-card border border-border">
          <TabsTrigger value="users" className="data-[state=active]:bg-muted">
            <Users className="w-4 h-4 mr-1" />
            Users
          </TabsTrigger>
          <TabsTrigger value="matrix" className="data-[state=active]:bg-muted">
            <LayoutGrid className="w-4 h-4 mr-1" />
            Permission Matrix
          </TabsTrigger>
          <TabsTrigger value="templates" className="data-[state=active]:bg-muted">
            <Key className="w-4 h-4 mr-1" />
            Templates
          </TabsTrigger>
        </TabsList>

        <TabsContent value="users" className="space-y-4">
          <div className="relative">
            <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-muted-foreground" />
            <Input
              aria-label="Search users by username or email"
              placeholder="Search users by username or email..."
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              className="pl-10 bg-card border-border"
            />
          </div>

          {isLoading ? (
            <div className="space-y-2">
              {[...Array(4)].map((_, i) => (
                <Skeleton key={i} className="h-20 rounded-xl" />
              ))}
            </div>
          ) : filteredUsers.length === 0 ? (
            <div className="text-center py-12">
              <Users className="w-16 h-16 mx-auto mb-4 text-slate-700" />
              <h2 className="text-lg font-medium text-white mb-2">No users found</h2>
            </div>
          ) : (
            <div className="space-y-2">
              <AnimatePresence>
                {filteredUsers.map((u, index) => (
                  <motion.div
                    key={u.id}
                    initial={{ opacity: 0, x: -16 }}
                    animate={{ opacity: 1, x: 0 }}
                    exit={{ opacity: 0, x: 16 }}
                    transition={{ delay: index * 0.03 }}
                  >
                    <Card className={cn(
                      "bg-card border-border hover:border-border transition-colors",
                      selectedUserIds.has(u.id) && "border-cyan-500/50 bg-cyan-500/5"
                    )}>
                      <CardContent className="p-4">
                        <div className="flex items-center gap-4">
                          <Checkbox
                            checked={selectedUserIds.has(u.id)}
                            disabled={(!isSuperAdmin && u.role === 'SUPER_ADMIN') || u.id === profile?.id}
                            onCheckedChange={() => toggleUserSelected(u.id)}
                            aria-label={`Select ${u.username}`}
                          />
                          <Avatar className="w-10 h-10">
                            <AvatarImage src={u.avatar_url || ''} alt="" />
                            <AvatarFallback className="bg-primary text-white">
                              {u.username[0]?.toUpperCase()}
                            </AvatarFallback>
                          </Avatar>
                          <div className="flex-1 min-w-0">
                            <div className="flex items-center gap-2 mb-1">
                              <h2 className="font-medium text-white">@{u.username}</h2>
                              <RoleBadge role={u.role} />
                            </div>
                            <p className="text-xs text-muted-foreground">{u.email}</p>
                          </div>
                          <Button
                            size="sm"
                            variant="outline"
                            disabled={(!isSuperAdmin && u.role === 'SUPER_ADMIN') || u.id === profile?.id}
                            onClick={() => handleEditUser(u)}
                            className="border-border text-muted-foreground"
                          >
                            <Edit3 className="w-4 h-4 mr-1" />
                            Edit
                          </Button>
                        </div>
                      </CardContent>
                    </Card>
                  </motion.div>
                ))}
              </AnimatePresence>
            </div>
          )}
        </TabsContent>

        <TabsContent value="matrix" className="space-y-4">
          <div className="p-4 rounded-lg bg-card border border-border">
            <p className="text-sm text-muted-foreground mb-4">
              Permission matrix shows which permissions are available per role.
            </p>
            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead>
                  <tr className="border-b border-border">
                    <th className="text-left py-2 text-muted-foreground font-medium">Permission</th>
                    {(Object.keys(ROLE_CONFIG) as AdminRole[]).map(role => (
                      <th key={role} className="text-center py-2 text-muted-foreground font-medium">
                        {ROLE_CONFIG[role].label}
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {PERMISSION_CATEGORIES.map(cat => (
                    <Fragment key={cat.id}>
                      <tr className="bg-card">
                        <td colSpan={6} className="py-2 px-2 text-xs font-medium text-cyan-400">
                          {cat.label}
                        </td>
                      </tr>
                      {cat.permissions.map(perm => (
                        <tr key={perm.id} className="border-b border-border">
                          <td className="py-2 px-4 text-foreground/85">{perm.label}</td>
                          {(Object.keys(ROLE_CONFIG) as AdminRole[]).map(role => {
                            const hasAccess = role === 'SUPER_ADMIN' ||
                              (role === 'ADMIN' && perm.id !== 'users.delete') ||
                              ROLE_TEMPLATES.find(t => t.role === role)?.permissions.includes(perm.id);
                            return (
                              <td key={role} className="text-center py-2">
                                {hasAccess ? (
                                  <CheckCircle2 className="w-4 h-4 text-green-400 mx-auto" />
                                ) : (
                                  <XCircle className="w-4 h-4 text-muted-foreground mx-auto" />
                                )}
                              </td>
                            );
                          })}
                        </tr>
                      ))}
                    </Fragment>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </TabsContent>

        <TabsContent value="templates" className="space-y-4">
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            {ROLE_TEMPLATES.map(template => {
              const config = ROLE_CONFIG[template.role as AdminRole];
              return (
                <Card key={template.id} className="bg-card border-border">
                  <CardHeader className="pb-3">
                    <div className="flex items-center justify-between">
                      <div className="flex items-center gap-2">
                        <config.icon className={cn("w-5 h-5", config.color)} />
                        <CardTitle className="text-white text-base">{template.name}</CardTitle>
                      </div>
                      <Badge className={cn("border", config.bgColor, config.color)}>
                        {template.permissions.length} perms
                      </Badge>
                    </div>
                  </CardHeader>
                  <CardContent>
                    <div className="flex flex-wrap gap-1">
                      {template.permissions.slice(0, 6).map(p => (
                        <Badge key={p} variant="outline" className="text-[11px] text-muted-foreground">
                          {p.replace('.', ': ')}
                        </Badge>
                      ))}
                      {template.permissions.length > 6 && (
                        <Badge variant="outline" className="text-[11px] text-muted-foreground">
                          +{template.permissions.length - 6} more
                        </Badge>
                      )}
                    </div>
                  </CardContent>
                </Card>
              );
            })}
          </div>
        </TabsContent>
      </Tabs>

      {/* Edit User Dialog */}
      <Dialog open={isEditDialogOpen} onOpenChange={setIsEditDialogOpen}>
        <DialogContent className="bg-card border-border max-w-lg max-h-[90vh] overflow-y-auto">
          <DialogHeader>
            <DialogTitle className="font-orbitron text-white flex items-center gap-2">
              <Edit3 className="w-5 h-5 text-cyan-400" />
              Edit User Role
            </DialogTitle>
            <DialogDescription className="text-muted-foreground">
              {selectedUser && `@${selectedUser.username}`}
            </DialogDescription>
          </DialogHeader>

          <div className="space-y-4 py-4">
            <div className="space-y-2">
              <label className="text-sm text-muted-foreground">Role</label>
              <Select value={tempRole} onValueChange={(v) => setTempRole(v as AdminRole)}>
                <SelectTrigger className="bg-card border-border">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent className="bg-card border-border">
                  {assignableRoles.map(r => (
                    <SelectItem key={r} value={r}>
                      <div className="flex items-center gap-2">
                        {(() => {
                          const Icon = ROLE_CONFIG[r].icon;
                          return <Icon className={cn("w-4 h-4", ROLE_CONFIG[r].color)} />;
                        })()}
                        {ROLE_CONFIG[r].label}
                      </div>
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
              <p className="text-xs text-muted-foreground">
                {ROLE_CONFIG[tempRole].description}
              </p>
            </div>
          </div>

          <DialogFooter>
            <Button
              variant="outline"
              onClick={() => setIsEditDialogOpen(false)}
              className="border-border"
            >
              Cancel
            </Button>
            <Button
              onClick={handleSaveUser}
              disabled={saving}
              className="bg-primary hover:opacity-90"
            >
              {saving ? <Loader2 className="w-4 h-4 animate-spin mr-1" /> : null}
              Save Changes
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Bulk Edit Dialog */}
      <Dialog open={isBulkDialogOpen} onOpenChange={setIsBulkDialogOpen}>
        <DialogContent className="bg-card border-border">
          <DialogHeader>
            <DialogTitle className="font-orbitron text-white">Bulk Role Change</DialogTitle>
            <DialogDescription className="text-muted-foreground">
              Assign a new role to {selectedUserIds.size} selected user{selectedUserIds.size === 1 ? '' : 's'}
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-4 py-4">
            <div className="flex flex-wrap gap-1.5 max-h-24 overflow-y-auto">
              {users.filter(u => selectedUserIds.has(u.id)).map(u => (
                <Badge key={u.id} variant="outline" className="border-border text-foreground/85">
                  @{u.username}
                </Badge>
              ))}
            </div>
            <div className="space-y-2">
              <Select value={bulkRole} onValueChange={(v) => setBulkRole(v as AdminRole)}>
                <SelectTrigger className="bg-card border-border">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {(Object.keys(ROLE_CONFIG) as AdminRole[]).map((r) => (
                    <SelectItem key={r} value={r}>
                      <div className="flex items-center gap-2">
                        {(() => {
                          const Icon = ROLE_CONFIG[r].icon;
                          return <Icon className={cn("w-4 h-4", ROLE_CONFIG[r].color)} />;
                        })()}
                        {ROLE_CONFIG[r].label}
                      </div>
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
              <p className="text-xs text-muted-foreground">{ROLE_CONFIG[bulkRole].description}</p>
            </div>
          </div>
          <DialogFooter>
            <Button
              variant="outline"
              onClick={() => setIsBulkDialogOpen(false)}
              className="border-border"
            >
              Cancel
            </Button>
            <Button
              onClick={handleBulkSave}
              disabled={bulkSaving || selectedUserIds.size === 0}
              className="bg-primary hover:opacity-90"
            >
              {bulkSaving ? <Loader2 className="w-4 h-4 animate-spin mr-1" /> : null}
              Apply to {selectedUserIds.size} user{selectedUserIds.size === 1 ? '' : 's'}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
