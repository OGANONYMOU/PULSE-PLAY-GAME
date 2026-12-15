import { Link } from 'react-router-dom';
import { motion } from 'framer-motion';
import { Trophy, Bell, Crosshair } from 'lucide-react';
import { formatDistanceToNow } from 'date-fns';
import { PlayerAvatar } from './PlayerAvatar';
import { type BRStanding, type Fixture, type Participant, type Standing, type TournPost } from './types';

// ── Participants list ──────────────────────────────────────────────────────
export function ParticipantsList({ participants, checkedInCount }: {
  participants: Participant[]; checkedInCount: number;
}) {
  const sorted = [...participants].sort((a, b) => {
    if (a.status === 'checked_in' && b.status !== 'checked_in') return -1;
    if (b.status === 'checked_in' && a.status !== 'checked_in') return 1;
    return new Date(a.joined_at).getTime() - new Date(b.joined_at).getTime();
  });
  return (
    <div className="space-y-2">
      <div className="flex items-center justify-between mb-3">
        <p className="text-xs text-white/60">{participants.length} registered · {checkedInCount} checked in</p>
      </div>
      {sorted.map((p, i) => (
        <motion.div key={p.id} initial={{ opacity: 0, x: -8 }} animate={{ opacity: 1, x: 0 }} transition={{ delay: i * 0.03 }}
          className="flex items-center gap-3 p-3 rounded-xl bg-white/[0.03] border border-border">
          <Link to={`/profile/${p.profiles?.username}`}>
            <PlayerAvatar username={p.profiles?.username ?? '?'} url={p.profiles?.avatar_url} />
          </Link>
          <div className="flex-1 min-w-0">
            <Link to={`/profile/${p.profiles?.username}`}>
              <p className="text-sm font-semibold text-white hover:text-cyan-400 transition-colors">{p.profiles?.username ?? '—'}</p>
            </Link>
            {p.in_game_username && <p className="text-[11px] text-white/60">IGN: {p.in_game_username}</p>}
          </div>
          {p.seed && <span className="text-[11px] font-mono text-white/60">#{p.seed}</span>}
          <span className={`text-[11px] px-2 py-0.5 rounded-full border font-bold ${
            p.status === 'checked_in' ? 'bg-green-500/15 border-green-500/25 text-green-400' :
            p.status === 'dropped' ? 'bg-red-500/10 border-red-500/20 text-red-400/60' :
            'bg-white/[0.06] border-border text-white/60'
          }`}>
            {p.status === 'checked_in' ? '✓ Ready' : p.status === 'dropped' ? 'Eliminated' : 'Registered'}
          </span>
        </motion.div>
      ))}
    </div>
  );
}

// ── Live feed ──────────────────────────────────────────────────────────────
export function LiveFeed({ posts }: { posts: TournPost[] }) {
  const TYPE_STYLE: Record<string, string> = {
    bracket: 'bg-cyan-500/10 border-cyan-500/20 text-cyan-300',
    result: 'bg-green-500/10 border-green-500/20 text-green-300',
    system: 'bg-purple-500/10 border-purple-500/20 text-purple-300',
    update: 'bg-white/5 border-border text-white/60',
    hype: 'bg-yellow-500/10 border-yellow-500/20 text-yellow-300',
  };
  return (
    <div className="space-y-3">
      {posts.length === 0 ? (
        <div className="text-center py-12">
          <Bell className="w-10 h-10 mx-auto text-white/50 mb-3" />
          <p className="text-white/60 text-sm">No updates posted yet.</p>
        </div>
      ) : posts.map((p, i) => (
        <motion.div key={p.id} initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: i * 0.04 }}
          className={`p-3.5 rounded-xl border ${TYPE_STYLE[p.type] ?? TYPE_STYLE.update}`}>
          <p className="text-sm leading-relaxed">{p.content}</p>
          <p className="text-[11px] text-white/60 mt-1.5">
            {formatDistanceToNow(new Date(p.created_at), { addSuffix: true })}
            {p.profiles && <span className="ml-2">by @{p.profiles.username}</span>}
          </p>
        </motion.div>
      ))}
    </div>
  );
}

