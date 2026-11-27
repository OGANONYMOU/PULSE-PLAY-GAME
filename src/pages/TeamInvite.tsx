import React, { useEffect, useState } from 'react';
import { useParams, Link, useNavigate } from 'react-router-dom';
import { Users, Trophy, CheckCircle2, Loader2, ShieldAlert, ArrowRight } from 'lucide-react';
import { toast } from 'sonner';
import { supabase } from '@/lib/supabase';
import { useAuth } from '@/contexts/AuthContext';
import { SEO } from '@/components/SEO';
import { Button } from '@/components/ui/button';

interface InvitePreview {
  id: string;
  tournament_id: string;
  team_name: string;
  max_uses: number;
  uses_count: number;
  expires_at: string;
  tournaments?: { name: string; date: string } | null;
  profiles?: { username: string } | null;
}

export function TeamInvite(): React.ReactElement {
  const { token } = useParams<{ token: string }>();
  const navigate = useNavigate();
  const { isAuthenticated } = useAuth();

  const [invite, setInvite] = useState<InvitePreview | null>(null);
  const [loading, setLoading] = useState(true);
  const [joining, setJoining] = useState(false);

  useEffect(() => {
    if (!token) {
      setLoading(false);
      return;
    }
    let cancelled = false;

    async function loadInvite() {
      try {
        // eslint-disable-next-line @typescript-eslint/no-explicit-any
        const { data } = await (supabase as any)
          .from('team_invites')
          .select('id, tournament_id, team_name, max_uses, uses_count, expires_at, tournaments(name, date), profiles:captain_id(username)')
          .eq('token', token)
          .maybeSingle();

        if (!cancelled) setInvite((data as InvitePreview | null) ?? null);
      } finally {
        if (!cancelled) setLoading(false);
      }
    }

    loadInvite();
    return () => { cancelled = true; };
  }, [token]);

  const handleAccept = async () => {
    if (!token) return;
    setJoining(true);
    try {
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const { data, error } = await (supabase as any).rpc('accept_team_invite', { p_token: token });
      if (error) throw error;
      const res = data as { tournament_id: string; team_name: string; already_member?: boolean };
      toast.success(
        res.already_member
          ? `You're already on ${res.team_name}!`
          : `Joined squad ${res.team_name}!`
      );
      navigate(`/tournaments/${res.tournament_id}`);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Unable to accept invite');
    } finally {
      setJoining(false);
    }
  };

  if (loading) {
    return (
      <div className="min-h-screen pt-24 flex items-center justify-center">
        <SEO title="Squad Invite" noindex />
        <Loader2 className="w-8 h-8 animate-spin text-cyan-400" />
      </div>
    );
  }

  if (!invite) {
    return (
      <div className="min-h-screen pt-24 flex items-center justify-center px-4">
        <SEO title="Invalid Invite" noindex />
        <div className="max-w-md w-full rounded-2xl border border-border bg-white/5 p-8 text-center space-y-4">
          <ShieldAlert className="w-12 h-12 text-amber-400 mx-auto" />
          <h1 className="font-orbitron text-xl font-bold text-white">Invite Link Unavailable</h1>
          <p className="text-sm text-white/60">
            This squad invite link is invalid, expired, or requires you to sign in first.
          </p>
          <Button asChild className="bg-cyan-500 text-black font-bold w-full">
            <Link to={isAuthenticated ? '/tournaments' : `/signin?next=/team-invite/${token ?? ''}`}>
              {isAuthenticated ? 'Browse Tournaments' : 'Sign In to View Invite'}
            </Link>
          </Button>
        </div>
      </div>
    );
  }

  const isExpired = new Date(invite.expires_at) < new Date();
  const isFull = invite.uses_count >= invite.max_uses;

  return (
    <div className="min-h-screen pt-24 pb-16 px-4 flex items-center justify-center">
      <SEO title={`Join ${invite.team_name}`} noindex />
      <div className="max-w-md w-full gaming-card p-6 sm:p-8 text-center space-y-5">
        <div className="w-14 h-14 rounded-2xl bg-cyan-500/15 border border-cyan-500/30 flex items-center justify-center mx-auto">
          <Users className="w-7 h-7 text-cyan-400" />
        </div>

        <div className="space-y-1.5">
          <p className="text-[11px] uppercase tracking-wider text-cyan-400 font-bold">Squad Invitation</p>
          <h1 className="font-orbitron text-2xl font-black text-white">{invite.team_name}</h1>
          {invite.profiles?.username && (
            <p className="text-xs text-white/60">Invited by @{invite.profiles.username}</p>
          )}
        </div>

        {invite.tournaments && (
          <div className="rounded-xl bg-white/[0.04] border border-white/10 p-3.5 text-left flex items-center gap-3">
            <Trophy className="w-5 h-5 text-amber-400 flex-shrink-0" />
            <div className="min-w-0">
              <p className="text-xs font-bold text-white truncate">{invite.tournaments.name}</p>
              <p className="text-[11px] text-white/55">
                Slots filled: {invite.uses_count} / {invite.max_uses}
              </p>
            </div>
          </div>
        )}

        {isExpired || isFull ? (
          <p className="text-xs text-rose-300 font-semibold">
            {isExpired ? 'This invite link has expired.' : 'This squad roster is already full.'}
          </p>
        ) : (
          <Button
            onClick={handleAccept}
            disabled={joining}
            className="w-full bg-cyan-500 hover:bg-cyan-400 text-black font-bold"
          >
            {joining ? (
              <Loader2 className="w-4 h-4 animate-spin" />
            ) : (
              <>
                <CheckCircle2 className="w-4 h-4 mr-1.5" /> Join Squad <ArrowRight className="w-4 h-4 ml-1" />
              </>
            )}
          </Button>
        )}
      </div>
    </div>
  );
}
