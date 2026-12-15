import { motion } from 'framer-motion';
import { Loader2, UserX } from 'lucide-react';
import { ModalShell } from '@/components/ui/modal-shell';

// ── Withdraw Confirm Modal ─────────────────────────────────────────────────
export function WithdrawConfirmModal({
  open, onClose, onConfirm, tournamentName, entryFee, bracketGenerated, loading,
}: {
  open: boolean; onClose: () => void; onConfirm: () => void;
  tournamentName: string; entryFee: number; bracketGenerated: boolean; loading: boolean;
}) {
  if (!open) return null;
  return (
    <ModalShell label="Withdraw from tournament" onClose={onClose} className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 backdrop-blur-sm px-4">
      <motion.div
        initial={{ opacity: 0, scale: 0.95 }}
        animate={{ opacity: 1, scale: 1 }}
        className="bg-card border border-red-500/30 rounded-2xl p-6 max-w-sm w-full shadow-xl"
      >
        <div className="flex items-center gap-3 mb-4">
          <div className="p-2 rounded-xl bg-red-500/15">
            <UserX className="w-5 h-5 text-red-400" />
          </div>
          <div>
            <h3 className="font-orbitron font-bold text-white text-base">Withdraw from Tournament</h3>
            <p className="text-xs text-white/60">{tournamentName}</p>
          </div>
        </div>

        <div className="space-y-2 mb-5">
          <p className="text-xs text-white/60 font-semibold uppercase tracking-wider mb-2">Consequences</p>
          {!bracketGenerated ? (
            <>
              <div className="flex items-start gap-2 text-sm text-white/70">
                <span className="text-green-400 mt-0.5">✓</span>
                <span>Your slot becomes available for another player</span>
              </div>
              {entryFee > 0 && (
                <div className="flex items-start gap-2 text-sm text-white/70">
                  <span className="text-green-400 mt-0.5">✓</span>
                  <span>Entry fee of <span className="text-yellow-400 font-semibold">{entryFee} PP</span> will be refunded</span>
                </div>
              )}
              <div className="flex items-start gap-2 text-sm text-white/70">
                <span className="text-white/60 mt-0.5">•</span>
                <span>No fixtures affected (brackets not yet generated)</span>
              </div>
            </>
          ) : (
            <>
              <div className="flex items-start gap-2 text-sm text-white/70">
                <span className="text-orange-400 mt-0.5">!</span>
                <span>All your remaining scheduled matches will be awarded as <span className="text-orange-400 font-semibold">Walkover Wins</span> to your opponents</span>
              </div>
              <div className="flex items-start gap-2 text-sm text-white/70">
                <span className="text-red-400 mt-0.5">✗</span>
                <span>No entry fee refund — brackets have already been generated</span>
              </div>
              <div className="flex items-start gap-2 text-sm text-white/70">
                <span className="text-red-400 mt-0.5">✗</span>
                <span>This action cannot be undone</span>
              </div>
            </>
          )}
        </div>

        <div className="flex gap-3">
          <button onClick={onClose} disabled={loading}
            className="flex-1 py-2.5 rounded-xl border border-border text-white/60 text-sm font-semibold hover:bg-white/5 transition-all">
            Cancel
          </button>
          <button onClick={onConfirm} disabled={loading}
            className="flex-1 py-2.5 rounded-xl bg-red-500/20 border border-red-500/40 text-red-400 text-sm font-semibold hover:bg-red-500/30 transition-all flex items-center justify-center gap-2">
            {loading ? <Loader2 className="w-4 h-4 animate-spin" /> : <UserX className="w-4 h-4" />}
            {loading ? 'Withdrawing…' : 'Withdraw'}
          </button>
        </div>
      </motion.div>
    </ModalShell>
  );
}

// ── Main component ─────────────────────────────────────────────────────────