// ── Fixture view (for football/league tournaments) ──────────────────────────
export function FixtureView({ fixtures, onOpenFixture }: { fixtures: Fixture[]; onOpenFixture?: (f: Fixture) => void }) {
  if (fixtures.length === 0) return (
    <div className="text-center py-16">
      <Trophy className="w-14 h-14 mx-auto text-white/50 mb-4" />
      <p className="text-white/60 text-sm">Fixtures not generated yet.</p>
      <p className="text-white/60 text-xs mt-1">Waiting for registration to complete.</p>
    </div>
  );

  const fixturesByRound = fixtures.reduce((acc, f) => {
    acc[f.round] = acc[f.round] || [];
    acc[f.round].push(f);
    return acc;
  }, {} as Record<number, Fixture[]>);

  return (
    <div className="space-y-6">
      {Object.entries(fixturesByRound).map(([round, roundFixtures]) => (
        <div key={round} className="space-y-3">
          <div className="flex items-center gap-3 mb-4">
            <div className="h-px flex-1 bg-white/10" />
            <span className="text-xs font-orbitron font-bold text-white/50">Round {round}</span>
            <div className="h-px flex-1 bg-white/10" />
          </div>
          <div className="grid gap-2">
            {roundFixtures.map(f => {
              const homeWon = f.winner_id === f.home_participant_id;
              const awayWon = f.winner_id === f.away_participant_id;
              return (
                <motion.div
                  key={f.id}
                  initial={{ opacity: 0, y: 4 }}
                  animate={{ opacity: 1, y: 0 }}
                  onClick={() => onOpenFixture?.(f)}
                  className={`flex items-center gap-3 p-3 rounded-xl border ${
                    f.is_walkover ? 'bg-orange-500/5 border-orange-500/20' :
                    f.status === 'completed' ? 'bg-green-500/5 border-green-500/20' :
                    f.status === 'in_progress' ? 'bg-cyan-500/5 border-cyan-500/30' :
                    'bg-white/[0.03] border-border'
                  } ${onOpenFixture ? 'cursor-pointer hover:bg-white/5' : ''} transition-all`}
                >
                  <div className={`flex-1 flex items-center justify-end gap-2 ${f.status === 'completed' && !homeWon ? 'opacity-40' : ''}`}>
                    <span className={`text-sm font-semibold ${homeWon ? 'text-green-400' : 'text-white'}`}>{f.home_participant?.username ?? 'TBD'}</span>
                    <PlayerAvatar username={f.home_participant?.username ?? '?'} url={f.home_participant?.avatar_url} />
                  </div>
                  <div className="px-3 py-1.5 rounded-lg bg-white/5 border border-border min-w-[80px] text-center">
                    {f.is_walkover ? (
                      <span className="text-[11px] font-orbitron font-bold text-orange-400 tracking-wider">W/O</span>
                    ) : f.status === 'completed' ? (
                      <span className="font-orbitron font-black text-lg text-white">{f.home_score} - {f.away_score}</span>
                    ) : (
                      <span className="text-xs text-white/60">VS</span>
                    )}
                  </div>
                  <div className={`flex-1 flex items-center gap-2 ${f.status === 'completed' && !awayWon ? 'opacity-40' : ''}`}>
                    <PlayerAvatar username={f.away_participant?.username ?? '?'} url={f.away_participant?.avatar_url} />
                    <span className={`text-sm font-semibold ${awayWon ? 'text-green-400' : 'text-white'}`}>{f.away_participant?.username ?? 'TBD'}</span>
                  </div>
                  {f.status === 'in_progress' && <span className="text-[11px] text-cyan-400 animate-pulse">● Live</span>}
                  {f.is_walkover && <span className="text-[11px] text-orange-400/70 font-mono">walkover</span>}
                </motion.div>
              );
            })}
          </div>
        </div>
      ))}
    </div>
  );
}

