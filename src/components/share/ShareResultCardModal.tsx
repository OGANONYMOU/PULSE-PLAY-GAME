import React, { useMemo, useState } from 'react';
import { Download, Share2, X, MessageCircle } from 'lucide-react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { ModalShell } from '@/components/ui/modal-shell';
import {
  buildWhatsAppShareUrl,
  buildXShareUrl,
  renderMatchCardDataUrl,
  type MatchCardSpec,
  type ShareCardAspect,
} from '@/lib/share/shareCardUtils';

interface ShareResultCardModalProps {
  spec: MatchCardSpec;
  open: boolean;
  onClose: () => void;
}

export function ShareResultCardModal({ spec, open, onClose }: ShareResultCardModalProps): React.ReactElement | null {
  const [aspect, setAspect] = useState<ShareCardAspect>('landscape');

  const previewUrl = useMemo(() => {
    if (!open) return null;
    return renderMatchCardDataUrl(spec, aspect);
  }, [open, spec, aspect]);

  if (!open) return null;

  const handleDownload = () => {
    if (!previewUrl) return;
    const a = document.createElement('a');
    a.href = previewUrl;
    a.download = `pulseplay-match-${aspect}.png`;
    a.click();
    toast.success('Match card PNG downloaded!');
  };

  return (
    <ModalShell label="Share match card" onClose={onClose} className="fixed inset-0 z-50 bg-black/80 backdrop-blur-sm flex items-center justify-center p-4">
      <div className="max-w-lg w-full rounded-2xl border border-cyan-500/40 bg-[#0c111d] p-5 space-y-4 shadow-2xl">
        <div className="flex items-center justify-between">
          <h3 className="font-orbitron text-sm font-bold text-white flex items-center gap-2">
            <Share2 className="w-4 h-4 text-cyan-400" /> Share Match Card
          </h3>
          <button type="button" onClick={onClose} className="text-white/60 hover:text-white">
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Format Toggle: WhatsApp Status (9:16) vs X/OG (16:9) */}
        <div className="flex gap-2">
          <button
            type="button"
            onClick={() => setAspect('landscape')}
            className={`flex-1 py-2 rounded-xl text-xs font-bold border ${
              aspect === 'landscape'
                ? 'bg-cyan-500 text-black border-cyan-400'
                : 'bg-white/5 text-white/70 border-white/10'
            }`}
          >
            X / Feed (1200×630)
          </button>
          <button
            type="button"
            onClick={() => setAspect('story')}
            className={`flex-1 py-2 rounded-xl text-xs font-bold border ${
              aspect === 'story'
                ? 'bg-cyan-500 text-black border-cyan-400'
                : 'bg-white/5 text-white/70 border-white/10'
            }`}
          >
            WhatsApp Status / TikTok (9:16)
          </button>
        </div>

        {previewUrl && (
          <div className="rounded-xl overflow-hidden border border-white/10 bg-black flex items-center justify-center max-h-72">
            <img src={previewUrl} alt="Match Result Card" className="max-h-72 object-contain" />
          </div>
        )}

        <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
          <Button onClick={handleDownload} className="bg-cyan-500 hover:bg-cyan-400 text-black font-bold text-xs">
            <Download className="w-4 h-4 mr-1.5" /> Save PNG
          </Button>
          <Button asChild variant="outline" className="border-emerald-500/40 text-emerald-300 hover:bg-emerald-500/15 text-xs">
            <a href={buildWhatsAppShareUrl(spec)} target="_blank" rel="noreferrer">
              <MessageCircle className="w-4 h-4 mr-1.5" /> WhatsApp
            </a>
          </Button>
          <Button asChild variant="outline" className="border-white/20 text-white hover:bg-white/10 text-xs">
            <a href={buildXShareUrl(spec)} target="_blank" rel="noreferrer">
              Share on X
            </a>
          </Button>
        </div>
      </div>
    </ModalShell>
  );
}
