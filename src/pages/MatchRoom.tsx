import React, { useEffect, useState, useCallback, useRef } from 'react';
import { useParams, Link } from 'react-router-dom';
import {
  Swords, Clock, Shield, Upload, CheckCircle2, AlertTriangle,
  MessageSquare, Send, Loader2, ArrowLeft, ScanLine, FileImage,
  Flag, ExternalLink, Sparkles,
} from 'lucide-react';
import { formatDistanceToNow, differenceInHours } from 'date-fns';
import { toast } from 'sonner';
import { supabase } from '@/lib/supabase';
import { useAuth } from '@/contexts/AuthContext';
import { SEO } from '@/components/SEO';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { uploadProof, resolveProofUrl, safeExt, sha256Hex } from '@/lib/proofs';
import { writeAuditLog } from '@/lib/auditLog';
import { subscriptionManager } from '@/lib/realtime/subscriptionManager';
import { FLAG_KEYS, getFlag } from '@/lib/featureFlags';
import {
  detectGameFamily,
  runScoreOcr,
  compareReportedWithOcr,
  type OcrGameFamily,
  type OcrScanResult,
  type OcrComparisonResult,
} from '@/lib/ocr/scoreOcr';

interface MatchRecord {
  id: string;
  tournament_id: string;
  round: number;
  status: string;
  started_at: string | null;
  proof_due_at: string | null;
  score: string | null;
  result_overridden?: boolean;
  result_override_reason?: string | null;
  player1_id?: string | null;
  player2_id?: string | null;
  tournaments?: {
    id: string;
    name: string;
    games?: { name: string } | null;
  } | null;
}

interface EvidenceRow {
  id: string;
  match_id: string;
  user_id: string;
  kind: string;
  object_key: string;
  sha256: string;
  created_at: string;
  ocr_game_family?: string | null;
  ocr_extracted?: { summary?: string } | null;
  ocr_confidence?: number | null;
  ocr_mismatch_flagged?: boolean;
  profiles?: { username: string } | null;
}

interface DisputeRow {
  id: string;
  state: string;
  reason: string;
  due_by: string | null;
  resolution: string | null;
  created_at: string;
}

interface RoomMessage {
  id: string;
  match_id: string;
  sender_id: string;
  body: string;
  kind: string;
  created_at: string;
  profiles?: { username: string } | null;
}

const GAME_FAMILY_LABELS: Record<OcrGameFamily, string> = {
  efootball: 'eFootball / EA FC (1v1)',
  codm: 'Call of Duty Mobile (MP / BR)',
  pubg: 'PUBG Mobile (BR)',
  free_fire: 'Free Fire (BR)',
  generic: 'Generic Scoreboard',
};

const STATUS_BADGE: Record<string, string> = {
  scheduled: 'bg-slate-500/20 text-slate-200 border-slate-400/30',
  in_progress: 'bg-cyan-500/20 text-cyan-200 border-cyan-400/40',
  awaiting_proof: 'bg-amber-500/20 text-amber-200 border-amber-400/40',
  disputed: 'bg-rose-500/20 text-rose-200 border-rose-400/40',
  verified: 'bg-emerald-500/20 text-emerald-200 border-emerald-400/40',
  settled: 'bg-emerald-600/20 text-emerald-200 border-emerald-400/40',
  canceled: 'bg-zinc-600/20 text-zinc-300 border-zinc-500/40',
};