// ── Standings table (for league/round-robin tournaments) ────────────────────
export function StandingsTable({ standings }: { standings: Standing[] }) {
  if (standings.length === 0) return (
    <div className="text-center py-16">
      <Trophy className="w-14 h-14 mx-auto text-white/50 mb-4" />
      <p className="text-white/60 text-sm">Standings not available yet.</p>
      <p className="text-white/60 text-xs mt-1">Waiting for matches to complete.</p>
    </div>
  );

  const sorted = [...standings].sort((a, b) => {
    if (b.points !== a.points) return b.points - a.points;
    if (b.goal_difference !== a.goal_difference) return b.goal_difference - a.goal_difference;
    return b.goals_for - a.goals_for;
  });

  return (
    <div className="overflow-x-auto">
      <table className="w-full">
        <thead>
          <tr className="border-b border-border">
            <th className="text-left py-3 px-2 text-[11px] font-bold text-white/60 uppercase tracking-wider">#</th>
            <th className="text-left py-3 px-2 text-[11px] font-bold text-white/60 uppercase tracking-wider">Player</th>
            <th className="text-center py-3 px-2 text-[11px] font-bold text-white/60 uppercase tracking-wider">P</th>
            <th className="text-center py-3 px-2 text-[11px] font-bold text-white/60 uppercase tracking-wider">W</th>
            <th className="text-center py-3 px-2 text-[11px] font-bold text-white/60 uppercase tracking-wider">D</th>
            <th className="text-center py-3 px-2 text-[11px] font-bold text-white/60 uppercase tracking-wider">L</th>
            <th className="text-center py-3 px-2 text-[11px] font-bold text-white/60 uppercase tracking-wider">GF</th>
            <th className="text-center py-3 px-2 text-[11px] font-bold text-white/60 uppercase tracking-wider">GA</th>
            <th className="text-center py-3 px-2 text-[11px] font-bold text-white/60 uppercase tracking-wider">GD</th>
            <th className="text-center py-3 px-2 text-[11px] font-bold text-white/60 uppercase tracking-wider">Pts</th>
            <th className="text-left py-3 px-2 text-[11px] font-bold text-white/60 uppercase tracking-wider">Form</th>
          </tr>
        </thead>
        <tbody>
          {sorted.map((s, i) => (
            <tr key={s.participant_id} className="border-b border-border hover:bg-white/[0.03] transition-colors">
              <td className="py-3 px-2">
                <span className={`inline-flex items-center justify-center w-6 h-6 rounded-lg text-xs font-bold ${
                  i === 0 ? 'bg-yellow-500/20 text-yellow-400' :
                  i === 1 ? 'bg-slate-400/20 text-foreground/85' :
                  i === 2 ? 'bg-orange-600/20 text-orange-400' :
                  'bg-white/5 text-white/50'
                }`}>
                  {i + 1}
                </span>
              </td>
              <td className="py-3 px-2">
                <div className="flex items-center gap-2">
                  <PlayerAvatar username={s.username} url={s.avatar_url} />
                  <span className="text-sm font-medium text-white">{s.username}</span>
                </div>
              </td>
              <td className="py-3 px-2 text-center text-sm text-white/60">{s.played}</td>
              <td className="py-3 px-2 text-center text-sm text-green-400">{s.won}</td>
              <td className="py-3 px-2 text-center text-sm text-yellow-400">{s.drawn}</td>
              <td className="py-3 px-2 text-center text-sm text-red-400">{s.lost}</td>
              <td className="py-3 px-2 text-center text-sm text-white/60">{s.goals_for}</td>
              <td className="py-3 px-2 text-center text-sm text-white/60">{s.goals_against}</td>
              <td className="py-3 px-2 text-center text-sm font-bold text-cyan-400">{s.goal_difference > 0 ? '+' : ''}{s.goal_difference}</td>
              <td className="py-3 px-2 text-center">
                <span className="font-orbitron font-black text-lg text-white">{s.points}</span>
              </td>
              <td className="py-3 px-2">
                <div className="flex gap-1">
                  {s.form.slice(-5).map((r, idx) => (
                    <span key={idx} className={`w-5 h-5 rounded text-[11px] font-bold flex items-center justify-center ${
                      r === 'W' ? 'bg-green-500/20 text-green-400' :
                      r === 'D' ? 'bg-yellow-500/20 text-yellow-400' :
                      'bg-red-500/20 text-red-400'
                    }`}>
                      {r}
                    </span>
                  ))}
                </div>
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

// ── Battle Royale standings ────────────────────────────────────────────────
export function BRStandingsTable({ standings }: { standings: BRStanding[] }) {
  if (standings.length === 0) return (
    <div className="text-center py-16">
      <Crosshair className="w-14 h-14 mx-auto text-white/50 mb-4" />
      <p className="text-white/60 text-sm">No battle royale stats yet.</p>
      <p className="text-white/60 text-xs mt-1">Stats will appear as matches are recorded.</p>
    </div>
  );

  const sorted = [...standings].sort((a, b) => b.total_points - a.total_points);

  return (
    <div className="overflow-x-auto">
      <table className="w-full">
        <thead>
          <tr className="border-b border-border">
            {['#', 'Player', 'MP', 'Kills', 'Placement Pts', 'Total Pts', '#1 Wins', 'Avg Pos'].map(h => (
              <th key={h} className={`${h === 'Player' ? 'text-left' : 'text-center'} py-3 px-2 text-[11px] font-bold text-white/60 uppercase tracking-wider`}>{h}</th>
            ))}
          </tr>
        </thead>
        <tbody>
          {sorted.map((s, i) => (
            <tr key={s.participant_id} className="border-b border-border hover:bg-white/[0.03] transition-colors">
              <td className="py-3 px-2">
                <span className={`inline-flex items-center justify-center w-6 h-6 rounded-lg text-xs font-bold ${
                  i === 0 ? 'bg-yellow-500/20 text-yellow-400' :
                  i === 1 ? 'bg-slate-400/20 text-foreground/85' :
                  i === 2 ? 'bg-orange-600/20 text-orange-400' :
                  'bg-white/5 text-white/50'
                }`}>{i + 1}</span>
              </td>
              <td className="py-3 px-2">
                <div className="flex items-center gap-2">
                  <PlayerAvatar username={s.username} url={s.avatar_url} />
                  <span className="text-sm font-medium text-white">{s.username}</span>
                </div>
              </td>
              <td className="py-3 px-2 text-center text-sm text-white/60">{s.matches_played}</td>
              <td className="py-3 px-2 text-center">
                <span className="font-orbitron font-bold text-sm text-red-400">{s.total_kills}</span>
              </td>
              <td className="py-3 px-2 text-center text-sm text-blue-400">{s.placement_points}</td>
              <td className="py-3 px-2 text-center">
                <span className="font-orbitron font-black text-lg text-cyan-400">{s.total_points}</span>
              </td>
              <td className="py-3 px-2 text-center">
                {s.chicken_dinners > 0 ? (
                  <span className="inline-flex items-center gap-1 text-yellow-400 font-bold text-sm">
                    🍗 {s.chicken_dinners}
                  </span>
                ) : <span className="text-white/60 text-sm">—</span>}
              </td>
              <td className="py-3 px-2 text-center text-sm text-white/60">
                {s.avg_placement > 0 ? `#${Math.round(s.avg_placement)}` : '—'}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

// ── Withdraw Confirm Modal ─────────────────────────────────────────────────
