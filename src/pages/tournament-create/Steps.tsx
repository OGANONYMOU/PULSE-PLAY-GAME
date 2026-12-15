import { useState, useEffect } from 'react';
import { motion } from 'framer-motion';
import { Building2, Loader2, Info, Sparkles, CheckCircle, Swords, Medal, Plus, Crosshair } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Badge } from '@/components/ui/badge';
import { Avatar, AvatarFallback, AvatarImage } from '@/components/ui/avatar';
import { useOrganizerManagement } from '@/hooks/useOrganizers';
import { toast } from 'sonner';
import { resolveGameImage } from '@/lib/gameImages';
import { BR_PRESETS, EFOOTBALL_EASY_MODE, STEPS, type BRFormat, type BracketType, type FootballType, type Game, type TournamentForm } from './config';

export function StepIndicator({ currentStep }: { currentStep: number }) {
  return (
    <div className="flex items-center justify-center gap-1 sm:gap-2 mb-8 overflow-x-auto py-2">
      {STEPS.map((step, index) => {
        const Icon = step.icon;
        const isActive = index === currentStep;
        const isComplete = index < currentStep;
        
        return (
          <div key={step.id} className="flex items-center gap-1 sm:gap-2 flex-shrink-0">
            <div className={`flex flex-col items-center gap-1 ${index > 0 ? 'ml-1' : ''}`}>
              <div className={`w-8 h-8 sm:w-10 sm:h-10 rounded-xl flex items-center justify-center transition-all ${
                isComplete ? 'bg-green-500/20 border border-green-500/40 text-green-400' :
                isActive ? 'bg-primary text-white' :
                'bg-white/5 border border-border text-white/60'
              }`}>
                {isComplete ? <CheckCircle className="w-4 h-4 sm:w-5 sm:h-5" /> : <Icon className="w-4 h-4 sm:w-5 sm:h-5" />}
              </div>
              <span className={`text-[11px] uppercase tracking-wider hidden sm:block ${
                isActive ? 'text-cyan-400' : 'text-white/60'
              }`}>
                {step.label}
              </span>
            </div>
            {index < STEPS.length - 1 && (
              <div className={`w-4 sm:w-8 h-0.5 rounded-full ${
                isComplete ? 'bg-green-500/40' : 'bg-white/10'
              }`} />
            )}
          </div>
        );
      })}
    </div>
  );
}

export function FieldLabel({ label, required, hint }: { label: string; required?: boolean; hint?: string }) {
  return (
    <div className="flex items-center gap-2 mb-1.5">
      <label className="text-xs text-white/55 uppercase tracking-wider font-medium">{label}</label>
      {required && <span className="text-red-400 text-xs">*</span>}
      {hint && (
        <div className="group relative">
          <Info className="w-3 h-3 text-white/60 cursor-help" />
          <div className="absolute bottom-full left-1/2 -translate-x-1/2 mb-2 w-48 p-2 bg-card border border-border rounded-lg text-[11px] text-white/55 opacity-0 group-hover:opacity-100 pointer-events-none transition-opacity z-10 shadow-xl">
            {hint}
          </div>
        </div>
      )}
    </div>
  );
}

export const inputCls = 'bg-white/5 border-border text-white placeholder:text-white/50 focus:border-cyan-500/50 h-10 text-sm rounded-xl';

