import React, { useState, useEffect, useRef, useCallback } from 'react';
import { useParams, Link } from 'react-router-dom';
import { Camera, Edit2, Save, X, Twitter, Trophy, Flame, Calendar, MessageSquare, Shield, User, ExternalLink, Star, Zap, Loader2, Share2, Award, TrendingUp, Target, Swords, Gem } from 'lucide-react';
import { LevelBadge } from '@/components/ui-custom/LevelBadge';
import { PlayerCard3D } from '@/components/ui-custom/PlayerCard3D';
import { useGamerCred } from '@/hooks/useGamerCred';
import { useWallet } from '@/hooks/useWallet';
import { supabase } from '@/lib/supabase';
import { PUBLIC_PROFILE_COLUMNS } from '@/types/database';
import { useAuth, type Profile as ProfileType } from '@/contexts/AuthContext';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Textarea } from '@/components/ui/textarea';
import { Separator } from '@/components/ui/separator';
import { toast } from 'sonner';
import { formatDistanceToNow, format } from 'date-fns';
import { ProfileSEO } from '@/components/SEO';
import { QuickTournamentModal } from '@/components/tournament/QuickTournamentModal';
import { safeExt } from '@/lib/proofs';
import { userMessage } from '@/lib/userMessage';

type TabId = 'posts' | 'tournaments' | 'achievements';
type PostItem = { id: string; title: string; content: string; tag: string; likes: number; comments: number; created_at: string };
type EditForm = { first_name: string; last_name: string; bio: string; discord_username: string; twitter_username: string };
type TournamentItem = {
  id: string;
  status: string;
  registered_at: string;
  tournaments: {
    id: string; name: string; prize_pool: string; status: string; date: string;
    games: { name: string; icon: string } | null;
  } | null;
};

function roleGradient(role: string): string {
  if (role === 'ADMIN') return 'from-red-700/60 to-red-950/30';
  if (role === 'MODERATOR') return 'from-amber-700/60 to-amber-950/30';
  return 'from-blue-700/60 to-blue-950/30';
}
function roleBadge(role: string): string {
  if (role === 'ADMIN') return 'bg-red-500/20 text-red-400 border-red-500/40';
  if (role === 'MODERATOR') return 'bg-yellow-500/20 text-yellow-400 border-yellow-500/40';
  return 'bg-cyan-500/20 text-cyan-400 border-cyan-500/40';
}
function tagClass(tag: string): string {
  if (tag === 'general') return 'bg-blue-500/20 text-blue-400';
  if (tag === 'tournament') return 'bg-purple-500/20 text-purple-400';
  if (tag === 'tips') return 'bg-green-500/20 text-green-400';
  if (tag === 'clips') return 'bg-pink-500/20 text-pink-400';
  return 'bg-white/10 text-white/60';
}

