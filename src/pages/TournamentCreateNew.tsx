import { useState, useEffect } from 'react';
import { useNavigate, useSearchParams, Link } from 'react-router-dom';
import { motion, AnimatePresence } from 'framer-motion';
import { Trophy, Shield, ChevronRight, ArrowLeft, Building2, Loader2, Lock, Globe } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Avatar, AvatarFallback, AvatarImage } from '@/components/ui/avatar';
import { supabase } from '@/lib/supabase';
import { useAuth } from '@/contexts/AuthContext';
import { useHostableOrganizers, useOrganizerManagement } from '@/hooks/useOrganizers';
import { toast } from 'sonner';
import { writeAudit } from '@/lib/audit';
import { FieldLabel, StepGame, StepIndicator, StepOrganizer, inputCls } from './tournament-create/Steps';
import { BR_PRESETS, STEPS, type Game, type TournamentForm } from './tournament-create/config';

// Note: tournament engine imports removed as they're dynamically imported when needed

export function TournamentCreateNew() {
  const { user, profile, isAuthenticated, isAdmin: isStaffUser } = useAuth();
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const { organizers, loading: organizersLoading, refresh: refreshOrganizers } = useHostableOrganizers() as ReturnType<typeof useHostableOrganizers> & { refresh?: () => void };
  const { createOrganizer } = useOrganizerManagement();
  
  const [step, setStep] = useState(0);
  const [games, setGames] = useState<Game[]>([]);
  const [saving, setSaving] = useState(false);

  const [form, setForm] = useState<TournamentForm>({
    organizer_id: searchParams.get('organizer') ?? '',
    game_id: '',
    tournament_family: 'esports',
    tournament_type: 'single_elimination',
    br_preset: 'pubg_style',
    br_kill_points: 1,
    br_games_per_session: 4,
    name: '',
    description: '',
    format: 'best_of_1',
    max_players: 16,
    team_size: 1,
    date: '',
    registration_closes: '',
    check_in_open: '',
    check_in_close: '',
    timezone: Intl.DateTimeFormat().resolvedOptions().timeZone,
    entry_fee: 0,
    prize_amount: 0,
    currency: 'PulsePoints',
    rules: '',
    is_public: true,
    requires_check_in: true,
  });

  useEffect(() => {
    supabase.from('games').select('id, name, icon, logo_url, category').order('name')
      .then(({ data }) => setGames((data as Game[]) ?? []));
  }, []);

  // Community tournaments are fee-funded: the prize pool can't exceed the entry fees they can
  // collect. Staff-created (sponsored) tournaments are exempt. The database enforces this too.
  const maxPrize = isStaffUser ? Number.POSITIVE_INFINITY : form.entry_fee * form.max_players;

  const validateStep = (): string | null => {
    if (form.prize_amount > maxPrize) {
      return `Prize pool can't exceed total entry fees (${form.entry_fee} × ${form.max_players} = ${maxPrize} PP). Raise the entry fee or lower the prize.`;
    }
    switch (step) {
      case 0: // Organizer
        if (!form.organizer_id) return 'Select an organizer';
        return null;
      case 1: // Game
        if (!form.game_id) return 'Select a game';
        if (!form.tournament_type) return 'Select a tournament format';
        return null;
      case 2: // Details
        if (!form.name.trim()) return 'Tournament name is required';
        return null;
      case 3: // Schedule
        if (!form.date) return 'Tournament start date is required';
        return null;
      default:
        return null;
    }
  };

  const nextStep = () => {
    const err = validateStep();
    if (err) { toast.error(err); return; }
    if (step < STEPS.length - 1) setStep(s => s + 1);
  };

  const createTournament = async () => {
    if (!user) return;
    if (form.prize_amount > maxPrize) { toast.error('Prize pool exceeds the entry fees this tournament can collect.'); return; }
    setSaving(true);

    const { data, error } = await supabase.from('tournaments').insert({
      organizer_id: form.organizer_id,
      name: form.name.trim(),
      game_id: form.game_id,
      status: 'upcoming',
      tournament_family: form.tournament_family,
      tournament_type: form.tournament_type,
      date: form.date,
      prize_pool: form.prize_amount > 0 ? `${form.prize_amount} PP` : '0',
      prize_amount: form.prize_amount,
      entry_fee: form.entry_fee,
      currency: form.currency,
      max_players: form.max_players,
      team_size: form.team_size,
      duration: form.format === 'best_of_1' ? '2h' : form.format === 'best_of_3' ? '4h' : '6h',
      format: form.format,
      rules: form.rules.trim() || null,
      description: form.description.trim() || null,
      is_public: form.is_public,
      requires_check_in: form.requires_check_in,
      registration_closes: form.registration_closes || null,
      check_in_open: form.check_in_open || null,
      check_in_close: form.check_in_close || null,
      created_by: user.id,
      season_name: form.season_name || null,
      season_year: form.season_year || null,
    } as any).select('id').single();

    if (error) {
      toast.error(error.message);
      setSaving(false);
      return;
    }

    const tId = (data as { id: string }).id;

    // Add creator as tournament host
    await supabase.from('tournament_staff').insert({
      tournament_id: tId,
      user_id: user.id,
      role: 'host',
      added_by: user.id,
    } as any);

    // Audit log
    await writeAudit(
      {
        actor_id: user.id,
        actor_email: user.email,
        actor_role: profile?.role || 'USER',
      },
      {
        action: 'tournament.create',
        category: 'tournament',
        target_id: tId,
        target_type: 'tournament',
        target_name: form.name,
        severity: 'info',
        metadata: { organizer_id: form.organizer_id, game_id: form.game_id, type: form.tournament_family },
      }
    );
    
    // Save BR scoring config if applicable
    if (form.tournament_family === 'battle_royale' && form.br_preset) {
      const preset = BR_PRESETS[form.br_preset];
      await (supabase as any).rpc('upsert_br_scoring_config', {
        p_tournament_id: tId,
        p_kill_points: form.br_kill_points ?? preset.kill_points,
        p_placement_points: preset.placement_points,
        p_preset_name: form.br_preset,
        p_game_mode: preset.game_mode,
        p_games_per_session: form.br_games_per_session ?? preset.games_per_session,
      });
    }

    toast.success('Tournament created successfully! 🏆');
    navigate(`/tournaments/${tId}`);
  };

  if (!isAuthenticated) {
    return (
      <div className="min-h-screen pt-24 flex items-center justify-center px-6 text-center">
        <div>
          <Shield className="w-14 h-14 mx-auto text-white/60 mb-4" />
          <p className="text-white/50 text-lg mb-4">Sign in to create tournaments</p>
          <Button asChild className="bg-primary text-white">
            <Link to="/signin">Sign In</Link>
          </Button>
        </div>
      </div>
    );
  }

  const selectedOrganizer = organizers.find(o => o.id === form.organizer_id);
  const selectedGame = games.find(g => g.id === form.game_id);

  return (
    <div className="min-h-screen pt-20 sm:pt-24 pb-16 px-4 sm:px-6">
      <div className="max-w-2xl mx-auto">
        <Link to="/tournaments" className="inline-flex items-center gap-1.5 text-xs text-white/60 hover:text-white/70 mb-6 transition-colors">
          <ArrowLeft className="w-3.5 h-3.5" />Back to Tournaments
        </Link>

        <div className="text-center mb-8">
          <h1 className="font-orbitron text-2xl sm:text-3xl font-black text-white mb-2">
            Create Tournament
          </h1>
          <p className="text-white/60 text-sm">
            Set up a professional competition for your community
          </p>
        </div>

        <StepIndicator currentStep={step} />

        <AnimatePresence mode="wait">
          <motion.div
            key={step}
            initial={{ opacity: 0, x: 20 }}
            animate={{ opacity: 1, x: 0 }}
            exit={{ opacity: 0, x: -20 }}
            className="gaming-card p-5 sm:p-8"
          >
            {step === 0 && (
              <StepOrganizer
                form={form}
                setForm={setForm}
                organizers={organizers}
                loading={organizersLoading}
                createOrganizer={createOrganizer}
                onOrganizerCreated={() => refreshOrganizers?.()}
              />
            )}
            
            {step === 1 && (
              <StepGame
                form={form}
                setForm={setForm}
                games={games}
              />
            )}
            
            {step === 2 && (
              <div className="space-y-5">
                <h2 className="font-orbitron font-bold text-lg text-white">Tournament Details</h2>
                
                <div>
                  <FieldLabel label="Tournament Name" required />
                  <Input
                    value={form.name}
                    onChange={(e) => setForm(prev => ({ ...prev, name: e.target.value }))}
                    placeholder="e.g., Lagos eFootball Cup #3"
                    className={inputCls}
                  />
                </div>

                <div>
                  <FieldLabel label="Description" hint="Shown on tournament page" />
                  <textarea
                    value={form.description}
                    onChange={(e) => setForm(prev => ({ ...prev, description: e.target.value }))}
                    placeholder="Describe your tournament..."
                    className="w-full bg-white/5 border border-border text-white text-sm rounded-xl px-3 py-2.5 resize-none h-20 focus:outline-none focus:border-cyan-500/40 placeholder:text-white/50"
                  />
                </div>

                <div className="grid grid-cols-2 gap-4">
                  <div>
                    <FieldLabel label="Match Format" />
                    <div className="grid grid-cols-1 gap-2">
                      {(['best_of_1', 'best_of_3', 'best_of_5'] as const).map(f => (
                        <button
                          key={f}
                          onClick={() => setForm(prev => ({ ...prev, format: f }))}
                          className={`py-2 rounded-lg border text-xs font-bold transition-all ${
                            form.format === f ? 'bg-cyan-500/15 border-cyan-500/35 text-cyan-400' : 'border-border text-white/60 hover:border-foreground/30'
                          }`}
                        >
                          {f.replace('_', ' ').replace('best of', 'BO').toUpperCase()}
                        </button>
                      ))}
                    </div>
                  </div>

                  <div>
                    <FieldLabel label="Max Players" hint="Must be power of 2 for brackets" />
                    <div className="grid grid-cols-3 gap-1.5">
                      {[8, 16, 32, 64, 128, 256].map(n => (
                        <button
                          key={n}
                          onClick={() => setForm(prev => ({ ...prev, max_players: n }))}
                          className={`py-2 rounded-lg border text-xs font-orbitron font-black transition-all ${
                            form.max_players === n ? 'bg-purple-500/15 border-purple-500/35 text-purple-400' : 'border-border text-white/60 hover:border-foreground/30'
                          }`}
                        >
                          {n}
                        </button>
                      ))}
                    </div>
                  </div>
                </div>

                <div>
                  <FieldLabel label="Visibility" />
                  <div className="grid grid-cols-2 gap-2">
                    {[
                      { val: true, icon: Globe, label: 'Public', desc: 'Anyone can join' },
                      { val: false, icon: Lock, label: 'Private', desc: 'Invite only' }
                    ].map(o => (
                      <button
                        key={String(o.val)}
                        onClick={() => setForm(prev => ({ ...prev, is_public: o.val }))}
                        className={`flex items-center gap-3 p-4 rounded-xl border text-left transition-all ${
                          form.is_public === o.val ? 'bg-white/[0.08] border-border' : 'border-border hover:border-foreground/30'
                        }`}
                      >
                        <o.icon className="w-4 h-4 text-white/50 flex-shrink-0" />
                        <div>
                          <p className="text-xs font-semibold text-white">{o.label}</p>
                          <p className="text-[11px] text-white/60">{o.desc}</p>
                        </div>
                      </button>
                    ))}
                  </div>
                </div>

                <div>
                  <FieldLabel label="Rules" hint="Rules shown to all participants" />
                  <textarea
                    value={form.rules}
                    onChange={(e) => setForm(prev => ({ ...prev, rules: e.target.value }))}
                    placeholder="Match rules, format details, code of conduct..."
                    rows={6}
                    className="w-full bg-white/5 border border-border text-white text-sm rounded-xl px-3 py-2.5 resize-none focus:outline-none focus:border-cyan-500/40 placeholder:text-white/50"
                  />
                </div>
              </div>
            )}
            
            {step === 3 && (
              <div className="space-y-5">
                <h2 className="font-orbitron font-bold text-lg text-white">Schedule</h2>
                
                <div>
                  <FieldLabel label="Tournament Start" required />
                  <input
                    type="datetime-local"
                    value={form.date}
                    onChange={(e) => setForm(prev => ({ ...prev, date: e.target.value }))}
                    className="w-full bg-white/5 border border-border text-white rounded-xl px-3 h-10 text-sm focus:outline-none focus:border-cyan-500/50"
                  />
                </div>

                <div>
                  <FieldLabel label="Registration Closes" hint="Players can't join after this" />
                  <input
                    type="datetime-local"
                    value={form.registration_closes}
                    onChange={(e) => setForm(prev => ({ ...prev, registration_closes: e.target.value }))}
                    className="w-full bg-white/5 border border-border text-white rounded-xl px-3 h-10 text-sm focus:outline-none focus:border-cyan-500/50"
                  />
                </div>

                <div className="flex items-center gap-2 p-3 rounded-lg bg-blue-500/8 border border-blue-500/15">
                  <input
                    type="checkbox"
                    id="checkin"
                    checked={form.requires_check_in}
                    onChange={(e) => setForm(prev => ({ ...prev, requires_check_in: e.target.checked }))}
                    className="rounded border-border bg-white/5"
                  />
                  <label htmlFor="checkin" className="text-sm text-blue-400">
                    Require check-in before tournament starts
                  </label>
                </div>

                {form.requires_check_in && (
                  <motion.div initial={{ opacity: 0, height: 0 }} animate={{ opacity: 1, height: 'auto' }} className="grid grid-cols-2 gap-4">
                    <div>
                      <FieldLabel label="Check-in Opens" />
                      <input
                        type="datetime-local"
                        value={form.check_in_open}
                        onChange={(e) => setForm(prev => ({ ...prev, check_in_open: e.target.value }))}
                        className="w-full bg-white/5 border border-border text-white rounded-xl px-3 h-10 text-sm focus:outline-none focus:border-cyan-500/50"
                      />
                    </div>
                    <div>
                      <FieldLabel label="Check-in Closes" />
                      <input
                        type="datetime-local"
                        value={form.check_in_close}
                        onChange={(e) => setForm(prev => ({ ...prev, check_in_close: e.target.value }))}
                        className="w-full bg-white/5 border border-border text-white rounded-xl px-3 h-10 text-sm focus:outline-none focus:border-cyan-500/50"
                      />
                    </div>
                  </motion.div>
                )}

                <div className="p-4 rounded-xl bg-yellow-500/8 border border-yellow-500/15">
                  <p className="text-xs text-yellow-400">
                    💡 Tip: Set check-in 30–60 minutes before start. Players who don't check in won't be placed in bracket.
                  </p>
                </div>
              </div>
            )}
            
            {step === 4 && (
              <div className="space-y-5">
                <h2 className="font-orbitron font-bold text-lg text-white">Prize & Entry</h2>
                
                <div>
                  <FieldLabel label="Entry Fee (PulsePoints)" hint="0 = free to enter" />
                  <Input
                    type="number"
                    min="0"
                    value={form.entry_fee === 0 ? '' : form.entry_fee}
                    onChange={(e) => setForm(prev => ({ ...prev, entry_fee: parseInt(e.target.value) || 0 }))}
                    placeholder="0"
                    className={inputCls}
                  />
                </div>

                <div>
                  <FieldLabel
                    label="Prize Pool (PulsePoints)"
                    hint={isStaffUser ? 'Winner receives this amount' : `Funded by entry fees — max ${maxPrize.toLocaleString()} PP (${form.entry_fee} × ${form.max_players} players)`}
                  />
                  <Input
                    type="number"
                    min="0"
                    value={form.prize_amount === 0 ? '' : form.prize_amount}
                    onChange={(e) => setForm(prev => ({ ...prev, prize_amount: parseInt(e.target.value) || 0 }))}
                    placeholder="0"
                    className={inputCls}
                  />
                </div>

                {form.entry_fee > 0 && form.prize_amount > 0 && (
                  <div className="p-4 rounded-xl bg-cyan-500/8 border border-cyan-500/15 space-y-1">
                    <p className="text-xs text-cyan-400 font-semibold">Prize breakdown</p>
                    <p className="text-xs text-white/50">🥇 Winner: up to {form.prize_amount} PP (limited to the entry fees actually collected)</p>
                  </div>
                )}
              </div>
            )}
            
            {step === 5 && (
              <div className="space-y-5">
                <h2 className="font-orbitron font-bold text-lg text-white">Review & Create</h2>
                
                <div className="p-5 rounded-2xl bg-white/[0.04] border border-border space-y-4">
                  <div className="flex items-center gap-3 pb-4 border-b border-border">
                    <Avatar className="w-12 h-12 rounded-xl">
                      <AvatarImage src={selectedOrganizer?.avatar_url || undefined} alt="" />
                      <AvatarFallback className="bg-primary rounded-xl">
                        <Building2 className="w-5 h-5 text-white" />
                      </AvatarFallback>
                    </Avatar>
                    <div>
                      <p className="font-orbitron font-bold text-base text-white">{form.name}</p>
                      <p className="text-xs text-white/60">Hosted by {selectedOrganizer?.name}</p>
                    </div>
                  </div>

                  <div className="grid grid-cols-2 gap-x-8 gap-y-3 text-sm">
                    {[
                      ['Game', selectedGame?.name || '-'],
                      ['Format', form.tournament_family === 'esports' ? 'Esports' : 'Football/League'],
                      ['Type', form.tournament_type.replace(/_/g, ' ')],
                      ['Match Format', form.format.replace(/_/g, ' ').toUpperCase()],
                      ['Players', `up to ${form.max_players}`],
                      ['Entry', form.entry_fee > 0 ? `${form.entry_fee} PP` : 'Free'],
                      ['Prize', form.prize_amount > 0 ? `${form.prize_amount} PP` : 'None'],
                      ['Start', form.date ? new Date(form.date).toLocaleString() : 'TBD'],
                      ['Visibility', form.is_public ? 'Public' : 'Private'],
                      ['Check-in', form.requires_check_in ? 'Required' : 'Not required'],
                    ].map(([k, v]) => (
                      <div key={k} className="flex items-center justify-between">
                        <span className="text-white/60 text-xs">{k}</span>
                        <span className="text-white text-xs font-semibold capitalize">{v}</span>
                      </div>
                    ))}
                  </div>
                </div>

                <div className="p-3 rounded-xl bg-yellow-500/8 border border-yellow-500/15">
                  <p className="text-xs text-yellow-400">
                    ⚠ Once created, you'll be able to manage registrations, generate brackets, and more from the tournament page.
                  </p>
                </div>
              </div>
            )}
          </motion.div>
        </AnimatePresence>

        {/* Navigation */}
        <div className="flex items-center gap-3 mt-8">
          {step > 0 && (
            <button
              onClick={() => setStep(s => s - 1)}
              className="flex items-center gap-1.5 px-5 py-3 rounded-xl border border-border text-white/55 text-sm hover:bg-white/5 transition-all"
            >
              <ArrowLeft className="w-4 h-4" />Back
            </button>
          )}
          <div className="flex-1" />
          {step < STEPS.length - 1 ? (
            <button
              onClick={nextStep}
              className="flex items-center gap-1.5 px-6 py-3 rounded-xl bg-primary text-white font-bold text-sm hover:opacity-90 transition-all"
            >
              Next <ChevronRight className="w-4 h-4" />
            </button>
          ) : (
            <button
              onClick={createTournament}
              disabled={saving}
              className="flex items-center gap-2 px-8 py-3 rounded-xl bg-primary text-white font-bold text-sm hover:opacity-90 transition-all disabled:opacity-60"
            >
              {saving ? <Loader2 className="w-4 h-4 animate-spin" /> : <Trophy className="w-4 h-4" />}
              Create Tournament
            </button>
          )}
        </div>
      </div>
    </div>
  );
}
