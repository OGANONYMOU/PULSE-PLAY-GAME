import { useState, useEffect, useRef } from 'react';
import { motion } from 'framer-motion';
import { CheckCircle, Loader2, X, Upload, Send, Sword, Flag } from 'lucide-react';
import { supabase, supabaseUntyped } from '@/lib/supabase';
import { toast } from 'sonner';
import { submitDispute } from '@/lib/dispute/disputeSystem';
import { uploadProof, resolveProofUrl, safeExt } from '@/lib/proofs';
import { PlayerAvatar } from './PlayerAvatar';
import { type Match, type TournamentFull } from './types';

// ── Match action drawer ────────────────────────────────────────────────────
export function MatchActionDrawer({ match, tournament, myId, onClose, onRefresh }: {
  match: Match; tournament: TournamentFull; myId: string;
  onClose: () => void; onRefresh: () => void;
}) {
  const [view, setView] = useState<'main' | 'submit' | 'confirm' | 'dispute'>('main');
  const [p1Score, setP1Score] = useState('');
  const [p2Score, setP2Score] = useState('');
  const [proofFile, setProofFile] = useState<File | null>(null);
  const [notes, setNotes] = useState('');
  const [disputeReason, setDisputeReason] = useState('');
  const [uploading, setUploading] = useState(false);
  const [existingReport, setExistingReport] = useState<{
    id: string; player1_score: number; player2_score: number;
    proof_url: string; reporter_id: string; status: string;
  } | null>(null);
  const fileRef = useRef<HTMLInputElement>(null);
  const isPlayer1 = match.player1_id === myId;
  const isPlayer2 = match.player2_id === myId;
  void (isPlayer1 ? match.player2 : match.player1); // opponent ref for future use

  useEffect(() => {
    // Load existing report for this match
    supabase.from('match_reports').select('*').eq('match_id', match.id)
      .neq('reporter_id', myId).maybeSingle()
      .then(({ data }) => setExistingReport(data as typeof existingReport));
  }, [match.id, myId]);

  const submitReport = async () => {
    if (!p1Score || !p2Score) { toast.error('Enter both scores'); return; }
    if (!proofFile) { toast.error('Screenshot proof is required'); return; }
    setUploading(true);
    try {
      // Private bucket only — evidence must never fall back to a public bucket.
      const path = `proofs/${match.id}/${myId}-${Date.now()}.${safeExt(proofFile.name)}`;
      const proofUrl = await uploadProof(path, proofFile);

      const { error } = await supabase.from('match_reports').insert({
        match_id: match.id,
        reporter_id: myId,
        player1_score: parseInt(p1Score),
        player2_score: parseInt(p2Score),
        proof_url: proofUrl,
        proof_storage_key: path,
        notes: notes.trim() || null,
      } as never);

      if (error?.code === '23505') {
        toast.error('You have already submitted a report for this match.');
      } else if (error) {
        throw new Error(error.message);
      } else {
        await supabase.from('matches').update({ status: 'awaiting_proof' } as never).eq('id', match.id);
        toast.success('Result submitted! Waiting for opponent confirmation.');
        onRefresh();
        onClose();
      }
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Upload failed');
    }
    setUploading(false);
  };

  const confirmResult = async (decision: 'confirm' | 'dispute') => {
    if (!existingReport) return;
    if (decision === 'dispute' && !disputeReason.trim()) { toast.error('Please explain the dispute'); return; }
    setUploading(true);
    try {
      if (decision === 'confirm') {
        const { error } = await supabaseUntyped.rpc('confirm_match_result', {
          p_match_id: match.id,
          p_report_id: existingReport.id,
          p_decision: decision,
          p_reason: null,
        });
        if (error) throw new Error(error.message);
        toast.success('Result confirmed! You advance. 🎉');
      } else {
        // Use the real dispute system
        const result = await submitDispute({
          tournament_id: tournament.id,
          match_id: match.id,
          initiator_id: myId,
          respondent_id: existingReport.reporter_id,
          type: 'disputed_result',
          claim: disputeReason,
          evidence_urls: existingReport.proof_url ? [existingReport.proof_url] : [],
        });
        if (!result.success) throw new Error(result.error || 'Failed to submit dispute');
        toast.success('Dispute opened. An admin will review.');
      }
      onRefresh();
      onClose();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Failed');
    }
    setUploading(false);
  };

  const canSubmit = (isPlayer1 || isPlayer2) && match.status !== 'awaiting_proof' && match.status !== 'verified' && match.status !== 'settled';
  const canConfirm = existingReport && existingReport.reporter_id !== myId && match.status === 'awaiting_proof';

  return (
    <motion.div initial={{ x: '100%' }} animate={{ x: 0 }} exit={{ x: '100%' }}
      transition={{ type: 'spring', damping: 28, stiffness: 280 }}
      className="fixed top-0 right-0 bottom-0 z-50 w-full sm:w-96 max-w-full bg-card border-l border-border backdrop-blur-2xl flex flex-col shadow-2xl">
      {/* Header */}
      <div className="flex items-center justify-between px-5 py-4 border-b border-border flex-shrink-0">
        <div className="flex items-center gap-3">
          <div className="w-8 h-8 rounded-xl bg-cyan-500/15 flex items-center justify-center">
            <Sword className="w-4 h-4 text-cyan-400" />
          </div>
          <div>
            <p className="font-orbitron font-bold text-sm text-white">Match #{match.match_number}</p>
            <p className="text-[11px] text-white/60 capitalize">{match.status.replace('_', ' ')}</p>
          </div>
        </div>
        <button onClick={onClose} className="w-8 h-8 rounded-xl hover:bg-white/[0.08] flex items-center justify-center text-white/60 hover:text-white">
          <X className="w-4 h-4" />
        </button>
      </div>

      <div className="flex-1 overflow-y-auto p-5 space-y-5">
        {/* Players */}
        <div className="flex items-center justify-between p-4 rounded-2xl bg-white/[0.04] border border-border">
          <div className="flex flex-col items-center gap-2 flex-1">
            <PlayerAvatar username={match.player1?.username ?? 'TBD'} url={match.player1?.avatar_url} size="md" />
            <span className="text-xs font-semibold text-white truncate max-w-[80px] text-center">{match.player1?.username ?? 'TBD'}</span>
            {match.player1_score !== null && <span className="font-orbitron font-black text-2xl text-cyan-400">{match.player1_score}</span>}
          </div>
          <div className="flex flex-col items-center gap-1 px-3">
            <span className="font-orbitron font-black text-white/60 text-sm">VS</span>
            {tournament.format !== 'best_of_1' && <span className="text-[11px] text-white/60">{tournament.format.replace(/_/g, ' ').replace(/\b\w/g, c => c.toUpperCase())}</span>}
          </div>
          <div className="flex flex-col items-center gap-2 flex-1">
            <PlayerAvatar username={match.player2?.username ?? 'TBD'} url={match.player2?.avatar_url} size="md" />
            <span className="text-xs font-semibold text-white truncate max-w-[80px] text-center">{match.player2?.username ?? 'TBD'}</span>
            {match.player2_score !== null && <span className="font-orbitron font-black text-2xl text-cyan-400">{match.player2_score}</span>}
          </div>
        </div>

        {/* Existing report from opponent */}
        {existingReport && match.status === 'awaiting_proof' && (
          <div className="p-4 rounded-2xl bg-yellow-500/8 border border-yellow-500/20">
            <p className="text-xs font-bold text-yellow-400 mb-2">⚠ Opponent submitted a result</p>
            <div className="flex items-center justify-between text-sm text-white/70 mb-3">
              <span>{match.player1?.username}</span>
              <span className="font-orbitron font-black text-lg text-white">{existingReport.player1_score} – {existingReport.player2_score}</span>
              <span>{match.player2?.username}</span>
            </div>
            {existingReport.proof_url && (
              <button type="button"
                onClick={async () => {
                  const url = await resolveProofUrl(existingReport.proof_url);
                  if (url) window.open(url, '_blank', 'noopener,noreferrer');
                  else toast.error('Could not open the proof — you may not have access to it.');
                }}
                className="block w-full text-center text-xs text-cyan-400 hover:underline mb-3">
                View screenshot proof →
              </button>
            )}
            {!canConfirm ? null : (
              view === 'dispute' ? (
                <div className="space-y-2">
                  <textarea value={disputeReason} onChange={e => setDisputeReason(e.target.value)}
                    placeholder="Explain why you disagree with this result…" rows={3}
                    className="w-full bg-white/5 border border-border text-white text-sm rounded-xl px-3 py-2 resize-none focus:outline-none focus:border-red-500/40 placeholder:text-white/50" />
                  <div className="flex gap-2">
                    <button onClick={() => setView('main')} className="flex-1 py-2 rounded-xl border border-border text-white/50 text-xs hover:bg-white/5 transition-all">Cancel</button>
                    <button onClick={() => confirmResult('dispute')} disabled={uploading}
                      className="flex-1 py-2 rounded-xl bg-red-500/20 border border-red-500/30 text-red-400 text-xs font-bold hover:bg-red-500/30 transition-all flex items-center justify-center gap-1.5">
                      {uploading ? <Loader2 className="w-3 h-3 animate-spin" /> : <Flag className="w-3 h-3" />}Dispute
                    </button>
                  </div>
                </div>
              ) : (
                <div className="flex gap-2">
                  <button onClick={() => setView('dispute')} className="flex-1 py-2.5 rounded-xl border border-red-500/25 text-red-400 text-xs font-semibold hover:bg-red-500/10 transition-all">
                    Dispute
                  </button>
                  <button onClick={() => confirmResult('confirm')} disabled={uploading}
                    className="flex-1 py-2.5 rounded-xl bg-green-600 text-white text-xs font-bold hover:opacity-90 transition-all flex items-center justify-center gap-1.5">
                    {uploading ? <Loader2 className="w-3 h-3 animate-spin" /> : <CheckCircle className="w-3 h-3" />}Confirm Result
                  </button>
                </div>
              )
            )}
          </div>
        )}

        {/* Submit result form */}
        {canSubmit && !existingReport && (
          view === 'submit' ? (
            <div className="space-y-4">
              <h3 className="font-orbitron font-bold text-sm text-white">Submit Match Result</h3>
              <div className="grid grid-cols-2 gap-3">
                <div className="flex flex-col gap-1.5">
                  <label className="text-[11px] text-white/60 uppercase tracking-wider">{match.player1?.username ?? 'Player 1'} Score</label>
                  <input type="number" min="0" value={p1Score} onChange={e => setP1Score(e.target.value)}
                    className="bg-white/5 border border-border text-white text-center font-orbitron font-black text-2xl rounded-xl px-3 py-3 focus:outline-none focus:border-cyan-500/50 w-full" />
                </div>
                <div className="flex flex-col gap-1.5">
                  <label className="text-[11px] text-white/60 uppercase tracking-wider">{match.player2?.username ?? 'Player 2'} Score</label>
                  <input type="number" min="0" value={p2Score} onChange={e => setP2Score(e.target.value)}
                    className="bg-white/5 border border-border text-white text-center font-orbitron font-black text-2xl rounded-xl px-3 py-3 focus:outline-none focus:border-cyan-500/50 w-full" />
                </div>
              </div>

              {/* Proof upload */}
              <div className="flex flex-col gap-1.5">
                <label className="text-[11px] text-white/60 uppercase tracking-wider">Screenshot Proof *</label>
                <input ref={fileRef} type="file" accept="image/*,video/*" onChange={e => setProofFile(e.target.files?.[0] ?? null)} className="hidden" />
                <button onClick={() => fileRef.current?.click()}
                  className="flex flex-col items-center justify-center gap-2 p-5 rounded-xl border-2 border-dashed border-border hover:border-cyan-500/40 text-white/60 hover:text-white/60 transition-all">
                  <Upload className="w-6 h-6" />
                  {proofFile ? (
                    <span className="text-xs text-cyan-400 font-semibold">{proofFile.name}</span>
                  ) : (
                    <><span className="text-sm font-medium">Upload screenshot</span><span className="text-xs">Full scoreboard required</span></>
                  )}
                </button>
              </div>

              <textarea value={notes} onChange={e => setNotes(e.target.value)} rows={2}
                placeholder="Optional notes (disconnects, lag, etc.)"
                className="w-full bg-white/5 border border-border text-white text-sm rounded-xl px-3 py-2 resize-none focus:outline-none focus:border-cyan-500/40 placeholder:text-white/50" />

              <div className="flex gap-2">
                <button onClick={() => setView('main')} className="flex-1 py-2.5 rounded-xl border border-border text-white/50 text-xs hover:bg-white/5 transition-all">Cancel</button>
                <button onClick={submitReport} disabled={uploading || !proofFile}
                  className="flex-1 py-2.5 rounded-xl bg-primary text-white text-sm font-bold transition-all disabled:opacity-60 flex items-center justify-center gap-2">
                  {uploading ? <Loader2 className="w-4 h-4 animate-spin" /> : <Send className="w-4 h-4" />}Submit Result
                </button>
              </div>
            </div>
          ) : (
            <button onClick={() => setView('submit')}
              className="w-full flex items-center justify-center gap-2 py-3.5 rounded-2xl bg-primary text-white font-bold hover:opacity-90 transition-all">
              <Upload className="w-4 h-4" />Submit Match Result
            </button>
          )
        )}

        {/* Waiting for opponent */}
        {match.status === 'awaiting_proof' && !canConfirm && (
          <div className="p-4 rounded-2xl bg-white/[0.04] border border-border text-center">
            <Loader2 className="w-8 h-8 mx-auto text-white/60 animate-spin mb-3" />
            <p className="text-sm text-white/50">Waiting for opponent to confirm your result…</p>
          </div>
        )}

        {/* Tournament rules */}
        {tournament.rules && (
          <div className="p-4 rounded-2xl bg-white/[0.03] border border-border">
            <p className="text-[11px] text-white/60 uppercase tracking-wider font-mono mb-2">Tournament Rules</p>
            <p className="text-xs text-white/55 leading-relaxed whitespace-pre-line">{tournament.rules}</p>
          </div>
        )}

        {/* Easy mode hint */}
        {tournament.easy_mode && (
          <div className="p-3 rounded-xl bg-green-500/8 border border-green-500/15">
            <p className="text-[11px] text-green-400 font-semibold">⚡ Easy Tournament Mode</p>
            <p className="text-[11px] text-white/60 mt-0.5">Results are self-reported. Keep it fair — reports go to admin review if disputed.</p>
          </div>
        )}
      </div>
    </motion.div>
  );
}

// ── Participants list ──────────────────────────────────────────────────────
