import React, { useEffect, useState, useCallback } from 'react';
import { Webhook, Plus, Trash2, Loader2, ShieldCheck, Copy } from 'lucide-react';
import { toast } from 'sonner';
import { supabase } from '@/lib/supabase';
import { useAuth } from '@/contexts/AuthContext';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { isSafeWebhookUrl } from '@/lib/webhooks/outboxDispatcher';

interface WebhookRow {
  id: string;
  organizer_id: string;
  target_url: string;
  channel_type: 'webhook' | 'discord';
  events: string[];
  signing_secret: string;
  is_active: boolean;
  created_at: string;
}

interface OrgOption {
  id: string;
  name: string | null;
}

export function AdminWebhooks(): React.ReactElement {
  const { user, profile } = useAuth();
  const isFullAdmin = profile?.role === 'ADMIN' || profile?.role === 'SUPER_ADMIN';
  const [hooks, setHooks] = useState<WebhookRow[]>([]);
  const [orgs, setOrgs] = useState<OrgOption[]>([]);
  const [loading, setLoading] = useState(true);

  const [orgId, setOrgId] = useState('');
  const [targetUrl, setTargetUrl] = useState('');
  const [channelType, setChannelType] = useState<'webhook' | 'discord'>('discord');
  const [saving, setSaving] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const [{ data: hookRows }, { data: orgRows }] = await Promise.all([
        // eslint-disable-next-line @typescript-eslint/no-explicit-any
        (supabase as any)
          .from('organizer_webhooks')
          .select('id, organizer_id, target_url, channel_type, events, signing_secret, is_active, created_at')
          .order('created_at', { ascending: false }),
        // eslint-disable-next-line @typescript-eslint/no-explicit-any
        (supabase as any)
          .from('organizers')
          .select('id, name')
          .limit(30),
      ]);
      setHooks((hookRows as WebhookRow[]) ?? []);
      const orgList = (orgRows as OrgOption[]) ?? [];
      setOrgs(orgList);
      if (!orgId && orgList.length > 0) setOrgId(orgList[0].id);
    } finally {
      setLoading(false);
    }
  }, [orgId]);

  useEffect(() => {
    if (isFullAdmin) load();
  }, [isFullAdmin, load]);

  if (!isFullAdmin) {
    return (
      <div className="p-8 text-center text-sm text-white/60">
        Access Restricted — Organizer Webhooks require Admin or Super Admin access.
      </div>
    );
  }

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!user?.id || !orgId) return;
    const urlCheck = isSafeWebhookUrl(targetUrl);
    if (!urlCheck.safe) {
      toast.error(urlCheck.reason ?? 'Unsafe webhook URL');
      return;
    }

    setSaving(true);
    try {
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const { error } = await (supabase as any).from('organizer_webhooks').insert({
        organizer_id: orgId,
        target_url: targetUrl.trim(),
        channel_type: channelType,
        created_by: user.id,
      });
      if (error) throw error;
      toast.success('Webhook endpoint registered!');
      setTargetUrl('');
      await load();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Failed to create webhook');
    } finally {
      setSaving(false);
    }
  };

  const handleDelete = async (id: string) => {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const { error } = await (supabase as any).from('organizer_webhooks').delete().eq('id', id);
    if (error) toast.error(error.message);
    else {
      toast.success('Webhook removed.');
      await load();
    }
  };

  return (
    <div className="space-y-6">
      <div>
        <h1 className="font-orbitron text-2xl font-bold text-white flex items-center gap-2">
          <Webhook className="w-6 h-6 text-cyan-400" /> Organizer Webhooks &amp; Discord Bot
        </h1>
        <p className="text-sm text-white/60 mt-1">
          Subscribe external HTTPS endpoints or Discord channels to PulsePlay outbox events (
          <code className="text-cyan-300 text-xs">match.settled</code>,{' '}
          <code className="text-cyan-300 text-xs">tournament.started</code>,{' '}
          <code className="text-cyan-300 text-xs">dispute.opened</code>).
        </p>
      </div>

      <form onSubmit={handleCreate} className="rounded-2xl border border-border bg-white/[0.03] p-5 space-y-4">
        <div className="grid grid-cols-1 md:grid-cols-4 gap-3">
          <select
            aria-label="Select organizer"
            value={orgId}
            onChange={(e) => setOrgId(e.target.value)}
            className="h-10 rounded-lg bg-black/50 border border-border px-3 text-xs text-white"
            required
          >
            {orgs.length === 0 ? (
              <option value="">No organizers yet</option>
            ) : (
              orgs.map((o) => (
                <option key={o.id} value={o.id}>
                  {o.name || o.id.slice(0, 8)}
                </option>
              ))
            )}
          </select>

          <select
            aria-label="Webhook channel type"
            value={channelType}
            onChange={(e) => setChannelType(e.target.value as 'webhook' | 'discord')}
            className="h-10 rounded-lg bg-black/50 border border-border px-3 text-xs text-white"
          >
            <option value="discord">Discord Webhook</option>
            <option value="webhook">Signed HTTPS Webhook</option>
          </select>

          <Input
            value={targetUrl}
            onChange={(e) => setTargetUrl(e.target.value)}
            placeholder="https://discord.com/api/webhooks/..."
            required
            className="md:col-span-2 bg-black/50 border-border text-white text-xs"
          />
        </div>

        <div className="flex items-center justify-between gap-2">
          <span className="text-[11px] text-emerald-300/80 flex items-center gap-1.5">
            <ShieldCheck className="w-3.5 h-3.5" /> SSRF-protected (public HTTPS only, HMAC-SHA256 signed)
          </span>
          <Button type="submit" size="sm" disabled={saving || !orgId} className="bg-cyan-500 hover:bg-cyan-400 text-black font-bold">
            {saving ? <Loader2 className="w-4 h-4 animate-spin" /> : <><Plus className="w-4 h-4 mr-1" /> Add Endpoint</>}
          </Button>
        </div>
      </form>

      {loading ? (
        <div className="h-24 rounded-2xl bg-white/5 animate-pulse" />
      ) : hooks.length === 0 ? (
        <div className="rounded-2xl border border-border bg-white/5 p-8 text-center text-sm text-white/60">
          No organizer webhooks configured yet.
        </div>
      ) : (
        <div className="space-y-3">
          {hooks.map((h) => (
            <div key={h.id} className="rounded-2xl border border-border bg-white/[0.03] p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div className="space-y-1 min-w-0">
                <div className="flex items-center gap-2">
                  <span className="px-2 py-0.5 rounded-full text-[10px] font-bold uppercase bg-cyan-500/20 text-cyan-300">
                    {h.channel_type}
                  </span>
                  <span className="text-xs font-mono text-white truncate">{h.target_url}</span>
                </div>
                <p className="text-[11px] text-white/55">
                  Events: {h.events.join(', ')}
                </p>
              </div>
              <div className="flex items-center gap-2 shrink-0">
                <Button
                  size="sm"
                  variant="outline"
                  onClick={() => {
                    navigator.clipboard.writeText(h.signing_secret);
                    toast.success('HMAC signing secret copied!');
                  }}
                  className="text-xs border-white/15"
                >
                  <Copy className="w-3.5 h-3.5 mr-1" /> Secret
                </Button>
                <Button
                  size="icon"
                  variant="ghost"
                  aria-label="Delete webhook"
                  onClick={() => handleDelete(h.id)}
                  className="text-rose-400 hover:bg-rose-500/10"
                >
                  <Trash2 className="w-4 h-4" />
                </Button>
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