export function MatchRoom(): React.ReactElement {
  const { matchId } = useParams<{ matchId: string }>();
  const { user, profile } = useAuth();

  const [match, setMatch] = useState<MatchRecord | null>(null);
  const [evidence, setEvidence] = useState<EvidenceRow[]>([]);
  const [signedUrls, setSignedUrls] = useState<Record<string, string>>({});
  const [dispute, setDispute] = useState<DisputeRow | null>(null);
  const [messages, setMessages] = useState<RoomMessage[]>([]);
  const [loading, setLoading] = useState(true);
  const [accessDenied, setAccessDenied] = useState(false);

  // Proof + OCR state
  const [gameFamily, setGameFamily] = useState<OcrGameFamily>('efootball');
  const [selectedFile, setSelectedFile] = useState<File | null>(null);
  const [homeScore, setHomeScore] = useState('');
  const [awayScore, setAwayScore] = useState('');
  const [placement, setPlacement] = useState('');
  const [kills, setKills] = useState('');
  const [ocrProgress, setOcrProgress] = useState<number | null>(null);
  const [ocrResult, setOcrResult] = useState<OcrScanResult | null>(null);
  const [ocrComparison, setOcrComparison] = useState<OcrComparisonResult | null>(null);
  const [uploadingProof, setUploadingProof] = useState(false);

  // Chat + Dispute state
  const [chatInput, setChatInput] = useState('');
  const [sendingChat, setSendingChat] = useState(false);
  const [disputeReason, setDisputeReason] = useState('');
  const [showDisputeForm, setShowDisputeForm] = useState(false);
  const [openingDispute, setOpeningDispute] = useState(false);
  const chatEndRef = useRef<HTMLDivElement>(null);

  const ocrEnabled = getFlag(FLAG_KEYS.USE_OCR_PROOFS);
  const isBrFamily = gameFamily === 'pubg' || gameFamily === 'free_fire';

  const loadRoom = useCallback(async () => {
    if (!matchId || !user?.id) return;
    setLoading(true);
    try {
      const { data: mData, error: mErr } = await supabase
        .from('matches')
        .select('id, tournament_id, round, status, started_at, proof_due_at, score, result_overridden, result_override_reason, player1_id, player2_id, tournaments(id, name, games(name))')
        .eq('id', matchId)
        .single();

      if (mErr || !mData) {
        setMatch(null);
        setLoading(false);
        return;
      }

      const typedMatch = mData as unknown as MatchRecord;
      setMatch(typedMatch);
      setGameFamily(detectGameFamily(typedMatch.tournaments?.games?.name));

      const [{ data: evData }, { data: dispData }, { data: msgData, error: msgErr }] = await Promise.all([
        supabase
          .from('evidence_objects')
          .select('id, match_id, user_id, kind, object_key, sha256, created_at, ocr_game_family, ocr_extracted, ocr_confidence, ocr_mismatch_flagged, profiles(username)')
          .eq('match_id', matchId)
          .order('created_at', { ascending: false }),
        supabase
          .from('disputes')
          .select('id, state, reason, due_by, resolution, created_at')
          .eq('match_id', matchId)
          .maybeSingle(),
        supabase
          .from('match_room_messages')
          .select('id, match_id, sender_id, body, kind, created_at, profiles(username)')
          .eq('match_id', matchId)
          .order('created_at', { ascending: true })
          .limit(100),
      ]);

      if (msgErr && msgErr.code === '42501') {
        setAccessDenied(true);
      }

      const evRows = (evData ?? []) as unknown as EvidenceRow[];
      setEvidence(evRows);
      setDispute((dispData as DisputeRow | null) ?? null);
      setMessages((msgData ?? []) as unknown as RoomMessage[]);

      // Resolve private signed URLs for evidence thumbnails
      const urls: Record<string, string> = {};
      await Promise.all(
        evRows.map(async (ev) => {
          const url = await resolveProofUrl(ev.object_key, 300);
          if (url) urls[ev.id] = url;
        })
      );
      setSignedUrls(urls);
    } finally {
      setLoading(false);
    }
  }, [matchId, user?.id]);

  useEffect(() => {
    loadRoom();
  }, [loadRoom]);

  // Real-time chat subscription
  useEffect(() => {
    if (!matchId) return;
    const subId = subscriptionManager.subscribe({
      table: 'match_room_messages',
      event: 'INSERT',
      filter: `match_id=eq.${matchId}`,
      callback: (payload) => {
        const incoming = payload.new as unknown as RoomMessage;
        setMessages((prev) => (prev.some((m) => m.id === incoming.id) ? prev : [...prev, incoming]));
      },
    });
    return () => subscriptionManager.unsubscribe(subId);
  }, [matchId]);

  useEffect(() => {
    chatEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages.length]);

  // Re-evaluate OCR comparison whenever reported numbers change
  useEffect(() => {
    if (!ocrResult) {
      setOcrComparison(null);
      return;
    }
    setOcrComparison(
      compareReportedWithOcr(
        {
          homeScore: homeScore !== '' ? Number(homeScore) : null,
          awayScore: awayScore !== '' ? Number(awayScore) : null,
          placement: placement !== '' ? Number(placement) : null,
          kills: kills !== '' ? Number(kills) : null,
        },
        ocrResult
      )
    );
  }, [ocrResult, homeScore, awayScore, placement, kills]);

  const handleFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0] ?? null;
    setSelectedFile(file);
    setOcrResult(null);
    setOcrComparison(null);
    if (!file || !ocrEnabled) return;

    try {
      setOcrProgress(5);
      const scan = await runScoreOcr(file, gameFamily, (pct) => setOcrProgress(Math.max(5, pct)));
      setOcrResult(scan);
      setOcrProgress(null);
      if (scan.extracted.homeScore !== undefined && homeScore === '') {
        setHomeScore(String(scan.extracted.homeScore));
      }
      if (scan.extracted.awayScore !== undefined && awayScore === '') {
        setAwayScore(String(scan.extracted.awayScore));
      }
      if (scan.extracted.placement !== undefined && placement === '') {
        setPlacement(String(scan.extracted.placement));
      }
      if (scan.extracted.kills !== undefined && kills === '') {
        setKills(String(scan.extracted.kills));
      }
      toast.success(`OCR pre-check finished (${Math.round(scan.confidence)}% confidence)`);
    } catch {
      setOcrProgress(null);
      toast.info('OCR pre-check skipped — you can still upload your proof normally.');
    }
  };

  const handleSubmitProof = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!match || !user?.id || !selectedFile) return;
    setUploadingProof(true);
    try {
      const hash = await sha256Hex(selectedFile);
      const ext = safeExt(selectedFile.name);
      const storagePath = `proofs/${match.id}/${user.id}-${Date.now()}.${ext}`;
      const objectKey = await uploadProof(storagePath, selectedFile);

      const { error } = await (supabase.from('evidence_objects') as unknown as {
        insert: (row: Record<string, unknown>) => Promise<{ error: { message: string } | null }>;
      }).insert({
        match_id: match.id,
        user_id: user.id,
        kind: 'screenshot',
        object_key: objectKey,
        sha256: hash,
        captured_at: new Date().toISOString(),
        ocr_game_family: ocrResult?.gameFamily ?? gameFamily,
        ocr_raw_text: ocrResult?.rawText?.slice(0, 2000) ?? null,
        ocr_extracted: ocrResult?.extracted ?? null,
        ocr_confidence: ocrResult?.confidence ?? null,
        ocr_mismatch_flagged: ocrComparison?.shouldFlag ?? false,
      });

      if (error) throw error;

      // Post system-friendly breadcrumb into match chat
      await (supabase.from('match_room_messages') as unknown as {
        insert: (row: Record<string, unknown>) => Promise<{ error: { message: string } | null }>;
      }).insert({
        match_id: match.id,
        sender_id: user.id,
        kind: 'proof_submitted',
        body: ocrResult
          ? `Submitted scoreboard proof (${ocrResult.extracted.summary}, ${Math.round(ocrResult.confidence)}% OCR confidence)`
          : 'Submitted match scoreboard proof.',
      });

      await writeAuditLog({
        actor_id: user.id,
        action: 'evidence.upload',
        entity_type: 'match',
        entity_id: match.id,
        data: {
          sha256: hash,
          ocr_confidence: ocrResult?.confidence ?? null,
          ocr_mismatch_flagged: ocrComparison?.shouldFlag ?? false,
        },
      });

      toast.success(
        ocrComparison?.shouldFlag
          ? 'Proof uploaded — flagged for referee review due to OCR score mismatch.'
          : 'Proof uploaded and hashed successfully!'
      );
      setSelectedFile(null);
      setOcrResult(null);
      setOcrComparison(null);
      await loadRoom();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Failed to upload proof');
    } finally {
      setUploadingProof(false);
    }
  };

  const handleSendChat = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!match || !user?.id || !chatInput.trim()) return;
    const text = chatInput.trim();
    setSendingChat(true);
    try {
      const { data, error } = await (supabase.from('match_room_messages') as unknown as {
        insert: (row: Record<string, unknown>) => {
          select: (cols: string) => { single: () => Promise<{ data: RoomMessage | null; error: { message: string } | null }> };
        };
      })
        .insert({
          match_id: match.id,
          sender_id: user.id,
          kind: 'chat',
          body: text,
        })
        .select('id, match_id, sender_id, body, kind, created_at')
        .single();
      if (error) throw error;
      if (data) {
        setMessages((prev) =>
          prev.some((m) => m.id === data.id)
            ? prev
            : [...prev, { ...data, profiles: { username: profile?.username ?? 'You' } }]
        );
      }
      setChatInput('');
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Unable to send message');
    } finally {
      setSendingChat(false);
    }
  };

  const handleOpenDispute = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!match || !user?.id || !disputeReason.trim()) return;
    setOpeningDispute(true);
    try {
      const dueBy = new Date(Date.now() + 24 * 3600 * 1000).toISOString();
      const { error } = await (supabase.from('disputes') as unknown as {
        insert: (row: Record<string, unknown>) => Promise<{ error: { message: string } | null }>;
      }).insert({
        match_id: match.id,
        opened_by: user.id,
        reason: disputeReason.trim(),
        state: 'open',
        due_by: dueBy,
      });
      if (error) throw error;

      await (supabase.from('match_room_messages') as unknown as {
        insert: (row: Record<string, unknown>) => Promise<{ error: { message: string } | null }>;
      }).insert({
        match_id: match.id,
        sender_id: user.id,
        kind: 'dispute_opened',
        body: `Opened dispute: ${disputeReason.trim()}`,
      });

      toast.success('Dispute opened — referees have been notified.');
      setDisputeReason('');
      setShowDisputeForm(false);
      await loadRoom();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Could not open dispute');
    } finally {
      setOpeningDispute(false);
    }
  };

  if (loading) {
    return (
      <div className="min-h-screen pt-24 px-4 flex items-center justify-center">
        <SEO title="Match Room" noindex />
        <Loader2 className="w-8 h-8 animate-spin text-cyan-400" />
      </div>
    );
  }

  if (!match || accessDenied) {
    return (
      <div className="min-h-screen pt-24 px-4 flex items-center justify-center">
        <SEO title="Match Room" noindex />
        <div className="max-w-md w-full rounded-2xl border border-border bg-white/5 p-8 text-center">
          <Shield className="w-12 h-12 text-amber-400 mx-auto mb-3" />
          <h1 className="font-orbitron text-xl font-bold text-white mb-2">
            {accessDenied ? 'Private Match Room' : 'Match Not Found'}
          </h1>
          <p className="text-sm text-white/60 mb-6">
            {accessDenied
              ? 'Only match participants, tournament hosts, and PulsePlay referees can access this match room.'
              : 'This match could not be found or has been removed.'}
          </p>
          <Button asChild className="bg-cyan-500 text-black font-bold">
            <Link to="/tournaments">Back to Tournaments</Link>
          </Button>
        </div>
      </div>
    );
  }

  const slaHoursLeft = dispute?.due_by ? differenceInHours(new Date(dispute.due_by), new Date()) : null;

  return (
    <div className="min-h-screen pt-20 pb-20 px-4 sm:px-6">
      <SEO title={`Match Room · Round ${match.round}`} noindex />
      <div className="max-w-6xl mx-auto space-y-6">
        {/* Top Navigation + Match Header */}
        <div className="flex items-center justify-between gap-4">
          <Link
            to={`/tournaments/${match.tournament_id}`}
            className="inline-flex items-center gap-1.5 text-xs text-white/60 hover:text-cyan-400 transition-colors"
          >
            <ArrowLeft className="w-4 h-4" /> Back to {match.tournaments?.name ?? 'Tournament'}
          </Link>
          <span className="text-[11px] text-white/50 font-mono">Room ID: {match.id.slice(0, 8)}</span>
        </div>

        <div className="gaming-card p-5 sm:p-6 flex flex-col md:flex-row md:items-center justify-between gap-4">
          <div className="space-y-1.5">
            <div className="flex flex-wrap items-center gap-2">
              <span
                className={`px-2.5 py-0.5 rounded-full text-[11px] font-bold uppercase tracking-wider border ${
                  STATUS_BADGE[match.status] ?? STATUS_BADGE.scheduled
                }`}
              >
                {match.status.replace(/_/g, ' ')}
              </span>
              <span className="px-2.5 py-0.5 rounded-full text-[11px] font-semibold bg-white/5 text-white/70 border border-white/10">
                Round {match.round}
              </span>
              {match.tournaments?.games?.name && (
                <span className="text-xs text-cyan-400 font-medium">{match.tournaments.games.name}</span>
              )}
            </div>
            <h1 className="font-orbitron text-xl sm:text-2xl font-black text-white flex items-center gap-2">
              <Swords className="w-6 h-6 text-cyan-400" />
              {match.tournaments?.name ?? 'Competitive Match Room'}
            </h1>
            {match.score && (
              <p className="text-sm text-emerald-300 font-semibold">
                Recorded Score: {match.score}
                {match.result_overridden && (
                  <span className="ml-2 text-xs text-amber-300">
                    (Staff Override{match.result_override_reason ? `: ${match.result_override_reason}` : ''})
                  </span>
                )}
              </p>
            )}
          </div>

          <div className="flex flex-col sm:items-end gap-2">
            {match.proof_due_at && (
              <div className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-amber-500/10 border border-amber-500/30 text-xs text-amber-200">
                <Clock className="w-3.5 h-3.5 text-amber-400" />
                Proof deadline {formatDistanceToNow(new Date(match.proof_due_at), { addSuffix: true })}
              </div>
            )}
            {!dispute && match.status !== 'settled' && match.status !== 'canceled' && (
              <Button
                variant="outline"
                size="sm"
                onClick={() => setShowDisputeForm((v) => !v)}
                className="border-rose-500/40 text-rose-300 hover:bg-rose-500/10"
              >
                <Flag className="w-3.5 h-3.5 mr-1.5" /> Open Dispute
              </Button>
            )}
          </div>
        </div>

        {/* Inline Dispute Form */}
        {showDisputeForm && !dispute && (
          <form onSubmit={handleOpenDispute} className="rounded-2xl border border-rose-500/40 bg-rose-500/10 p-5 space-y-3">
            <h2 className="font-orbitron text-sm font-bold text-rose-200 flex items-center gap-2">
              <AlertTriangle className="w-4 h-4" /> Open Match Dispute
            </h2>
            <Input
              value={disputeReason}
              onChange={(e) => setDisputeReason(e.target.value)}
              placeholder="Describe the issue (e.g. opponent reported wrong score, disconnect, invalid screenshot)..."
              className="bg-black/40 border-rose-500/30 text-white"
              required
            />
            <div className="flex gap-2 justify-end">
              <Button type="button" variant="ghost" size="sm" onClick={() => setShowDisputeForm(false)}>
                Cancel
              </Button>
              <Button type="submit" size="sm" disabled={openingDispute} className="bg-rose-500 hover:bg-rose-400 text-white">
                {openingDispute ? <Loader2 className="w-4 h-4 animate-spin" /> : 'Submit Dispute'}
              </Button>
            </div>
          </form>
        )}

        {/* Dispute Status Timeline (if dispute exists) */}
        {dispute && (
          <div className="rounded-2xl border border-rose-500/30 bg-rose-950/20 p-5 space-y-2">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h2 className="font-orbitron text-sm font-bold text-rose-200 flex items-center gap-2">
                <Shield className="w-4 h-4 text-rose-400" /> Dispute Status: {dispute.state.replace(/_/g, ' ').toUpperCase()}
              </h2>
              {slaHoursLeft !== null && dispute.state !== 'resolved' && (
                <span
                  className={`px-2.5 py-0.5 rounded-full text-[11px] font-bold ${
                    slaHoursLeft < 4 ? 'bg-rose-500/30 text-rose-200' : 'bg-amber-500/20 text-amber-200'
                  }`}
                >
                  Referee SLA: {slaHoursLeft <= 0 ? 'Escalated' : `${slaHoursLeft}h remaining`}
                </span>
              )}
            </div>
            <p className="text-xs text-white/75">{dispute.reason}</p>
            {dispute.resolution && (
              <p className="text-xs text-emerald-300 pt-1 border-t border-white/10">
                Resolution: {dispute.resolution}
              </p>
            )}
          </div>
        )}

        {/* Main 2-Column Workspace: Left = Proof & OCR, Right = Real-Time Match Chat */}
        <div className="grid grid-cols-1 lg:grid-cols-5 gap-6">
          {/* Left Column (3 cols): Proof Upload + OCR + Evidence Provenance */}
          <div className="lg:col-span-3 space-y-6">
            <form onSubmit={handleSubmitProof} className="rounded-2xl border border-border bg-white/[0.03] p-5 space-y-4">
              <div className="flex items-center justify-between gap-2">
                <h2 className="font-orbitron text-sm font-bold text-white flex items-center gap-2">
                  <ScanLine className="w-4 h-4 text-cyan-400" /> Submit Proof &amp; Instant OCR Pre-Check
                </h2>
                <span className="text-[11px] text-cyan-300/80 flex items-center gap-1">
                  <Sparkles className="w-3 h-3" /> Runs locally in browser
                </span>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="text-[11px] uppercase tracking-wider text-white/60 block mb-1">
                    Game Scoreboard Format
                  </label>
                  <select
                    value={gameFamily}
                    onChange={(e) => setGameFamily(e.target.value as OcrGameFamily)}
                    className="w-full h-10 rounded-lg bg-black/40 border border-border px-3 text-sm text-white"
                  >
                    {(Object.keys(GAME_FAMILY_LABELS) as OcrGameFamily[]).map((k) => (
                      <option key={k} value={k}>
                        {GAME_FAMILY_LABELS[k]}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="text-[11px] uppercase tracking-wider text-white/60 block mb-1">
                    Scoreboard Screenshot
                  </label>
                  <input
                    type="file"
                    accept="image/*"
                    onChange={handleFileChange}
                    className="w-full text-xs text-white/70 file:mr-3 file:py-2 file:px-3 file:rounded-lg file:border-0 file:bg-cyan-500/20 file:text-cyan-200 hover:file:bg-cyan-500/30 cursor-pointer"
                  />
                </div>
              </div>

              {/* Reported Metrics Inputs */}
              {isBrFamily ? (
                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label className="text-[11px] uppercase tracking-wider text-white/60 block mb-1">
                      Placement (#)
                    </label>
                    <Input
                      type="number"
                      min={1}
                      max={100}
                      value={placement}
                      onChange={(e) => setPlacement(e.target.value)}
                      placeholder="e.g. 1"
                      className="bg-black/40 border-border text-white"
                    />
                  </div>
                  <div>
                    <label className="text-[11px] uppercase tracking-wider text-white/60 block mb-1">
                      Kills / Eliminations
                    </label>
                    <Input
                      type="number"
                      min={0}
                      max={99}
                      value={kills}
                      onChange={(e) => setKills(e.target.value)}
                      placeholder="e.g. 8"
                      className="bg-black/40 border-border text-white"
                    />
                  </div>
                </div>
              ) : (
                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label className="text-[11px] uppercase tracking-wider text-white/60 block mb-1">
                      Your Score / Home
                    </label>
                    <Input
                      type="number"
                      min={0}
                      max={300}
                      value={homeScore}
                      onChange={(e) => setHomeScore(e.target.value)}
                      placeholder="e.g. 3"
                      className="bg-black/40 border-border text-white"
                    />
                  </div>
                  <div>
                    <label className="text-[11px] uppercase tracking-wider text-white/60 block mb-1">
                      Opponent Score / Away
                    </label>
                    <Input
                      type="number"
                      min={0}
                      max={300}
                      value={awayScore}
                      onChange={(e) => setAwayScore(e.target.value)}
                      placeholder="e.g. 1"
                      className="bg-black/40 border-border text-white"
                    />
                  </div>
                </div>
              )}

              {/* OCR Progress Bar */}
              {ocrProgress !== null && (
                <div className="rounded-xl bg-cyan-500/10 border border-cyan-500/30 p-3 space-y-1.5">
                  <div className="flex items-center justify-between text-xs text-cyan-200">
                    <span className="flex items-center gap-1.5">
                      <Loader2 className="w-3.5 h-3.5 animate-spin" /> Scanning scoreboard with OCR…
                    </span>
                    <span>{ocrProgress}%</span>
                  </div>
                  <div className="h-1.5 w-full rounded-full bg-white/10 overflow-hidden">
                    <div className="h-full bg-cyan-400 transition-all" style={{ width: `${ocrProgress}%` }} />
                  </div>
                </div>
              )}

              {/* OCR Result & Comparison Banner */}
              {ocrResult && (
                <div
                  className={`rounded-xl border p-3.5 text-xs space-y-1 ${
                    ocrComparison?.status === 'match'
                      ? 'bg-emerald-500/10 border-emerald-500/40 text-emerald-200'
                      : ocrComparison?.status === 'mismatch'
                        ? 'bg-amber-500/10 border-amber-500/40 text-amber-200'
                        : 'bg-white/5 border-white/15 text-white/80'
                  }`}
                >
                  <div className="flex items-center justify-between font-bold">
                    <span className="flex items-center gap-1.5">
                      {ocrComparison?.status === 'match' ? (
                        <CheckCircle2 className="w-4 h-4 text-emerald-400" />
                      ) : ocrComparison?.status === 'mismatch' ? (
                        <AlertTriangle className="w-4 h-4 text-amber-400" />
                      ) : (
                        <ScanLine className="w-4 h-4 text-cyan-400" />
                      )}
                      {ocrResult.extracted.summary}
                    </span>
                    <span className="text-[11px] opacity-80">{Math.round(ocrResult.confidence)}% conf</span>
                  </div>
                  {ocrComparison && <p className="opacity-90">{ocrComparison.reason}</p>}
                </div>
              )}

              <Button
                type="submit"
                disabled={!selectedFile || uploadingProof || ocrProgress !== null}
                className="w-full bg-cyan-500 hover:bg-cyan-400 text-black font-bold"
              >
                {uploadingProof ? (
                  <>
                    <Loader2 className="w-4 h-4 mr-2 animate-spin" /> Hashing &amp; Uploading Proof…
                  </>
                ) : (
                  <>
                    <Upload className="w-4 h-4 mr-2" /> Upload Verified Proof
                  </>
                )}
              </Button>
            </form>

            {/* Evidence Provenance List */}
            <div className="rounded-2xl border border-border bg-white/[0.03] p-5 space-y-3">
              <h2 className="font-orbitron text-sm font-bold text-white flex items-center gap-2">
                <FileImage className="w-4 h-4 text-cyan-400" /> Submitted Evidence ({evidence.length})
              </h2>
              {evidence.length === 0 ? (
                <p className="text-xs text-white/50 py-4 text-center">
                  No screenshots uploaded yet. Both players should submit end-of-match proof before the deadline.
                </p>
              ) : (
                <div className="space-y-3">
                  {evidence.map((ev) => (
                    <div
                      key={ev.id}
                      className="rounded-xl border border-white/10 bg-black/30 p-3.5 flex items-start justify-between gap-3"
                    >
                      <div className="space-y-1 min-w-0">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="text-xs font-bold text-white">
                            {ev.profiles?.username ?? 'Player'}
                          </span>
                          <span className="text-[11px] text-white/50">
                            {formatDistanceToNow(new Date(ev.created_at), { addSuffix: true })}
                          </span>
                          {ev.ocr_mismatch_flagged ? (
                            <span className="px-2 py-0.5 rounded-full text-[11px] font-bold bg-amber-500/20 text-amber-300 border border-amber-500/30">
                              OCR Mismatch Flagged
                            </span>
                          ) : ev.ocr_confidence != null ? (
                            <span className="px-2 py-0.5 rounded-full text-[11px] font-bold bg-emerald-500/15 text-emerald-300 border border-emerald-500/30">
                              OCR {Math.round(ev.ocr_confidence)}%
                            </span>
                          ) : null}
                        </div>
                        {ev.ocr_extracted?.summary && (
                          <p className="text-xs text-cyan-200/90">{ev.ocr_extracted.summary}</p>
                        )}
                        <p className="text-[11px] font-mono text-white/40 truncate">
                          SHA-256: {ev.sha256 ? `${ev.sha256.slice(0, 16)}…` : 'pending'}
                        </p>
                      </div>
                      {signedUrls[ev.id] && (
                        <a
                          href={signedUrls[ev.id]}
                          target="_blank"
                          rel="noreferrer"
                          className="inline-flex items-center gap-1 text-xs text-cyan-400 hover:text-cyan-300 shrink-0"
                        >
                          View <ExternalLink className="w-3.5 h-3.5" />
                        </a>
                      )}
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>

          {/* Right Column (2 cols): Real-Time Match Room Chat */}
          <div className="lg:col-span-2 rounded-2xl border border-border bg-white/[0.03] flex flex-col h-[540px]">
            <div className="p-4 border-b border-border flex items-center justify-between">
              <h2 className="font-orbitron text-sm font-bold text-white flex items-center gap-2">
                <MessageSquare className="w-4 h-4 text-cyan-400" /> Match Room Chat
              </h2>
              <span className="text-[11px] text-emerald-400">Live</span>
            </div>

            <div className="flex-1 overflow-y-auto p-4 space-y-3">
              {messages.length === 0 ? (
                <p className="text-xs text-white/50 text-center py-8">
                  Share lobby room codes, in-game IDs, or ready-up status with your opponent here.
                </p>
              ) : (
                messages.map((msg) => {
                  const isMine = msg.sender_id === user?.id;
                  const isEvent = msg.kind !== 'chat';
                  return (
                    <div
                      key={msg.id}
                      className={`flex flex-col ${isEvent ? 'items-center' : isMine ? 'items-end' : 'items-start'}`}
                    >
                      <div
                        className={`max-w-[85%] rounded-2xl px-3.5 py-2 text-xs ${
                          isEvent
                            ? 'bg-white/5 border border-white/10 text-cyan-200 text-center'
                            : isMine
                              ? 'bg-cyan-500/20 border border-cyan-500/40 text-white'
                              : 'bg-white/10 border border-white/10 text-white/90'
                        }`}
                      >
                        {!isEvent && (
                          <p className="text-[11px] font-bold text-white/60 mb-0.5">
                            {isMine ? profile?.username ?? 'You' : msg.profiles?.username ?? 'Opponent'}
                          </p>
                        )}
                        <p className="whitespace-pre-wrap break-words">{msg.body}</p>
                      </div>
                    </div>
                  );
                })
              )}
              <div ref={chatEndRef} />
            </div>

            <form onSubmit={handleSendChat} className="p-3 border-t border-border flex gap-2">
              <Input
                value={chatInput}
                onChange={(e) => setChatInput(e.target.value)}
                placeholder="Share lobby code or message opponent…"
                maxLength={1000}
                className="bg-black/40 border-border text-white text-xs"
              />
              <Button type="submit" size="icon" aria-label="Send message" disabled={sendingChat || !chatInput.trim()} className="bg-cyan-500 hover:bg-cyan-400 text-black shrink-0">
                {sendingChat ? <Loader2 className="w-4 h-4 animate-spin" /> : <Send className="w-4 h-4" />}
              </Button>
            </form>
          </div>
        </div>
      </div>
    </div>
  );
}
