import { useState } from 'react';
import { createPortal } from 'react-dom';
import { motion } from 'framer-motion';
import { X, AlertTriangle, Loader2 } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { supabase } from '@/lib/supabase';
import { useAuth } from '@/contexts/AuthContext';
import { toast } from 'sonner';
import { ModalShell } from '@/components/ui/modal-shell';

const REASONS = [
  { value: 'spam',          label: 'Spam or scam' },
  { value: 'hate_speech',   label: 'Hate speech' },
  { value: 'harassment',    label: 'Harassment or bullying' },
  { value: 'misinformation',label: 'Misinformation' },
  { value: 'adult_content', label: 'Adult content' },
  { value: 'violence',      label: 'Violence or threats' },
  { value: 'cheating',      label: 'Cheating / match fixing' },
  { value: 'other',         label: 'Other' },
] as const;

type ContentType = 'post' | 'clip' | 'comment' | 'profile';

interface ReportModalProps {
  contentType: ContentType;
  contentId: string;
  onClose: () => void;
}

export function ReportModal({ contentType, contentId, onClose }: ReportModalProps) {
  const { user } = useAuth();
  const [reason, setReason] = useState<typeof REASONS[number]['value'] | ''>('');
  const [description, setDescription] = useState('');
  const [sending, setSending] = useState(false);

  const submit = async () => {
    if (!reason || !user) return;
    setSending(true);
    const { error } = await supabase.from('content_reports').insert({
      reporter_id: user.id, content_type: contentType, content_id: contentId, reason, description: description.trim() || null,
    } as never);
    if (error) toast.error('Failed to submit report');
    else { toast.success('Report submitted. Thank you for keeping PulsePlay safe.'); onClose(); }
    setSending(false);
  };

  return createPortal(
    <ModalShell label="Report content" onClose={onClose} className="fixed inset-0 z-[100] flex items-end sm:items-center justify-center p-4 bg-black/70 backdrop-blur-sm">
      <motion.div role="dialog" aria-modal="true" aria-label={`Report ${contentType}`} initial={{ opacity: 0, y: 40 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, y: 40 }}
        transition={{ type: 'spring', damping: 30, stiffness: 300 }}
        className="w-full max-w-sm max-h-[90dvh] overflow-y-auto bg-card border border-border rounded-3xl shadow-2xl">
        <div className="flex items-center justify-between px-5 py-4 border-b border-border">
          <div className="flex items-center gap-2">
            <AlertTriangle className="w-4 h-4 text-red-400" />
            <h2 className="font-orbitron font-bold text-sm text-white">Report {contentType}</h2>
          </div>
          <button type="button" onClick={onClose} aria-label="Close report dialog" className="w-11 h-11 -mr-2 rounded-full hover:bg-white/10 flex items-center justify-center text-white/60 hover:text-white"><X className="w-4 h-4" /></button>
        </div>
        <div className="p-5 space-y-4">
          <p className="text-xs text-white/60">Why are you reporting this {contentType}?</p>
          <div className="space-y-1.5">
            {REASONS.map(r => (
              <button key={r.value} onClick={() => setReason(r.value)}
                className={'w-full text-left px-3.5 py-2.5 rounded-xl border text-sm transition-all ' +
                  (reason === r.value ? 'bg-red-500/15 border-red-500/30 text-white' : 'border-border text-white/55 hover:border-foreground/30 hover:text-white/80')}>
                {r.label}
              </button>
            ))}
          </div>
          {reason === 'other' && (
            <textarea value={description} onChange={e => setDescription(e.target.value)} rows={3}
              placeholder="Describe the issue…"
              className="w-full bg-white/5 border border-border text-white/80 text-sm rounded-xl px-3 py-2 resize-none focus:outline-none focus:border-red-500/40 placeholder:text-white/50" />
          )}
        </div>
        <div className="flex gap-3 px-5 pb-5">
          <Button variant="ghost" size="sm" onClick={onClose} className="flex-1 text-white/50 text-xs">Cancel</Button>
          <Button size="sm" onClick={submit} disabled={!reason || sending}
            className="flex-1 bg-red-500 hover:bg-red-600 text-white text-xs font-bold gap-2">
            {sending ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : null}Submit Report
          </Button>
        </div>
      </motion.div>
    </ModalShell>,
    document.body
  );
}