function AvatarDisplay(p: { url: string | null; username: string }): React.ReactElement {
  const letter = p.username[0] ? p.username[0].toUpperCase() : 'U';
  return p.url ? (
    <img src={p.url} alt={p.username} className="w-full h-full object-cover rounded-full" />
  ) : (
    <div className="w-full h-full rounded-full flex items-center justify-center bg-primary font-orbitron font-bold text-white text-2xl sm:text-3xl">
      {letter}
    </div>
  );
}
function AdminBadge(p: { show: boolean }): React.ReactElement {
  return p.show ? <Shield className="w-3 h-3 mr-1 inline" /> : <span />;
}
function PrivateInfo(p: { show: boolean; label: string; value: string | null }): React.ReactElement {
  return p.show && p.value ? (
    <div className="flex items-center gap-2 text-xs text-white/50">
      <span className="text-white/60">{p.label}:</span><span>{p.value}</span>
    </div>
  ) : <span />;
}
function BioText(p: { show: boolean; bio: string | null; isOwn: boolean }): React.ReactElement {
  const text = p.bio || (p.isOwn ? 'No bio yet — click Edit Profile to add one.' : 'No bio yet.');
  return p.show ? <p className="text-white/60 text-sm leading-relaxed mt-3 max-w-2xl">{text}</p> : <span />;
}
function TwitterLink(p: { username: string | null }): React.ReactElement {
  return p.username ? (
    <a href={'https://twitter.com/' + p.username} target="_blank" rel="noopener noreferrer" className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-white/5 hover:bg-cyan-500/10 border border-border hover:border-cyan-500/30 text-xs text-white/60 hover:text-cyan-400 transition-all">
      <Twitter className="w-3.5 h-3.5" /><span>{'@' + p.username}</span><ExternalLink className="w-3 h-3 opacity-50" />
    </a>
  ) : <span />;
}
function DiscordLink(p: { username: string | null }): React.ReactElement {
  return p.username ? (
    <div className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-white/5 border border-border text-xs text-white/60">
      <MessageSquare className="w-3.5 h-3.5" /><span>{p.username}</span>
    </div>
  ) : <span />;
}
function SocialRow(p: { show: boolean; twitter: string | null; discord: string | null }): React.ReactElement {
  return p.show && (p.twitter || p.discord) ? (
    <div className="flex items-center gap-2 mt-4 flex-wrap">
      <TwitterLink username={p.twitter} />
      <DiscordLink username={p.discord} />
    </div>
  ) : <span />;
}
function EditBtn(p: { show: boolean; onClick: () => void }): React.ReactElement {
  return p.show ? (
    <Button onClick={p.onClick} size="sm" className="flex items-center gap-2 bg-white/10 hover:bg-white/20 border border-border text-white text-xs h-8">
      <Edit2 className="w-3.5 h-3.5" />Edit Profile
    </Button>
  ) : <span />;
}
function BannerBg(p: { url: string | null }): React.ReactElement {
  return p.url ? <img src={p.url} alt="banner" className="w-full h-full object-cover" /> : <div className="w-full h-full bg-foreground/[0.04]" />;
}
function BannerUploadBtn(p: { show: boolean; uploading: boolean; onClick: () => void }): React.ReactElement {
  return p.show ? (
    <button onClick={p.onClick} disabled={p.uploading} className="absolute bottom-3 right-3 flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-black/60 hover:bg-black/80 border border-border text-white text-xs transition-all">
      <Camera className="w-3.5 h-3.5" />{p.uploading ? 'Uploading...' : 'Change Banner'}
    </button>
  ) : <span />;
}
function AvatarUploadBtn(p: { show: boolean; uploading: boolean; onClick: () => void }): React.ReactElement {
  return p.show ? (
    <button onClick={p.onClick} disabled={p.uploading} aria-label="Change profile photo" className="absolute bottom-0 right-0 w-8 h-8 rounded-full bg-cyan-500 hover:bg-cyan-400 flex items-center justify-center border-2 border-background transition-all">
      <Camera className="w-3.5 h-3.5 text-white" />
    </button>
  ) : <span />;
}
function EditPanel(p: { show: boolean; form: EditForm; saving: boolean; onChange: (f: EditForm) => void; onSave: () => void; onCancel: () => void }): React.ReactElement {
  return p.show ? (
    <div className="mt-6 p-5 rounded-xl bg-white/5 border border-border space-y-4">
      <div className="flex items-center justify-between">
        <h3 className="font-orbitron font-bold text-sm text-white">Edit Profile</h3>
        <button onClick={p.onCancel} className="text-white/60 hover:text-white/80"><X className="w-4 h-4" /></button>
      </div>
      <Separator className="bg-white/10" />
      <div className="grid grid-cols-2 gap-3">
        <div><label className="text-xs text-white/50 block mb-1.5">First Name</label><Input value={p.form.first_name} onChange={(e) => p.onChange({ ...p.form, first_name: e.target.value })} className="bg-white/5 border-border text-white placeholder:text-white/50 h-9 text-sm" placeholder="First name" /></div>
        <div><label className="text-xs text-white/50 block mb-1.5">Last Name</label><Input value={p.form.last_name} onChange={(e) => p.onChange({ ...p.form, last_name: e.target.value })} className="bg-white/5 border-border text-white placeholder:text-white/50 h-9 text-sm" placeholder="Last name" /></div>
      </div>
      <div>
        <label className="text-xs text-white/50 block mb-1.5">Bio</label>
        <Textarea value={p.form.bio} onChange={(e) => p.onChange({ ...p.form, bio: e.target.value })} className="bg-white/5 border-border text-white placeholder:text-white/50 text-sm resize-none" rows={3} placeholder="Tell the community about yourself..." maxLength={300} />
        <span className="text-xs text-white/60 mt-1 block">{p.form.bio.length}/300</span>
      </div>
      <div className="grid grid-cols-2 gap-3">
        <div><label className="text-xs text-white/50 block mb-1.5">Twitter</label>
          <div className="relative"><span className="absolute left-3 top-1/2 -translate-y-1/2 text-white/60 text-sm">@</span><Input value={p.form.twitter_username} onChange={(e) => p.onChange({ ...p.form, twitter_username: e.target.value })} className="pl-7 bg-white/5 border-border text-white placeholder:text-white/50 h-9 text-sm" placeholder="username" /></div>
        </div>
        <div><label className="text-xs text-white/50 block mb-1.5">Discord</label><Input value={p.form.discord_username} onChange={(e) => p.onChange({ ...p.form, discord_username: e.target.value })} className="bg-white/5 border-border text-white placeholder:text-white/50 h-9 text-sm" placeholder="user#0000" /></div>
      </div>
      <div className="flex gap-2 justify-end pt-1">
        <Button variant="ghost" size="sm" onClick={p.onCancel} disabled={p.saving} className="text-white/60 hover:text-white hover:bg-white/10 h-8 text-xs">Cancel</Button>
        <Button size="sm" onClick={p.onSave} disabled={p.saving} className="bg-primary text-white h-8 text-xs font-bold">
          <Save className="w-3.5 h-3.5 mr-1.5" />{p.saving ? 'Saving...' : 'Save'}
        </Button>
      </div>
    </div>
  ) : <span />;
}
function TabPosts(p: { active: boolean; posts: PostItem[]; isOwn: boolean }): React.ReactElement {
  return p.active ? (
    p.posts.length === 0 ? (
      <div className="text-center py-14">
        <MessageSquare className="w-12 h-12 mx-auto text-white/60 mb-3" />
        <p className="text-white/60 text-sm">No posts yet.</p>
        {p.isOwn ? (
          <Button asChild size="sm" className="mt-4 bg-primary text-white">
            <Link to="/community">Write your first post</Link>
          </Button>
        ) : null}
      </div>
    ) : (
      <div className="space-y-3">
        {p.posts.map((post) => (
          <div key={post.id} className="p-5 rounded-xl bg-white/5 border border-border hover:border-cyan-500/30 transition-all">
            <div className="flex items-start justify-between gap-3 mb-2">
              <h3 className="font-orbitron font-bold text-sm text-white">{post.title}</h3>
              <span className={'text-xs px-2 py-0.5 rounded-full flex-shrink-0 ' + tagClass(post.tag)}>{post.tag}</span>
            </div>
            <p className="text-white/50 text-sm mb-3 line-clamp-2">{post.content}</p>
            <div className="flex items-center gap-4 text-xs text-white/60">
              <span className="flex items-center gap-1"><Flame className="w-3 h-3 text-orange-400" />{post.likes}</span>
              <span className="flex items-center gap-1"><MessageSquare className="w-3 h-3" />{post.comments}</span>
              <span className="ml-auto">{formatDistanceToNow(new Date(post.created_at), { addSuffix: true })}</span>
            </div>
          </div>
        ))}
      </div>
    )
  ) : <span />;
}
function TabTournaments(p: { active: boolean; userId: string }): React.ReactElement {
  const [entries, setEntries] = React.useState<TournamentItem[]>([]);
  const [loading, setLoading] = React.useState(false);

  React.useEffect(() => {
    if (!p.active || !p.userId) return;
    setLoading(true);
    supabase
      .from('tournament_participants')
      .select('id, status, registered_at:joined_at, tournaments(id, name, prize_pool, status, date, games(name, icon))')
      .eq('user_id', p.userId)
      .neq('status', 'withdrawn')
      .order('joined_at', { ascending: false })
      .limit(20)
      .then(({ data }) => {
        setEntries((data as unknown as TournamentItem[]) ?? []);
        setLoading(false);
      });
  }, [p.active, p.userId]);

  if (!p.active) return <span />;
  if (loading) return (
    <div className="space-y-3">
      {[1,2,3].map(i => <div key={i} className="h-14 bg-white/5 rounded-xl animate-pulse" />)}
    </div>
  );
  if (entries.length === 0) return (
    <div className="text-center py-14">
      <Trophy className="w-12 h-12 mx-auto text-white/60 mb-3" />
      <p className="text-white/60 text-sm">No tournament history yet.</p>
    </div>
  );
  return (
    <div className="space-y-2">
      {entries.map(e => {
        const t = e.tournaments;
        if (!t) return null;
        const statusCls = e.status === 'winner' ? 'text-yellow-400' : e.status === 'eliminated' ? 'text-red-400' : e.status === 'checked_in' ? 'text-green-400' : 'text-cyan-400';
        return (
          <Link 
            key={e.id} 
            to={`/tournaments?id=${t.id}`}
            className="flex items-center gap-3 p-3 rounded-xl bg-white/[0.04] border border-border hover:border-cyan-500/30 hover:bg-white/[0.08] transition-all group"
          >
            <span className="text-xl flex-shrink-0">{t.games?.icon ?? '🎮'}</span>
            <div className="flex-1 min-w-0">
              <div className="text-sm font-bold text-white truncate group-hover:text-cyan-400 transition-colors">{t.name}</div>
              <div className="text-xs text-white/60 flex items-center gap-2">
                <span>{t.games?.name}</span>
                <span>·</span>
                <span>{t.prize_pool}</span>
              </div>
            </div>
            <div className="text-right flex-shrink-0">
              <div className={`text-xs font-bold capitalize ${statusCls}`}>{e.status.replace('_', ' ')}</div>
              <div className="text-[11px] text-white/60">{format(new Date(t.date), 'MMM d, yyyy')}</div>
            </div>
          </Link>
        );
      })}
    </div>
  );
}
function TabAchievements(p: { active: boolean; joinedAt: string | null; postCount: number; tournamentCount: number; wonCount: number }): React.ReactElement {
  if (!p.active) return <span />;
  const items = [
    { icon: Star,   label: 'First Blood',    desc: 'Joined PulsePlay',       color: 'from-yellow-500 to-orange-500', unlocked: true },
    { icon: MessageSquare, label: 'Conversationalist', desc: 'Posted 1+ time', color: 'from-blue-500 to-cyan-500',   unlocked: p.postCount >= 1 },
    { icon: Flame,  label: 'On Fire',        desc: 'Posted 10+ times',       color: 'from-orange-500 to-red-500',   unlocked: p.postCount >= 10 },
    { icon: Trophy, label: 'Contender',      desc: 'Joined a tournament',    color: 'from-purple-500 to-pink-500',  unlocked: p.tournamentCount >= 1 },
    { icon: Zap,    label: 'Veteran',        desc: 'Joined 5+ tournaments',  color: 'from-cyan-500 to-blue-500',    unlocked: p.tournamentCount >= 5 },
    { icon: Star,   label: 'Champion',       desc: 'Won a tournament',       color: 'from-yellow-400 to-yellow-600', unlocked: p.wonCount >= 1 },
  ];
  return (
    <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">
      {items.map((a) => (
        <div key={a.label} className={'p-4 rounded-xl border text-center transition-all ' + (a.unlocked ? 'bg-white/5 border-border' : 'bg-white/[0.02] border-border opacity-35')}>
          <div className={'w-10 h-10 rounded-xl bg-gradient-to-br ' + (a.unlocked ? a.color : 'from-white/10 to-white/5') + ' flex items-center justify-center mx-auto mb-2.5'}>
            <a.icon className={`w-5 h-5 ${a.unlocked ? 'text-white' : 'text-white/60'}`} />
          </div>
          <div className="font-orbitron text-xs font-bold text-white mb-0.5">{a.label}</div>
          <div className="text-[11px] text-white/60">{a.desc}</div>
          {a.unlocked && <div className="text-[11px] text-green-400 font-bold mt-1">UNLOCKED</div>}
        </div>
      ))}
    </div>
  );
}

