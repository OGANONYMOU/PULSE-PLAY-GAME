import React, { useState } from 'react';
import { Link } from 'react-router-dom';
import { Mail, Loader2, CheckCircle, AlertCircle } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { useAuth } from '@/contexts/AuthContext';
import { SEO } from '@/components/SEO';
import { emailSchema } from '@/lib/validation';
import { userMessage } from '@/lib/userMessage';


export function ForgotPassword(): React.ReactElement {
  const { resetPassword } = useAuth();
  const [email, setEmail] = useState('');
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);
  const [sent, setSent] = useState(false);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    if (!emailSchema.safeParse(email).success) { setError('Enter a valid email address.'); return; }
    setLoading(true);
    const { error: err } = await resetPassword(email.trim());
    setLoading(false);
    // Don't reveal whether the address has an account; only surface rate-limit/server errors.
    if (err && /rate|limit|too many/i.test(err.message)) {
      setError('Too many attempts. Please wait a few minutes and try again.');
      return;
    }
    setSent(true);
  };

  return (
    <div className="min-h-screen flex items-center justify-center px-4 sm:px-6 py-10">
      <SEO title="Forgot password" noindex />
      <div className="w-full max-w-md space-y-6">
        <div className="text-center">
          <div className="inline-flex items-center justify-center w-16 h-16 rounded-2xl overflow-hidden border border-white/15 bg-card mb-4 shadow-float">
            <img src="/pulseplay-logo-256.jpg" alt="PulsePlay" className="w-full h-full object-cover object-center" />
          </div>
          <h1 className="font-orbitron text-2xl font-bold mb-1">Reset your password</h1>
          <p className="text-muted-foreground text-sm">We'll email you a link to choose a new one.</p>
        </div>

        <div className="gaming-card p-6 space-y-4">
          {sent ? (
            <div role="status" className="text-center space-y-3">
              <CheckCircle className="w-8 h-8 text-green-400 mx-auto" />
              <p className="text-sm text-white/80">
                If an account exists for <strong className="text-white">{email}</strong>, a reset link is on its way.
                The link expires after a short time.
              </p>
              <Button asChild variant="outline" className="w-full"><Link to="/signin">Back to sign in</Link></Button>
            </div>
          ) : (
            <form onSubmit={submit} className="space-y-4" noValidate>
              {error && (
                <div role="alert" className="flex items-start gap-2 p-3 rounded-xl bg-red-500/10 border border-red-500/20 text-red-400 text-sm">
                  <AlertCircle className="w-4 h-4 flex-shrink-0 mt-0.5" /><span>{userMessage(error)}</span>
                </div>
              )}
              <div className="space-y-1.5">
                <label htmlFor="fp-email" className="text-xs text-muted-foreground font-medium uppercase tracking-wider">Email</label>
                <div className="relative">
                  <Mail className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-muted-foreground" />
                  <Input id="fp-email" type="email" value={email} placeholder="you@example.com" autoComplete="email"
                    onChange={e => setEmail(e.target.value)} className="pl-10" />
                </div>
              </div>
              <Button type="submit" disabled={loading} className="w-full bg-primary text-white h-10">
                {loading ? <><Loader2 className="w-4 h-4 animate-spin mr-2" />Sending…</> : 'Send reset link'}
              </Button>
              <p className="text-center text-sm text-muted-foreground">
                <Link to="/signin" className="text-cyan-400 hover:text-cyan-300">Back to sign in</Link>
              </p>
            </form>
          )}
        </div>
      </div>
    </div>
  );
}
