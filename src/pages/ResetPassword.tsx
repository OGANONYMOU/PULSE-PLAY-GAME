import { useEffect, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { KeyRound, Mail, ArrowLeft, CheckCircle } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { useAuth } from '@/contexts/AuthContext';
import { supabase } from '@/lib/supabase';
import { toast } from 'sonner';

/**
 * Two modes on one route:
 *  - default: request a reset email.
 *  - recovery: Supabase redirected here after the user clicked the email link
 *    (a PASSWORD_RECOVERY auth event / a recovery session is active) — show the
 *    "set a new password" form.
 */
export function ResetPassword(): React.ReactElement {
  const { resetPassword, updatePassword } = useAuth();
  const navigate = useNavigate();
  const [mode, setMode] = useState<'request' | 'recovery'>('request');
  const [email, setEmail] = useState('');
  const [pw, setPw] = useState('');
  const [pw2, setPw2] = useState('');
  const [busy, setBusy] = useState(false);
  const [sent, setSent] = useState(false);

  useEffect(() => {
    const looksLikeRecoveryUrl = () => {
      const s = window.location.search + window.location.hash;
      return /type=recovery/.test(s) || /[?&#]code=/.test(s) || /access_token=/.test(s);
    };
    // Supabase fires PASSWORD_RECOVERY once it exchanges the link.
    const { data: sub } = supabase.auth.onAuthStateChange((event, session) => {
      if (event === 'PASSWORD_RECOVERY') setMode('recovery');
      // Fallback: any session established while sitting on /auth/reset with a
      // recovery-shaped URL is a recovery flow.
      else if (session && looksLikeRecoveryUrl()) setMode('recovery');
    });
    supabase.auth.getSession().then(({ data }) => {
      if (data.session && looksLikeRecoveryUrl()) setMode('recovery');
    });
    return () => sub.subscription.unsubscribe();
  }, []);

  const sendEmail = async () => {
    if (!email.trim()) { toast.error('Enter your email.'); return; }
    setBusy(true);
    const { error } = await resetPassword(email.trim());
    setBusy(false);
    // Do not reveal whether the address exists.
    setSent(true);
    if (error) console.warn('[reset] resetPassword error', error.message);
  };

  const setNewPassword = async () => {
    if (pw.length < 8) { toast.error('Password must be at least 8 characters.'); return; }
    if (pw !== pw2) { toast.error('Passwords do not match.'); return; }
    setBusy(true);
    // updateUser needs an active (recovery) session; if the link expired there
    // won't be one and Supabase returns an auth error we surface plainly.
    const { data: sess } = await supabase.auth.getSession();
    if (!sess.session) {
      setBusy(false);
      toast.error('Your reset link has expired. Request a new one.');
      setMode('request'); setSent(false);
      return;
    }
    const { error } = await updatePassword(pw);
    setBusy(false);
    if (error) { toast.error(error.message); return; }
    toast.success('Password updated. You are signed in.');
    navigate('/');
  };

  return (
    <div className="min-h-screen pt-24 pb-16 flex items-center justify-center px-4">
      <div className="w-full max-w-md rounded-2xl bg-white/5 border border-white/10 p-6 sm:p-8">
        <div className="w-12 h-12 rounded-xl bg-gradient-to-br from-cyan-500 to-purple-600 flex items-center justify-center mb-4">
          <KeyRound className="w-6 h-6 text-white" />
        </div>

        {mode === 'recovery' ? (
          <>
            <h1 className="font-orbitron text-2xl font-bold text-white mb-1">Set a new password</h1>
            <p className="text-white/50 text-sm mb-6">Choose a password of at least 8 characters.</p>
            <div className="space-y-3">
              <Input type="password" placeholder="New password" value={pw}
                onChange={(e) => setPw(e.target.value)} className="bg-white/5 border-white/10" />
              <Input type="password" placeholder="Confirm new password" value={pw2}
                onChange={(e) => setPw2(e.target.value)} className="bg-white/5 border-white/10" />
              <Button onClick={setNewPassword} disabled={busy}
                className="w-full bg-gradient-to-r from-cyan-500 to-purple-600 text-white font-bold">
                {busy ? 'Saving…' : 'Update password'}
              </Button>
            </div>
          </>
        ) : sent ? (
          <>
            <CheckCircle className="w-10 h-10 text-emerald-400 mb-3" />
            <h1 className="font-orbitron text-xl font-bold text-white mb-1">Check your email</h1>
            <p className="text-white/50 text-sm mb-6">
              If an account exists for <span className="text-white/80">{email}</span>, a password-reset
              link is on its way. The link expires in 1 hour.
            </p>
            <Button asChild variant="outline" className="w-full border-white/15">
              <Link to="/signin"><ArrowLeft className="w-4 h-4 mr-2" />Back to sign in</Link>
            </Button>
          </>
        ) : (
          <>
            <h1 className="font-orbitron text-2xl font-bold text-white mb-1">Reset your password</h1>
            <p className="text-white/50 text-sm mb-6">We'll email you a secure link to set a new one.</p>
            <div className="space-y-3">
              <div className="flex items-center gap-2 rounded-xl bg-white/5 border border-white/10 px-3">
                <Mail className="w-4 h-4 text-white/30" />
                <Input type="email" placeholder="you@example.com" value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  className="bg-transparent border-0 focus-visible:ring-0 px-0" />
              </div>
              <Button onClick={sendEmail} disabled={busy}
                className="w-full bg-gradient-to-r from-cyan-500 to-purple-600 text-white font-bold">
                {busy ? 'Sending…' : 'Send reset link'}
              </Button>
              <Button asChild variant="ghost" className="w-full text-white/50">
                <Link to="/signin"><ArrowLeft className="w-4 h-4 mr-2" />Back to sign in</Link>
              </Button>
            </div>
          </>
        )}
      </div>
    </div>
  );
}
