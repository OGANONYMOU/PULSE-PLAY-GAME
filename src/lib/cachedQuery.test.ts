import { describe, it, expect, vi } from 'vitest';
import { cachedQuery, invalidateQueries } from './cachedQuery';

const ok = (n: number) => async () => ({ data: n, error: null });

describe('cachedQuery', () => {
  it('runs the query once while fresh, shares in-flight calls', async () => {
    const run = vi.fn(ok(1));
    const [a, b] = await Promise.all([cachedQuery('t:a', run), cachedQuery('t:a', run)]);
    await cachedQuery('t:a', run);
    expect(run).toHaveBeenCalledTimes(1);
    expect(a).toBe(b);
  });
  it('refetches after the ttl', async () => {
    const run = vi.fn(ok(1));
    await cachedQuery('t:ttl', run, 0);
    await cachedQuery('t:ttl', run, 0);
    expect(run).toHaveBeenCalledTimes(2);
  });
  it('does not cache errors or rejections', async () => {
    const bad = vi.fn(async () => ({ data: null, error: new Error('x') }));
    await cachedQuery('t:err', bad); await cachedQuery('t:err', bad);
    expect(bad).toHaveBeenCalledTimes(2);
    const boom = vi.fn(async () => { throw new Error('net'); });
    await expect(cachedQuery('t:rej', boom)).rejects.toThrow('net');
    await expect(cachedQuery('t:rej', boom)).rejects.toThrow('net');
    expect(boom).toHaveBeenCalledTimes(2);
  });
  it('invalidates by prefix', async () => {
    const run = vi.fn(ok(1));
    await cachedQuery('inv:x', run); invalidateQueries('inv:'); await cachedQuery('inv:x', run);
    expect(run).toHaveBeenCalledTimes(2);
  });
});
