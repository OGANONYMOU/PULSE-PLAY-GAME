import { describe, it, expect } from 'vitest';
import { escapeLike, containsPattern, orContains } from './postgrestSearch';

describe('escapeLike', () => {
  it('escapes LIKE wildcards and backslashes', () => {
    expect(escapeLike('50%_off\\')).toBe('50\\%\\_off\\\\');
  });
  it('leaves ordinary text alone', () => {
    expect(escapeLike('alice')).toBe('alice');
  });
});

describe('containsPattern', () => {
  it('wraps and trims', () => expect(containsPattern('  bob ')).toBe('%bob%'));
});

describe('orContains', () => {
  it('quotes the value so PostgREST syntax in input cannot add clauses', () => {
    const out = orContains(['username', 'email'], 'x%,role.eq.ADMIN');
    // exactly two clauses (one per column) — the injected ",role.eq.ADMIN" stays inside the quotes
    expect(out).toBe('username.ilike."%x\\\\%,role.eq.ADMIN%",email.ilike."%x\\\\%,role.eq.ADMIN%"');
    const top = out.split(/,(?=[a-z_]+\.ilike\.")/);
    expect(top).toHaveLength(2);
  });
  it('escapes double quotes', () => {
    expect(orContains(['a'], 'say "hi"')).toBe('a.ilike."%say \\"hi\\"%"');
  });
});
