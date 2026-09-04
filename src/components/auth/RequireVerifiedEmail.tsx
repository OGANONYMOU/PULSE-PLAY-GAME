import { useState } from 'react';
import { MailWarning } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { useAuth } from '@/contexts/AuthContext';
import { supabase } from '@/lib/supabase';
import { toast } from 'sonner';

/**
 * Wraps any surface that requires a verified email (wallet, tournament create,
 * paid join). The server ALSO enforces this — `require_verified_email()` in the
 * money RPCs — so this is a UX gate, not the security boundary.
 */
export function RequireVerifiedEmail({ children }: { children: React.ReactNode }): React.ReactElement {
  const { user, isEmailVerified, resendVerification } = useAuth();
  const [busy, setBusy] = useState(false);

  if (!user || isEmailVerified) return <>{children}</>;

  const resend = async () => {
    if (!user.email) return;
    setBusy(true);
    const { error } = await resendVerification(user.email);
    setBusy(false);
    toast[error ? 'error' : 'success'](
      error ? error.message : 'Verification email sent. Check your inbox.',
    );
  };

  return (
    <div className="min-h-[60vh] flex items-center justify-center px-4">
      <div className="max-w-md w-full text-center rounded-2xl bg-white/5 border border-white/10 p-8">
        <MailWarning className="w-12 h-12 mx-auto text-yellow-400 mb-4" />
        <h2 className="font-orbitron text-xl font-bold text-white mb-2">Verify your email first</h2>
        <p className="text-white/50 text-sm mb-6">
          For your security, wallet and paid-tournament features require a confirmed
          email address. We sent a link to <span className="text-white/80">{user.email}</span>.
        </p>
        <Button onClick={resend} disabled={busy}
          className="bg-gradient-to-r from-cyan-500 to-purple-600 text-white font-bold w-full">
          {busy ? 'Sending…' : 'Resend verification email'}
        </Button>
        <button
          onClick={async () => { await supabase.auth.refreshSession(); location.reload(); }}
          className="mt-3 text-xs text-white/40 hover:text-cyan-300 transition-colors">
          I've already verified — refresh
        </button>
      </div>
    </div>
  );
}