export function Profile(): React.ReactElement {
  const { username } = useParams<{ username?: string }>();
  const { user, profile: ownProfile, updateProfile, isLoading: authLoading } = useAuth();
  const [profile, setProfile] = useState<ProfileType | null>(null);
  const [posts, setPosts]           = useState<PostItem[]>([]);
  const [tourneyEntries, setTourneyEntries] = useState<TournamentItem[]>([]);
  const [pageLoading, setPageLoading] = useState(true);
  const [fetchError, setFetchError] = useState('');
  const [notFound, setNotFound] = useState(false);
  const [activeTab, setActiveTab] = useState<TabId>('posts');
  const [isEditing, setIsEditing] = useState(false);
  const [showQuickTournament, setShowQuickTournament] = useState(false);
  const [isSaving, setIsSaving] = useState(false);
  const [isUploadingAvatar, setIsUploadingAvatar] = useState(false);
  const [isUploadingBanner, setIsUploadingBanner] = useState(false);
  const avatarRef = useRef<HTMLInputElement | null>(null);
  const bannerRef = useRef<HTMLInputElement | null>(null);
  const [editForm, setEditForm] = useState<EditForm>({ first_name: '', last_name: '', bio: '', discord_username: '', twitter_username: '' });
  const isOwnProfile = !username || username === ownProfile?.username;

  const loadProfile = useCallback(async () => {
    setPageLoading(true);
    setFetchError('');
    setNotFound(false);
    // Re-derive inside callback to avoid stale closure
    const owning = !username || username === ownProfile?.username;
    let found: ProfileType | null = null;
    try {
      if (owning) {
        if (ownProfile) { found = ownProfile; }
        else if (user) {
          const { data, error } = await supabase.from('my_profile').select('*').eq('id', user.id).single();
          if (error && error.code !== 'PGRST116') throw error;
          found = data as ProfileType | null;
        } else { setPageLoading(false); return; }
      } else {
        const { data, error } = await supabase.from('profiles').select(PUBLIC_PROFILE_COLUMNS).eq('username', username).single();
        if (error && error.code !== 'PGRST116') throw error;
        found = data as ProfileType | null;
      }
      if (found) {
        setProfile(found);
        setEditForm({ first_name: found.first_name ?? '', last_name: found.last_name ?? '', bio: found.bio ?? '', discord_username: found.discord_username ?? '', twitter_username: found.twitter_username ?? '' });
        const { data: postsData } = await supabase.from('posts').select('*').eq('author_id', found.id).order('created_at', { ascending: false }).limit(20);
        setPosts((postsData as PostItem[]) ?? []);
        const { data: tData } = await supabase
          .from('tournament_participants')
          .select('id, status, registered_at:joined_at, tournaments(id, name, prize_pool, status, date, games(name, icon))')
          .eq('user_id', found.id)
          .neq('status', 'withdrawn')
          .order('joined_at', { ascending: false })
          .limit(30);
        setTourneyEntries((tData as unknown as TournamentItem[]) ?? []);
      } else { setNotFound(true); }
    } catch (err) {
      setFetchError((err as { message?: string } | null)?.message || 'Failed to load profile'); // PostgrestError is not an Error instance
    } finally { setPageLoading(false); }
  }, [username, ownProfile, user]);

  useEffect(() => { if (!authLoading) loadProfile(); }, [authLoading, loadProfile]);

  const handleSave = async () => {
    setIsSaving(true);
    const { error } = await updateProfile(editForm);
    if (error) { toast.error('Failed: ' + error.message); }
    else { toast.success('Profile updated!'); setProfile((prev) => prev ? { ...prev, ...editForm } : prev); setIsEditing(false); }
    setIsSaving(false);
  };

  const uploadFile = async (file: File, suffix: string, field: 'avatar_url' | 'banner_url', setUploading: (v: boolean) => void) => {
    if (!user) return;
    setUploading(true);
    const path = `${user.id}/${suffix}${Date.now()}.${safeExt(file.name)}`;
    const { error: upErr } = await supabase.storage.from('avatars').upload(path, file, { upsert: true });
    if (upErr) { toast.error('Upload failed: ' + upErr.message); setUploading(false); return; }
    const { data: urlData } = supabase.storage.from('avatars').getPublicUrl(path);
    const { error: updErr } = await updateProfile({ [field]: urlData.publicUrl });
    if (updErr) { toast.error('Save failed.'); } else {
      setProfile((prev) => prev ? { ...prev, [field]: urlData.publicUrl } : prev);
      toast.success('Image updated!');
    }
    setUploading(false);
  };

  const tabs: { id: TabId; label: string; icon: typeof MessageSquare }[] = [
    { id: 'posts', label: 'Posts', icon: MessageSquare },
    { id: 'tournaments', label: 'Tournaments', icon: Trophy },
    { id: 'achievements', label: 'Achievements', icon: Star },
  ];
  const totalLikes = posts.reduce((s, p) => s + (p.likes || 0), 0);
  const wins = tourneyEntries.filter(e => e.status === 'winner').length;
  const matchesPlayed = tourneyEntries.filter(e => e.status === 'winner' || e.status === 'eliminated').length;
  const winRate = matchesPlayed > 0 ? Math.round((wins / matchesPlayed) * 100) : 0;
  // Must be called unconditionally before any early returns (rules-of-hooks)
  const { score: credScore, tier: credTier, level, xp, levelMeta } = useGamerCred(profile?.id);
  const { balance: ppBalance } = useWallet(profile?.id);

  if (authLoading || pageLoading) {
    return (
      <div className="min-h-screen pt-24">
        <div className="max-w-4xl mx-auto px-6 space-y-4">
          <div className="h-48 rounded-2xl bg-white/5 animate-pulse" />
          <div className="h-32 rounded-2xl bg-white/5 animate-pulse" />
          <div className="grid grid-cols-4 gap-3">{[1,2,3,4].map((i) => <div key={i} className="h-24 rounded-xl bg-white/5 animate-pulse" />)}</div>
          <div className="h-64 rounded-2xl bg-white/5 animate-pulse" />
        </div>
      </div>
    );
  }

  if (fetchError) {
    return (
      <div className="min-h-screen pt-24 flex items-center justify-center px-6">
        <div className="text-center p-10 rounded-2xl bg-white/5 border border-border max-w-md w-full">
          <X className="w-12 h-12 mx-auto text-red-400 mb-4" />
          <h2 className="font-orbitron text-xl font-bold text-white mb-2">Failed to Load</h2>
          <p className="text-white/50 text-sm mb-6">{userMessage(fetchError)}</p>
          <Button onClick={loadProfile} className="bg-primary text-white">Try Again</Button>
        </div>
      </div>
    );
  }

  if (isOwnProfile && !user) {
    return (
      <div className="min-h-screen pt-24 flex items-center justify-center px-6">
        <div className="text-center p-10 rounded-2xl bg-white/5 border border-border max-w-md w-full">
          <User className="w-16 h-16 mx-auto text-cyan-400 mb-4" />
          <h2 className="font-orbitron text-2xl font-bold text-white mb-2">Sign In Required</h2>
          <p className="text-white/50 text-sm mb-6">Please sign in to view your profile.</p>
          <Button asChild className="bg-primary text-white w-full"><Link to="/signin">Sign In</Link></Button>
        </div>
      </div>
    );
  }

  if (notFound || !profile) {
    return (
      <div className="min-h-screen pt-24 flex items-center justify-center px-6">
        <div className="text-center p-10 rounded-2xl bg-white/5 border border-border max-w-md w-full">
          <User className="w-16 h-16 mx-auto text-white/60 mb-4" />
          <h2 className="font-orbitron text-2xl font-bold text-white mb-2">Player Not Found</h2>
          <p className="text-white/50 text-sm mb-6">This profile does not exist.</p>
          <Button asChild variant="outline" className="border-border text-white hover:bg-white/10"><Link to="/">Back to Home</Link></Button>
        </div>
      </div>
    );
  }

  const fullName = [profile.first_name, profile.last_name].filter(Boolean).join(' ');
  const joinedDate = format(new Date(profile.created_at), 'MMMM yyyy');
  const postsLabel = isOwnProfile ? 'My Posts' : profile.username + "'s Posts";
  const grad = roleGradient(profile.role);
  const badge = roleBadge(profile.role);

  return (
    <div className="min-h-screen pt-20 pb-16">
      <ProfileSEO username={profile.username} />
      <div className="max-w-4xl mx-auto px-4 sm:px-6">
        <div className={'relative h-44 sm:h-56 rounded-2xl overflow-hidden mb-0 bg-gradient-to-r ' + grad}>
          <BannerBg url={profile.banner_url} />
          <div className="absolute inset-0 bg-gradient-to-t from-black/60 to-transparent" />
          <BannerUploadBtn show={isOwnProfile} uploading={isUploadingBanner} onClick={() => bannerRef.current?.click()} />
          <input ref={bannerRef} type="file" accept="image/*" className="hidden" onChange={(e) => { const f = e.target.files?.[0]; if (f) uploadFile(f, 'banner', 'banner_url', setIsUploadingBanner); }} />
        </div>

        <div className="relative -mt-16 mx-2 sm:mx-0 rounded-2xl bg-card border border-border p-5 sm:p-6 mb-4">
          <div className="flex flex-col sm:flex-row items-start gap-5">
            <div className="relative flex-shrink-0 -mt-14 sm:-mt-16">
              <div className="w-20 h-20 sm:w-24 sm:h-24 rounded-full overflow-hidden border-4 border-card">
                {isUploadingAvatar ? <div className="w-full h-full bg-white/10 flex items-center justify-center"><Loader2 className="w-8 h-8 animate-spin text-cyan-400" /></div> : <AvatarDisplay url={profile.avatar_url} username={profile.username} />}
              </div>
              <AvatarUploadBtn show={isOwnProfile} uploading={isUploadingAvatar} onClick={() => avatarRef.current?.click()} />
              <input ref={avatarRef} type="file" accept="image/*" className="hidden" onChange={(e) => { const f = e.target.files?.[0]; if (f) uploadFile(f, 'avatar', 'avatar_url', setIsUploadingAvatar); }} />
            </div>
            <div className="flex-1 min-w-0 pt-1 sm:pt-0">
              <div className="flex flex-wrap items-center gap-2 mb-1">
                <h1 className="font-orbitron text-xl sm:text-2xl font-bold text-white truncate">{profile.username}</h1>
                <span className={'text-xs px-2.5 py-1 rounded-full font-bold border flex items-center ' + badge}>
                  <AdminBadge show={profile.role === 'ADMIN'} />{profile.role}
                </span>
                {/* GamerCred tier badge */}
                <span className={`text-xs px-2.5 py-1 rounded-full font-bold border border-border bg-white/5 flex items-center gap-1 ${credTier.color}`}>
                  <Zap className="w-3 h-3" />{credTier.icon} {credTier.label}
                </span>
                {/* Win badge if user has won tournaments */}
                {tourneyEntries.some(e => e.status === 'winner') && (
                  <span className="text-xs px-2 py-1 rounded-full bg-yellow-500/20 text-yellow-400 border border-yellow-500/30 flex items-center">
                    <Award className="w-3 h-3 mr-1" />Champion
                  </span>
                )}
              </div>
              {fullName ? <p className="text-white/60 text-sm mb-1">{fullName}</p> : null}
              <PrivateInfo show={isOwnProfile} label="Email" value={profile.email} />
              <PrivateInfo show={isOwnProfile} label="Phone" value={profile.phone} />
              <div className="flex items-center gap-1.5 text-xs text-white/60 mt-1">
                <Calendar className="w-3 h-3" /><span>Joined {joinedDate}</span>
              </div>
              <BioText show={!isEditing} bio={profile.bio} isOwn={isOwnProfile} />
              <SocialRow show={!isEditing} twitter={profile.twitter_username} discord={profile.discord_username} />
            </div>
            <div className="flex flex-col gap-2">
              <EditBtn show={isOwnProfile && !isEditing} onClick={() => setIsEditing(true)} />
              {isOwnProfile && (
                <Button
                  size="sm"
                  onClick={() => setShowQuickTournament(true)}
                  className="h-8 text-xs bg-primary text-white"
                >
                  <Zap className="w-3.5 h-3.5 mr-1.5" />Quick Tournament
                </Button>
              )}
              <Button
                size="sm"
                variant="outline"
                onClick={() => {
                  const url = `${window.location.origin}/profile/${profile.username}`;
                  navigator.clipboard.writeText(url);
                  toast.success('Profile link copied!');
                }}
                className="h-8 text-xs border-border text-white hover:bg-white/10"
              >
                <Share2 className="w-3.5 h-3.5 mr-1.5" />Share
              </Button>
            </div>
          </div>
          <EditPanel show={isEditing} form={editForm} saving={isSaving} onChange={setEditForm} onSave={handleSave} onCancel={() => setIsEditing(false)} />
        </div>

        {/* 3D Holographic GamerCred Card + Level Progress */}
        <div className="mb-5 grid grid-cols-1 md:grid-cols-[260px_1fr] gap-4 items-stretch">
          <div className="flex justify-center md:justify-start">
            <PlayerCard3D
              username={profile.username}
              avatarUrl={profile.avatar_url}
              gamerCred={credScore}
              level={level}
              winRate={winRate}
              wins={wins}
              matchesPlayed={matchesPlayed}
              region={(profile as { region?: string | null }).region ?? null}
              verified={credScore >= 900}
              compact
            />
          </div>

          <div className="p-5 rounded-2xl bg-card border border-border flex flex-col justify-between">
            <div className="flex items-center justify-between mb-3 flex-wrap gap-2">
              <LevelBadge level={level} xp={xp} size="md" />
              <div className="flex items-center gap-3 text-xs text-muted-foreground">
                <span className="flex items-center gap-1">
                  <TrendingUp className="w-3.5 h-3.5 text-cyan-400" />
                  <span className="text-white font-bold tabular-nums">{xp.toLocaleString()}</span> XP total
                </span>
                <span className="flex items-center gap-1">
                  <Zap className={`w-3.5 h-3.5 ${credTier.color}`} />
                  <span className={`font-bold tabular-nums ${credTier.color}`}>{credScore}</span> GamerCred
                </span>
              </div>
            </div>
            <p className="text-xs text-muted-foreground mb-4 leading-relaxed">
              Your 3D GamerCred card updates automatically from verified tournament matches, wins, and community standing.
            </p>
            <div className="space-y-1.5">
              <div className="flex justify-between text-[11px] text-muted-foreground">
                <span>Level {level} → {level + 1}</span>
                <span>{levelMeta.progressPct}% · {levelMeta.xpRemaining > 0 ? `${levelMeta.xpRemaining} XP to go` : 'Max!'}</span>
              </div>
              <div className="h-2 rounded-full bg-white/[0.08] overflow-hidden">
                <div
                  className="h-full rounded-full bg-primary transition-all duration-700"
                  style={{ width: `${levelMeta.progressPct}%` }}
                />
              </div>
            </div>
          </div>
        </div>

        <div className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-7 gap-3 mb-4">
          {[
            { icon: MessageSquare, label: 'Posts',       value: posts.length,                                           color: 'text-cyan-400' },
            { icon: Flame,         label: 'Likes',       value: totalLikes,                                             color: 'text-orange-400' },
            { icon: Trophy,        label: 'Tournaments', value: tourneyEntries.length,                                  color: 'text-yellow-400' },
            { icon: Award,         label: 'Wins',        value: wins,                                                   color: 'text-green-400' },
            { icon: Target,        label: 'Win Rate',    value: `${winRate}%`,                                          color: 'text-purple-400' },
            { icon: Swords,        label: 'Matches',     value: matchesPlayed,                                          color: 'text-blue-400' },
            { icon: Gem,           label: 'PP Balance',  value: ppBalance.toLocaleString(),                             color: 'text-emerald-400' },
          ].map((s) => (
            <div key={s.label} className="p-4 rounded-xl bg-white/5 border border-border text-center hover:border-foreground/30 transition-all">
              <s.icon className={'w-5 h-5 mx-auto mb-1.5 ' + s.color} />
              <div className="font-orbitron text-xl font-bold text-white">{s.value}</div>
              <div className="text-xs text-white/60 mt-0.5">{s.label}</div>
            </div>
          ))}
        </div>

        <div className="rounded-2xl bg-white/5 border border-border overflow-hidden">
          <div className="flex border-b border-border">
            {tabs.map((tab) => (
              <button key={tab.id} type="button" aria-label={tab.label} onClick={() => setActiveTab(tab.id)} className={'flex items-center gap-1.5 sm:gap-2 px-2 sm:px-5 py-3 sm:py-3.5 text-xs sm:text-sm font-medium transition-all flex-1 justify-center min-h-[44px] ' + (activeTab === tab.id ? 'text-cyan-400 border-b-2 border-cyan-400 bg-cyan-500/5' : 'text-white/60 hover:text-white/70 hover:bg-white/5')}>
                <tab.icon className="w-4 h-4" /><span className="hidden sm:inline">{tab.label}</span>
              </button>
            ))}
          </div>
          <div className="p-5">
            <div className="flex items-center justify-between mb-4">
              <h2 className="font-orbitron font-bold text-sm text-white/80">{activeTab === 'posts' ? postsLabel : activeTab === 'tournaments' ? 'Tournament History' : 'Achievements'}</h2>
              {activeTab === 'posts' && isOwnProfile ? (
                <Button asChild size="sm" className="h-7 text-xs bg-primary text-white"><Link to="/community">New Post</Link></Button>
              ) : null}
            </div>
            <TabPosts active={activeTab === 'posts'} posts={posts} isOwn={isOwnProfile} />
            <TabTournaments active={activeTab === 'tournaments'} userId={profile?.id ?? ''} />
            <TabAchievements
                  active={activeTab === 'achievements'}
                  joinedAt={profile?.created_at ?? null}
                  postCount={posts.length}
                  tournamentCount={tourneyEntries.length}
                  wonCount={wins}
                />
          </div>
        </div>
      </div>
      {isOwnProfile && (
        <QuickTournamentModal open={showQuickTournament} onOpenChange={setShowQuickTournament} />
      )}
    </div>
  );
}