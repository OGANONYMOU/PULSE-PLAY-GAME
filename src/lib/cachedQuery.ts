// Tiny in-memory TTL cache for identical, public, read-mostly queries (e.g. dropdown lists).
// shortcut: per-tab and time-based only, no cross-tab sync or background refresh; upgrade to react-query if more screens need it.
const store = new Map<string, { at: number; res: Promise<unknown> }>();

export function cachedQuery<R extends { error: unknown }>(key: string, run: () => PromiseLike<R>, ttlMs = 60_000): Promise<R> {
  const hit = store.get(key);
  if (hit && Date.now() - hit.at < ttlMs) return hit.res as Promise<R>;
  const res = Promise.resolve(run()).then(
    (r) => { if (r.error) store.delete(key); return r; },   // never cache a failure
    (e) => { store.delete(key); throw e; },
  );
  store.set(key, { at: Date.now(), res });
  return res;
}

export function invalidateQueries(prefix: string): void {
  for (const k of [...store.keys()]) if (k.startsWith(prefix)) store.delete(k);
}
