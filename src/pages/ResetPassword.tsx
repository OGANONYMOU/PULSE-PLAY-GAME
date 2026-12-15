import React, { useEffect, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { Lock, Loader2, AlertCircle } from 'lucide-react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { supabase } from '@/lib/supabase';
import { useAuth } from '@/contexts/AuthContext';
import { SEO } from '@/components/SEO';
import { passwordSchema } from '@/lib/validation';
import { userMessage } from '@/lib/userMessage';

type Phase = 'checking' | 'ready' | 'invalid';

export function ResetPassword(): React.ReactElement {
  const { updatePassword } = useAuth();
  const navigate = useNavigate();
  const [phase, setPhase] = useState<Phase>('checking');
  const [password, setPassword] = useState('');
  const [confirm, setConfirm] = useState('');
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);

  // The emailed link carries a recovery code; the Supabase client exchanges it and fires
  // PASSWORD_RECOVERY. If we never get a session the link was expired or already used.
  useEffect(() => {
    let done = false;
    const { data: { subscription } } = supabase.auth.onAuthStateChange((event) => {
      if (event === 'PASSWORD_RECOVERY' && !done) { done = true; setPhase('ready'); }
    });
    supabase.auth.getSession().then(({ data: { session } }) => {
      if (done) return;
      done = true;
      setPhase(session ? 'ready' : 'invalid');
    });
    return () => subscription.unsubscribe();
  }, []);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    if (!passwordSchema.safeParse(password).success) { setError('Use at least 8 characters.'); return; }
    if (password !== confirm) { setError('Passwords do not match.'); return; }
    setLoading(true);
    const { error: err } = await updatePassword(password);
    setLoading(false);
    if (err) { setError(err.message || 'Could not update your password. Request a new link.'); return; }
    toast.success('Password updated.');
    navigate('/', { replace: true });
  };

  return (
    <div className="min-h-screen flex items-center justify-center px-4 sm:px-6 py-10">
      <SEO title="Reset password" noindex />
      <div className="w-full max-w-md space-y-6">
        <div className="text-center">
          <div className="inline-flex items-center justify-center w-16 h-16 rounded-2xl overflow-hidden border border-white/15 bg-card mb-4 shadow-float">
            <img src="/pulseplay-logo-256.jpg" alt="PulsePlay" className="w-full h-full object-cover object-center" />
          </div>
          <h1 className="font-orbitron text-2xl font-bold mb-1">Choose a new password</h1>
        </div>

        <div className="gaming-card p-6">
          {phase === 'checking' && (
            <div role="status" className="flex justify-center py-6"><Loader2 className="w-6 h-6 animate-spin text-cyan-400" /></div>
          )}
          {phase === 'invalid' && (
            <div className="text-center space-y-4">
              <AlertCircle className="w-8 h-8 text-red-400 mx-auto" />
              <p className="text-sm text-white/80">This reset link is invalid or has expired.</p>
              <Button asChild className="w-full bg-primary text-white">
                <Link to="/forgot-password">Request a new link</Link>
              </Button>
            </div>
          )}
          {phase === 'ready' && (
            <form onSubmit={submit} className="space-y-4" noValidate>
              {error && (
                <div role="alert" className="flex items-start gap-2 p-3 rounded-xl bg-red-500/10 border border-red-500/20 text-red-400 text-sm">
                  <AlertCircle className="w-4 h-4 flex-shrink-0 mt-0.5" /><span>{userMessage(error)}</span>
                </div>
              )}
              {([['rp-pw', 'New password', password, setPassword], ['rp-cf', 'Confirm password', confirm, setConfirm]] as const).map(([id, label, val, set]) => (
                <div key={id} className="space-y-1.5">
                  <label htmlFor={id} className="text-xs text-muted-foreground font-medium uppercase tracking-wider">{label}</label>
                  <div className="relative">
                    <Lock className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-muted-foreground" />
                    <Input id={id} type="password" value={val} autoComplete="new-password"
                      onChange={e => set(e.target.value)} className="pl-10" />
                  </div>
                </div>
              ))}
              <Button type="submit" disabled={loading} className="w-full bg-primary text-white h-10">
                {loading ? <><Loader2 className="w-4 h-4 animate-spin mr-2" />Saving…</> : 'Update password'}
              </Button>
            </form>
          )}
        </div>
      </div>
    </div>
  );
}
