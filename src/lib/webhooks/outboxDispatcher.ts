// ═══════════════════════════════════════════════════════════════════════════════
// PulsePlay — Outbox Event Webhook & Discord Dispatcher Helpers
// Enforces SSRF-safe HTTPS targets, HMAC-SHA256 signing, and Discord embeds.
// ═══════════════════════════════════════════════════════════════════════════════

export interface OutboxWebhookEvent {
  id: string;
  event_type: 'match.settled' | 'tournament.started' | 'dispute.opened' | string;
  entity_id: string;
  payload: Record<string, unknown>;
  created_at: string;
}

const BLOCKED_HOST_PATTERNS = [
  /^localhost$/i,
  /^127\./,
  /^10\./,
  /^192\.168\./,
  /^169\.254\./,
  /^172\.(1[6-9]|2\d|3[01])\./,
  /^0\.0\.0\.0$/,
  /^\[?::1\]?$/,
  /\.local$/i,
  /\.internal$/i,
];

/** Validates that a webhook URL is public HTTPS and does not target private/loopback hosts (SSRF guard). */
export function isSafeWebhookUrl(rawUrl: string): { safe: boolean; reason?: string } {
  try {
    const parsed = new URL(rawUrl.trim());
    if (parsed.protocol !== 'https:') {
      return { safe: false, reason: 'Webhook URL must use HTTPS' };
    }
    if (parsed.username || parsed.password) {
      return { safe: false, reason: 'Webhook URL must not contain embedded credentials' };
    }
    if (BLOCKED_HOST_PATTERNS.some((re) => re.test(parsed.hostname))) {
      return { safe: false, reason: 'Private or loopback hostnames are not permitted' };
    }
    return { safe: true };
  } catch {
    return { safe: false, reason: 'Invalid URL format' };
  }
}

/** Computes a hex HMAC-SHA256 signature (`X-PulsePlay-Signature`) using Web Crypto. */
export async function signWebhookPayload(secret: string, body: string): Promise<string> {
  const enc = new TextEncoder();
  const key = await crypto.subtle.importKey(
    'raw',
    enc.encode(secret),
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['sign']
  );
  const sig = await crypto.subtle.sign('HMAC', key, enc.encode(body));
  return Array.from(new Uint8Array(sig))
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
}

/** Formats an outbox event into a Discord Webhook Embed payload. */
export function formatDiscordEmbed(event: OutboxWebhookEvent): Record<string, unknown> {
  const colorByType: Record<string, number> = {
    'match.settled': 0x10b981,       // emerald
    'tournament.started': 0x06b6d4,  // cyan
    'dispute.opened': 0xf43f5e,      // rose
  };

  const titleByType: Record<string, string> = {
    'match.settled': '🏆 Match Result Verified & Settled',
    'tournament.started': '🔥 Tournament Kickoff!',
    'dispute.opened': '⚠️ Match Dispute Opened',
  };

  const fields = Object.entries(event.payload)
    .slice(0, 6)
    .map(([k, v]) => ({
      name: k.replace(/_/g, ' ').toUpperCase(),
      value: String(v ?? '—').slice(0, 200),
      inline: true,
    }));

  return {
    username: 'PulsePlay Bot',
    embeds: [
      {
        title: titleByType[event.event_type] ?? `PulsePlay Event: ${event.event_type}`,
        color: colorByType[event.event_type] ?? 0x3b82f6,
        fields,
        footer: { text: `PulsePlay Outbox · ${event.entity_id.slice(0, 8)}` },
        timestamp: event.created_at,
      },
    ],
  };
}
