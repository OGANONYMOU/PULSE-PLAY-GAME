import { describe, it, expect, vi, beforeEach } from 'vitest';

async function load(endpoint?: string) {
  vi.resetModules();
  vi.stubEnv('VITE_ERROR_ENDPOINT', endpoint ?? '');
  const beacon = vi.fn(() => true);
  // @ts-expect-error minimal browser globals for the node test environment
  globalThis.window = { location: { pathname: '/tournaments/1' }, addEventListener: vi.fn() };
  // @ts-expect-error see above
  globalThis.navigator = { sendBeacon: beacon };
  vi.spyOn(console, 'error').mockImplementation(() => {});
  const mod = await import('./errorReporting');
  return { ...mod, beacon };
}

beforeEach(() => vi.restoreAllMocks());

describe('reportError', () => {
  it('always logs and returns a reference id', async () => {
    const { reportError, beacon } = await load();
    expect(reportError(new Error('boom'))).toMatch(/^[a-z0-9]+$/);
    expect(console.error).toHaveBeenCalled();
    expect(beacon).not.toHaveBeenCalled(); // no endpoint configured
  });

  it('sends a beacon when an endpoint is set, and de-duplicates identical errors', async () => {
    const { reportError, beacon } = await load('https://errors.example/report');
    const make = () => { try { throw new Error('same failure'); } catch (e) { return e; } };
    reportError(make()); reportError(make());
    expect(beacon).toHaveBeenCalledTimes(1);
  });

  it('is rate-limited per session', async () => {
    const { reportError, beacon } = await load('https://errors.example/report');
    for (let i = 0; i < 25; i++) reportError(new Error(`distinct ${i}`));
    expect(beacon.mock.calls.length).toBeLessThanOrEqual(10);
  });

  it('never throws, even if the beacon does', async () => {
    const { reportError, beacon } = await load('https://errors.example/report');
    beacon.mockImplementation(() => { throw new Error('network down'); });
    expect(() => reportError(new Error('x'))).not.toThrow();
  });

  it('accepts non-Error values', async () => {
    const { reportError } = await load();
    expect(() => reportError('a string')).not.toThrow();
    expect(() => reportError(undefined)).not.toThrow();
  });
});
