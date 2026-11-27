import React, { useEffect, useState } from 'react';
import { useParams, Link } from 'react-router-dom';
import {
  Building2, Trophy, Users, CheckCircle2, Calendar, ArrowRight,
  Loader2, Layers, Globe,
} from 'lucide-react';
import { format } from 'date-fns';
import { supabase } from '@/lib/supabase';
import { SEO } from '@/components/SEO';
import { Button } from '@/components/ui/button';

interface SpaceRecord {
  id: string;
  slug: string;
  name: string;
  description: string | null;
  tagline: string | null;
  accent_color: string | null;
  avatar_url: string | null;
  banner_url: string | null;
  verified_status: string | null;
  follower_count: number;
  tournament_count: number;
  website_url: string | null;
}

interface SpaceTournament {
  id: string;
  name: string;
  status: string;
  date: string;
  prize_pool: string;
  current_players: number;
  max_players: number;
}

interface SpaceCircuit {
  id: string;
  slug: string;
  name: string;
  season_label: string;
  description: string;
}

export function OrganizerSpace(): React.ReactElement {
  const { slug } = useParams<{ slug: string }>();
  const [space, setSpace] = useState<SpaceRecord | null>(null);
  const [tournaments, setTournaments] = useState<SpaceTournament[]>([]);
  const [circuits, setCircuits] = useState<SpaceCircuit[]>([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    if (!slug) {
      setLoading(false);
      return;
    }
    let cancelled = false;

    async function loadSpace() {
      setLoading(true);
      try {
        // eslint-disable-next-line @typescript-eslint/no-explicit-any
        const { data: org } = await (supabase as any)
          .from('organizers')
          .select('id, slug, name, description, tagline, accent_color, avatar_url, banner_url, verified_status, follower_count, tournament_count, website_url')
          .eq('slug', slug)
          .maybeSingle();

        if (cancelled || !org) {
          if (!cancelled) setSpace(null);
          return;
        }

        const typedOrg = org as SpaceRecord;
        setSpace(typedOrg);

        const [{ data: tRows }, { data: cRows }] = await Promise.all([
          // eslint-disable-next-line @typescript-eslint/no-explicit-any
          (supabase as any)
            .from('tournaments')
            .select('id, name, status, date, prize_pool, current_players, max_players')
            .eq('organizer_id', typedOrg.id)
            .neq('status', 'cancelled')
            .order('date', { ascending: false })
            .limit(12),
          // eslint-disable-next-line @typescript-eslint/no-explicit-any
          (supabase as any)
            .from('circuits')
            .select('id, slug, name, season_label, description')
            .eq('organizer_id', typedOrg.id)
            .eq('is_active', true)
            .limit(6),
        ]);

        if (!cancelled) {
          setTournaments((tRows as SpaceTournament[]) ?? []);
          setCircuits((cRows as SpaceCircuit[]) ?? []);
        }
      } finally {
        if (!cancelled) setLoading(false);
      }
    }

    loadSpace();
    return () => { cancelled = true; };
  }, [slug]);

  if (loading) {
    return (
      <div className="min-h-screen pt-24 flex items-center justify-center">
        <Loader2 className="w-8 h-8 animate-spin text-cyan-400" />
      </div>
    );
  }

  if (!space) {
    return (
      <div className="min-h-screen pt-24 flex items-center justify-center px-4">
        <div className="max-w-md w-full rounded-2xl border border-border bg-white/5 p-8 text-center space-y-4">
          <Building2 className="w-12 h-12 text-white/40 mx-auto" />
          <h1 className="font-orbitron text-xl font-bold text-white">Space Not Found</h1>
          <p className="text-sm text-white/60">This organizer hub doesn&apos;t exist or is private.</p>
          <Button asChild className="bg-cyan-500 text-black font-bold">
            <Link to="/tournaments">Browse Tournaments</Link>
          </Button>
        </div>
      </div>
    );
  }

  const accent = space.accent_color || '#06b6d4';

  return (
    <div className="min-h-screen pt-20 pb-24 px-4 sm:px-6">
      <SEO
        title={`${space.name} — Organizer Space`}
        description={space.tagline || space.description || `Compete in tournaments hosted by ${space.name} on PulsePlay.`}
        url={`/space/${space.slug}`}
      />

      <div className="max-w-6xl mx-auto space-y-8">
        {/* Branded Hero Banner */}
        <div
          className="rounded-3xl border overflow-hidden relative bg-white/[0.03]"
          style={{ borderColor: `${accent}44` }}
        >
          <div
            className="h-36 sm:h-48 w-full relative"
            style={{
              background: space.banner_url
                ? `url(${space.banner_url}) center/cover no-repeat`
                : `linear-gradient(135deg, ${accent}33 0%, #0b101d 100%)`,
            }}
          />
          <div className="p-6 sm:p-8 flex flex-col sm:flex-row sm:items-end justify-between gap-4 -mt-12 relative z-10">
            <div className="flex items-end gap-4">
              <div
                className="w-20 h-20 rounded-2xl border-2 bg-[#0d111a] flex items-center justify-center overflow-hidden shadow-xl flex-shrink-0"
                style={{ borderColor: accent }}
              >
                {space.avatar_url ? (
                  <img src={space.avatar_url} alt={space.name} className="w-full h-full object-cover" />
                ) : (
                  <Building2 className="w-9 h-9" style={{ color: accent }} />
                )}
              </div>
              <div className="pb-1">
                <div className="flex items-center gap-2">
                  <h1 className="font-orbitron text-2xl sm:text-3xl font-black text-white">{space.name}</h1>
                  {(space.verified_status === 'verified' || space.verified_status === 'featured') && (
                    <CheckCircle2 className="w-5 h-5 text-cyan-400" />
                  )}
                </div>
                <p className="text-sm text-white/70 mt-0.5">
                  {space.tagline || space.description || 'Official PulsePlay Organizer Space'}
                </p>
              </div>
            </div>

            <div className="flex items-center gap-4 text-xs text-white/70">
              <span className="inline-flex items-center gap-1.5">
                <Trophy className="w-4 h-4 text-amber-400" /> {tournaments.length} Events
              </span>
              <span className="inline-flex items-center gap-1.5">
                <Users className="w-4 h-4 text-cyan-400" /> {space.follower_count ?? 0} Followers
              </span>
              {space.website_url && (
                <a
                  href={space.website_url}
                  target="_blank"
                  rel="noreferrer"
                  className="inline-flex items-center gap-1 text-cyan-400 hover:underline"
                >
                  <Globe className="w-4 h-4" /> Website
                </a>
              )}
            </div>
          </div>
        </div>

        {/* Active Competition Circuits */}
        {circuits.length > 0 && (
          <section className="space-y-3">
            <h2 className="font-orbitron text-lg font-bold text-white flex items-center gap-2">
              <Layers className="w-5 h-5 text-cyan-400" /> Active Circuits
            </h2>
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              {circuits.map((c) => (
                <div key={c.id} className="rounded-2xl border border-border bg-white/[0.03] p-5 space-y-1.5">
                  <span className="text-[10px] font-bold uppercase tracking-wider text-cyan-300">
                    {c.season_label}
                  </span>
                  <h3 className="font-orbitron font-bold text-base text-white">{c.name}</h3>
                  {c.description && <p className="text-xs text-white/60">{c.description}</p>}
                </div>
              ))}
            </div>
          </section>
        )}

        {/* Hosted Tournaments */}
        <section className="space-y-4">
          <h2 className="font-orbitron text-lg font-bold text-white flex items-center gap-2">
            <Trophy className="w-5 h-5 text-amber-400" /> Hosted Tournaments
          </h2>
          {tournaments.length === 0 ? (
            <div className="rounded-2xl border border-border bg-white/5 p-8 text-center text-sm text-white/60">
              No active tournaments hosted in this space yet.
            </div>
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
              {tournaments.map((t) => (
                <Link
                  key={t.id}
                  to={`/tournaments/${t.id}`}
                  className="rounded-2xl border border-border bg-white/[0.03] hover:border-cyan-500/40 transition-colors p-5 flex flex-col justify-between gap-3"
                >
                  <div className="space-y-1.5">
                    <span className="px-2 py-0.5 rounded-full text-[10px] font-bold uppercase bg-white/10 text-cyan-300">
                      {t.status}
                    </span>
                    <h3 className="font-orbitron font-bold text-sm text-white">{t.name}</h3>
                    <p className="text-xs text-white/55 flex items-center gap-1.5">
                      <Calendar className="w-3.5 h-3.5" />
                      {format(new Date(t.date), 'MMM d, yyyy · HH:mm')}
                    </p>
                  </div>
                  <div className="flex items-center justify-between pt-3 border-t border-white/10 text-xs">
                    <span className="text-white/70">
                      {t.current_players}/{t.max_players} players
                    </span>
                    <span className="text-cyan-400 font-bold inline-flex items-center gap-1">
                      Open <ArrowRight className="w-3.5 h-3.5" />
                    </span>
                  </div>
                </Link>
              ))}
            </div>
          )}
        </section>
      </div>
    </div>
  );
}