// ── Step 1: Organizer Selection ──────────────────────────────────────────────
export function StepOrganizer({
  form, setForm, organizers, loading, onOrganizerCreated, createOrganizer,
}: {
  form: TournamentForm;
  setForm: React.Dispatch<React.SetStateAction<TournamentForm>>;
  organizers: Array<{ id: string; name: string; avatar_url: string | null; tournament_count: number }>;
  loading: boolean;
  onOrganizerCreated: () => void;
  createOrganizer: ReturnType<typeof useOrganizerManagement>['createOrganizer'];
}) {
  const [showCreate, setShowCreate] = useState(false);
  const [newName, setNewName] = useState('');
  const [newSlug, setNewSlug] = useState('');
  const [creating, setCreating] = useState(false);

  const handleCreateInline = async () => {
    if (!newName.trim() || !newSlug.trim()) return;
    setCreating(true);
    const res = await createOrganizer({ name: newName.trim(), slug: newSlug.trim(), visibility: 'public' });
    if (res.success && res.organizer) {
      toast.success(`Organizer "${newName}" created!`);
      setShowCreate(false); setNewName(''); setNewSlug('');
      onOrganizerCreated();
      setForm(prev => ({ ...prev, organizer_id: res.organizer!.id }));
    } else {
      toast.error(res.error || 'Failed to create organizer');
    }
    setCreating(false);
  };

  if (loading) return (
    <div className="space-y-4">
      {[1, 2].map(i => <div key={i} className="h-20 bg-white/5 rounded-xl animate-pulse" />)}
    </div>
  );

  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between">
        <div>
          <h2 className="font-orbitron font-bold text-lg text-white">Select Organizer</h2>
          <p className="text-sm text-white/60 mt-0.5">Choose which organizer will host this tournament</p>
        </div>
        <Button size="sm" variant="outline" onClick={() => setShowCreate(v => !v)}
          className="border-border text-white/60 hover:text-white gap-1.5 shrink-0">
          <Plus className="w-3.5 h-3.5" />New
        </Button>
      </div>

      {/* Inline organizer creation */}
      {showCreate && (
        <motion.div initial={{ opacity: 0, y: -8 }} animate={{ opacity: 1, y: 0 }}
          className="p-4 rounded-xl bg-cyan-500/8 border border-cyan-500/20 space-y-3">
          <p className="text-xs font-bold text-cyan-400 uppercase tracking-wider">Create New Organizer</p>
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="text-[11px] text-white/60 uppercase tracking-wider block mb-1">Name *</label>
              <Input value={newName} onChange={e => {
                const n = e.target.value;
                setNewName(n);
                setNewSlug(n.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, ''));
              }} placeholder="My Esports Club" className="bg-white/5 border-border text-sm h-9" />
            </div>
            <div>
              <label className="text-[11px] text-white/60 uppercase tracking-wider block mb-1">Slug *</label>
              <Input value={newSlug} onChange={e => setNewSlug(e.target.value.toLowerCase().replace(/[^a-z0-9-]/g, ''))}
                placeholder="my-esports-club" className="bg-white/5 border-border text-sm font-mono h-9" />
            </div>
          </div>
          <div className="flex gap-2">
            <Button size="sm" variant="outline" onClick={() => setShowCreate(false)} className="border-border">Cancel</Button>
            <Button size="sm" onClick={handleCreateInline} disabled={creating || !newName.trim() || !newSlug.trim()}
              className="bg-primary text-white flex-1">
              {creating ? <Loader2 className="w-3.5 h-3.5 animate-spin mr-1" /> : <Building2 className="w-3.5 h-3.5 mr-1" />}
              Create & Select
            </Button>
          </div>
        </motion.div>
      )}

      {organizers.length === 0 && !showCreate ? (
        <div className="text-center py-8 rounded-xl bg-white/[0.03] border border-border">
          <Building2 className="w-12 h-12 mx-auto text-white/50 mb-3" />
          <p className="text-sm font-bold text-white mb-1">No organizers yet</p>
          <p className="text-xs text-white/60 mb-4 max-w-xs mx-auto">
            Create an organizer to host tournaments under a branded identity.
          </p>
          <Button size="sm" onClick={() => setShowCreate(true)} className="bg-primary text-white">
            <Plus className="w-3.5 h-3.5 mr-1.5" />Create My Organizer
          </Button>
        </div>
      ) : (
        <div className="grid grid-cols-1 gap-3">
          {organizers.map(org => (
            <button key={org.id} onClick={() => setForm(prev => ({ ...prev, organizer_id: org.id }))}
              className={`flex items-center gap-4 p-4 rounded-xl border text-left transition-all ${
                form.organizer_id === org.id
                  ? 'border-cyan-500/50 bg-cyan-500/10'
                  : 'border-border bg-white/[0.03] hover:border-foreground/30 hover:bg-white/5'
              }`}>
              <Avatar className="w-12 h-12 rounded-xl flex-shrink-0">
                <AvatarImage src={org.avatar_url ?? undefined} alt="" />
                <AvatarFallback className="bg-primary rounded-xl">
                  <Building2 className="w-5 h-5 text-white" />
                </AvatarFallback>
              </Avatar>
              <div className="flex-1 min-w-0">
                <p className="font-semibold text-white truncate">{org.name}</p>
                <p className="text-xs text-white/60">{org.tournament_count} tournaments hosted</p>
              </div>
              {form.organizer_id === org.id && <CheckCircle className="w-5 h-5 text-cyan-400 shrink-0" />}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}

// ── Step 2: Game & Tournament Type ─────────────────────────────────────────
export function StepGame({ form, setForm, games }: { form: TournamentForm; setForm: React.Dispatch<React.SetStateAction<TournamentForm>>; games: Game[] }) {
  const selectedGame = games.find(g => g.id === form.game_id);
  const isEFootball = selectedGame?.name.toLowerCase().includes('efootball');
  const isFootball = selectedGame?.category === 'sports' || isEFootball;
  const gameName = selectedGame?.name.toLowerCase() ?? '';
  const isBRGame = ['pubg', 'bgmi', 'free fire', 'cod', 'call of duty'].some(g => gameName.includes(g));

  // Auto-set tournament family based on game
  useEffect(() => {
    if (isFootball && form.tournament_family !== 'football') {
      setForm(prev => ({ ...prev, tournament_family: 'football', tournament_type: 'league' }));
    } else if (isBRGame && form.tournament_family === 'esports' && !isFootball) {
      // Suggest BR family for known BR games, but don't force it
    } else if (!isFootball && form.tournament_family === 'football') {
      setForm(prev => ({ ...prev, tournament_family: 'esports', tournament_type: 'single_elimination' }));
    }
  }, [isFootball, isBRGame, setForm, form.tournament_family]);

  return (
    <div className="space-y-6">
      {/* Game Selection */}
      <div>
        <FieldLabel label="Select Game" required />
        <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">
          {games.map(g => (
            <button
              key={g.id}
              onClick={() => setForm(prev => ({ ...prev, game_id: g.id }))}
              className={`relative p-4 rounded-xl border text-left transition-all ${
                form.game_id === g.id
                  ? 'border-cyan-500/50 bg-cyan-500/10'
                  : 'border-border bg-white/[0.03] hover:border-foreground/30 hover:bg-white/5'
              }`}
            >
              {form.game_id === g.id && <CheckCircle className="absolute top-2 right-2 w-4 h-4 text-cyan-400" />}
              <div className="w-10 h-10 rounded-xl overflow-hidden mb-3 bg-white/[0.08]">
                {resolveGameImage(g.name, g.logo_url)
                  ? <img src={resolveGameImage(g.name, g.logo_url)!} alt={g.name} className="w-full h-full object-cover" />
                  : <div className="w-full h-full flex items-center justify-center text-2xl">{g.icon}</div>}
              </div>
              <p className="font-semibold text-sm text-white truncate">{g.name}</p>
              <Badge variant="outline" className="mt-1 text-[11px]">{g.category}</Badge>
            </button>
          ))}
        </div>
      </div>

      {/* Tournament Family */}
      {form.game_id && (
        <motion.div initial={{ opacity: 0, y: 10 }} animate={{ opacity: 1, y: 0 }} className="space-y-4">
          <FieldLabel label="Tournament Format Family" required />
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <button
              onClick={() => setForm(prev => ({
                ...prev,
                tournament_family: 'esports',
                tournament_type: 'single_elimination'
              }))}
              className={`p-4 rounded-xl border text-left transition-all ${
                form.tournament_family === 'esports'
                  ? 'border-cyan-500/50 bg-cyan-500/10'
                  : 'border-border bg-white/[0.03] hover:border-foreground/30'
              }`}
            >
              <div className="flex items-center gap-2 mb-2">
                <Swords className={`w-5 h-5 ${form.tournament_family === 'esports' ? 'text-cyan-400' : 'text-white/50'}`} />
                <span className={`font-semibold ${form.tournament_family === 'esports' ? 'text-white' : 'text-white/70'}`}>
                  Esports
                </span>
              </div>
              <p className="text-xs text-white/60">Brackets, elimination, Swiss</p>
            </button>

            <button
              onClick={() => setForm(prev => ({
                ...prev,
                tournament_family: 'football',
                tournament_type: 'league'
              }))}
              className={`p-4 rounded-xl border text-left transition-all ${
                form.tournament_family === 'football'
                  ? 'border-green-500/50 bg-green-500/10'
                  : 'border-border bg-white/[0.03] hover:border-foreground/30'
              }`}
            >
              <div className="flex items-center gap-2 mb-2">
                <Medal className={`w-5 h-5 ${form.tournament_family === 'football' ? 'text-green-400' : 'text-white/50'}`} />
                <span className={`font-semibold ${form.tournament_family === 'football' ? 'text-white' : 'text-white/70'}`}>
                  Football/League
                </span>
              </div>
              <p className="text-xs text-white/60">Tables, fixtures, standings</p>
            </button>

            <button
              onClick={() => {
                const defaultPreset: BRFormat = isBRGame && gameName.includes('free fire') ? 'free_fire'
                  : isBRGame && gameName.includes('cod') ? 'codm_br'
                  : 'pubg_style';
                const preset = BR_PRESETS[defaultPreset];
                setForm(prev => ({
                  ...prev,
                  tournament_family: 'battle_royale',
                  tournament_type: defaultPreset,
                  br_preset: defaultPreset,
                  br_kill_points: preset.kill_points,
                  br_games_per_session: preset.games_per_session,
                  rules: prev.rules || preset.rules,
                }));
              }}
              className={`p-4 rounded-xl border text-left transition-all ${
                form.tournament_family === 'battle_royale'
                  ? 'border-orange-500/50 bg-orange-500/10'
                  : 'border-border bg-white/[0.03] hover:border-foreground/30'
              }`}
            >
              <div className="flex items-center gap-2 mb-2">
                <Crosshair className={`w-5 h-5 ${form.tournament_family === 'battle_royale' ? 'text-orange-400' : 'text-white/50'}`} />
                <span className={`font-semibold ${form.tournament_family === 'battle_royale' ? 'text-white' : 'text-white/70'}`}>
                  Battle Royale
                </span>
              </div>
              <p className="text-xs text-white/60">PUBG, Free Fire, CODM BR</p>
            </button>
          </div>

          {/* Format Selection */}
          {form.tournament_family !== 'battle_royale' && (
            <div>
              <FieldLabel label="Specific Format" required />
              <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
                {form.tournament_family === 'esports' ? (
                  <>
                    {[
                      { id: 'single_elimination', label: 'Single Elimination', desc: 'Lose once = out' },
                      { id: 'double_elimination', label: 'Double Elimination', desc: 'Lose twice = out' },
                      { id: 'swiss', label: 'Swiss', desc: 'Fixed rounds, pair by record' },
                      { id: 'round_robin', label: 'Round Robin', desc: 'Everyone plays everyone' },
                      { id: 'ladder', label: 'Ladder', desc: 'Challenge-based ranking' },
                    ].map(f => (
                      <button
                        key={f.id}
                        onClick={() => setForm(prev => ({ ...prev, tournament_type: f.id as BracketType }))}
                        className={`p-3 rounded-xl border text-left transition-all ${
                          form.tournament_type === f.id
                            ? 'bg-cyan-500/15 border-cyan-500/35 text-cyan-400'
                            : 'border-border text-white/50 hover:border-foreground/30'
                        }`}
                      >
                        <p className="font-semibold text-sm">{f.label}</p>
                        <p className="text-[11px] opacity-70">{f.desc}</p>
                      </button>
                    ))}
                  </>
                ) : (
                  <>
                    {[
                      { id: 'league', label: 'League / Round Robin', desc: 'Full table with home/away' },
                      { id: 'group_stage', label: 'Group Stage Only', desc: 'Multiple groups, no knockout' },
                      { id: 'group_knockout', label: 'Groups + Knockout', desc: 'Group stage then playoffs' },
                      { id: 'knockout', label: 'Knockout Only', desc: 'Direct elimination bracket' },
                    ].map(f => (
                      <button
                        key={f.id}
                        onClick={() => setForm(prev => ({ ...prev, tournament_type: f.id as FootballType }))}
                        className={`p-3 rounded-xl border text-left transition-all ${
                          form.tournament_type === f.id
                            ? 'bg-green-500/15 border-green-500/35 text-green-400'
                            : 'border-border text-white/50 hover:border-foreground/30'
                        }`}
                      >
                        <p className="font-semibold text-sm">{f.label}</p>
                        <p className="text-[11px] opacity-70">{f.desc}</p>
                      </button>
                    ))}
                  </>
                )}
              </div>
            </div>
          )}

          {/* BR preset selection */}
          {form.tournament_family === 'battle_royale' && (
            <div className="space-y-3">
              <FieldLabel label="Game Scoring Preset" required />
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                {(Object.entries(BR_PRESETS) as [BRFormat, typeof BR_PRESETS[BRFormat]][]).map(([id, preset]) => (
                  <button
                    key={id}
                    onClick={() => setForm(prev => ({
                      ...prev,
                      tournament_type: id,
                      br_preset: id,
                      br_kill_points: preset.kill_points,
                      br_games_per_session: preset.games_per_session,
                      rules: prev.rules === '' || Object.values(BR_PRESETS).some(p => p.rules === prev.rules) ? preset.rules : prev.rules,
                    }))}
                    className={`p-3 rounded-xl border text-left transition-all ${
                      form.br_preset === id
                        ? 'bg-orange-500/15 border-orange-500/35'
                        : 'border-border text-white/50 hover:border-foreground/30'
                    }`}
                  >
                    <div className="flex items-center gap-2 mb-1">
                      <span className="text-base">{preset.emoji}</span>
                      <p className={`font-semibold text-sm ${form.br_preset === id ? 'text-orange-300' : 'text-white/70'}`}>{preset.label}</p>
                    </div>
                    <p className="text-[11px] text-white/60">{preset.description}</p>
                    <div className="flex gap-3 mt-2 text-[11px] text-white/60">
                      <span>+{preset.kill_points} per kill</span>
                      <span>#{1} = {preset.placement_points[0]}pts</span>
                      <span>{preset.games_per_session} games/session</span>
                    </div>
                  </button>
                ))}
              </div>

              {/* Games per session control */}
              <div>
                <FieldLabel label="Games Per Session" hint="How many games each player plays per session" />
                <div className="flex gap-2">
                  {[2, 3, 4, 5, 6].map(n => (
                    <button key={n}
                      onClick={() => setForm(prev => ({ ...prev, br_games_per_session: n }))}
                      className={`flex-1 py-2 rounded-xl border text-xs font-orbitron font-black transition-all ${
                        (form.br_games_per_session ?? 4) === n
                          ? 'bg-orange-500/15 border-orange-500/35 text-orange-400'
                          : 'border-border text-white/60 hover:border-foreground/30'
                      }`}
                    >{n}</button>
                  ))}
                </div>
              </div>

              <div className="p-3 rounded-xl bg-orange-500/5 border border-orange-500/15">
                <p className="text-[11px] text-orange-400 font-semibold mb-1">🎯 Scoring Preview</p>
                {form.br_preset && (() => {
                  const p = BR_PRESETS[form.br_preset];
                  return (
                    <div className="flex gap-4 text-[11px] text-white/50">
                      <span>#1 = <span className="text-yellow-400 font-bold">{p.placement_points[0]}pts</span></span>
                      <span>#2 = <span className="text-white/70 font-bold">{p.placement_points[1]}pts</span></span>
                      <span>#3 = <span className="text-white/70 font-bold">{p.placement_points[2]}pts</span></span>
                      <span>Kill = <span className="text-red-400 font-bold">+{form.br_kill_points ?? p.kill_points}pt</span></span>
                    </div>
                  );
                })()}
              </div>
            </div>
          )}

          {/* Easy Mode for eFootball */}
          {isEFootball && form.tournament_family !== 'battle_royale' && (
            <div
              className={`p-4 rounded-xl border cursor-pointer transition-all ${
                form.tournament_family === 'football' ? 'border-green-500/30 bg-green-500/5' : 'border-yellow-500/30 bg-yellow-500/5'
              }`}
              onClick={() => {
                setForm(prev => ({
                  ...prev,
                  rules: prev.rules || EFOOTBALL_EASY_MODE.rules,
                }));
                toast.success('eFootball rules template applied!');
              }}
            >
              <div className="flex items-start gap-3">
                <div className={`w-10 h-10 rounded-xl flex items-center justify-center ${form.tournament_family === 'football' ? 'bg-green-500/15' : 'bg-yellow-500/15'}`}>
                  <Sparkles className={`w-5 h-5 ${form.tournament_family === 'football' ? 'text-green-400' : 'text-yellow-400'}`} />
                </div>
                <div>
                  <p className={`font-orbitron font-bold text-sm ${form.tournament_family === 'football' ? 'text-green-400' : 'text-yellow-400'}`}>
                    ⚡ eFootball Quick Setup
                  </p>
                  <p className="text-xs text-white/60">
                    Auto-configure recommended settings for eFootball tournaments
                  </p>
                </div>
              </div>
            </div>
          )}
        </motion.div>
      )}
    </div>
  );
}

// ── Main Component ───────────────────────────────────────────────────────────
