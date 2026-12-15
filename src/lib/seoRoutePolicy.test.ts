import { describe, it, expect } from 'vitest';
import { getRobotsDirective, isIndexablePath } from './seoRoutePolicy';

describe('seoRoutePolicy', () => {
  it('marks public entity pages as indexable', () => {
    expect(getRobotsDirective('/')).toBe('index, follow');
    expect(getRobotsDirective('/tournaments/abc-123')).toBe('index, follow');
    expect(getRobotsDirective('/match/match-456')).toBe('index, follow');
    expect(getRobotsDirective('/space/lagos-esports')).toBe('index, follow');
    expect(getRobotsDirective('/shop')).toBe('index, follow');
    expect(getRobotsDirective('/profile/proplayer')).toBe('index, follow');
  });

  it('blocks private rooms, wallet, admin, and token invites with noindex, nofollow', () => {
    expect(getRobotsDirective('/match-room/123')).toBe('noindex, nofollow');
    expect(getRobotsDirective('/team-invite/VIPERS-2026')).toBe('noindex, nofollow');
    expect(getRobotsDirective('/wallet')).toBe('noindex, nofollow');
    expect(getRobotsDirective('/admin/shop')).toBe('noindex, nofollow');
    expect(getRobotsDirective('/profile')).toBe('noindex, nofollow');
    expect(isIndexablePath('/match-room/123')).toBe(false);
  });

  it('marks OBS cast overlays and embeds as noindex, follow', () => {
    expect(getRobotsDirective('/cast/match/123')).toBe('noindex, follow');
    expect(getRobotsDirective('/embed/bracket/123')).toBe('noindex, follow');
  });
});
