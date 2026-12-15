import { describe, it, expect } from 'vitest';
import {
  isSafeWebhookUrl,
  signWebhookPayload,
  formatDiscordEmbed,
} from './outboxDispatcher';

describe('outboxDispatcher', () => {
  it('allows public HTTPS URLs and blocks HTTP / SSRF loopback & private ranges', () => {
    expect(isSafeWebhookUrl('https://discord.com/api/webhooks/123/abc').safe).toBe(true);
    expect(isSafeWebhookUrl('http://discord.com/api/webhooks/123/abc').safe).toBe(false);
    expect(isSafeWebhookUrl('https://localhost:8080/hook').safe).toBe(false);
    expect(isSafeWebhookUrl('https://127.0.0.1/hook').safe).toBe(false);
    expect(isSafeWebhookUrl('https://169.254.169.254/latest/meta-data').safe).toBe(false);
    expect(isSafeWebhookUrl('https://10.0.0.5/internal').safe).toBe(false);
  });

  it('produces deterministic 64-char hex HMAC-SHA256 webhook signatures', async () => {
    const sig1 = await signWebhookPayload('top-secret', '{"event":"match.settled"}');
    const sig2 = await signWebhookPayload('top-secret', '{"event":"match.settled"}');
    const sig3 = await signWebhookPayload('other-secret', '{"event":"match.settled"}');
    expect(sig1).toHaveLength(64);
    expect(sig1).toBe(sig2);
    expect(sig1).not.toBe(sig3);
  });

  it('formats Discord embed payloads cleanly for match.settled events', () => {
    const payload = formatDiscordEmbed({
      id: 'evt-1',
      event_type: 'match.settled',
      entity_id: 'match-99999999',
      payload: { winner: 'KolaFC', score: '3 - 1' },
      created_at: '2026-11-27T18:00:00Z',
    }) as { username: string; embeds: Array<{ title: string; fields: unknown[] }> };

    expect(payload.username).toBe('PulsePlay Bot');
    expect(payload.embeds[0].title).toContain('Settled');
    expect(payload.embeds[0].fields).toHaveLength(2);
  });
});
