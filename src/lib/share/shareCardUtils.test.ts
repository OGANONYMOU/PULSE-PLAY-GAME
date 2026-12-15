import { describe, it, expect } from 'vitest';
import { buildWhatsAppShareUrl, buildXShareUrl, type MatchCardSpec } from './shareCardUtils';

const SAMPLE: MatchCardSpec = {
  tournamentName: 'Lagos eFootball Cup',
  gameName: 'eFootball',
  roundLabel: 'Grand Final',
  player1Name: 'KolaFC',
  player2Name: 'AbujaStriker',
  scoreLabel: '3 - 1',
  winnerName: 'KolaFC',
  matchUrl: 'https://pulseplay.gg/match/m-123',
};

describe('shareCardUtils', () => {
  it('builds a WhatsApp deep link containing winner, score, and match URL', () => {
    const url = buildWhatsAppShareUrl(SAMPLE);
    expect(url.startsWith('https://wa.me/?text=')).toBe(true);
    const decoded = decodeURIComponent(url.split('?text=')[1]);
    expect(decoded).toContain('KolaFC');
    expect(decoded).toContain('3 - 1');
    expect(decoded).toContain('https://pulseplay.gg/match/m-123');
  });

  it('builds an X/Twitter intent link with score and URL', () => {
    const url = buildXShareUrl(SAMPLE);
    expect(url).toContain('twitter.com/intent/tweet');
    expect(url).toContain(encodeURIComponent(SAMPLE.matchUrl));
  });
});
