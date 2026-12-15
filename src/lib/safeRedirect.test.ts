import { describe, it, expect, beforeAll } from 'vitest';
import { safeRedirect } from './safeRedirect';

beforeAll(() => {
  // @ts-expect-error minimal window for a node test environment
  globalThis.window = { location: { origin: 'https://pulseplay.test' } };
});

describe('safeRedirect', () => {
  it('allows same-origin relative paths, keeping query and hash', () => {
    expect(safeRedirect('/wallet')).toBe('/wallet');
    expect(safeRedirect('/tournaments/abc?tab=bracket#top')).toBe('/tournaments/abc?tab=bracket#top');
  });
  it('falls back for empty input', () => {
    expect(safeRedirect(null)).toBe('/');
    expect(safeRedirect(undefined, '/home')).toBe('/home');
    expect(safeRedirect('')).toBe('/');
  });
  it.each([
    'https://evil.com', 'http://evil.com/x', '//evil.com', '///evil.com',
    '/\\evil.com', 'javascript:alert(1)', 'evil.com', '\\\\evil.com',
  ])('blocks open-redirect attempt %s', (bad) => {
    expect(safeRedirect(bad)).toBe('/');
  });
});
