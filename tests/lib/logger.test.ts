import { describe, it, expect } from 'vitest';
import { sanitizeForLog, redactText } from '../../src/lib/logger';

describe('sanitizeForLog', () => {
  it('redacts sensitive keys at any nesting depth', () => {
    const result = sanitizeForLog({
      level: 'error',
      headers: { authorization: 'Bearer abc.def.ghi', cookie: 'sb=123' },
      nested: { deeper: { token: 'should-not-leak' } },
    }) as Record<string, unknown>;

    const json = JSON.stringify(result);
    expect(json).not.toContain('abc.def.ghi');
    expect(json).not.toContain('should-not-leak');
    expect(json).toContain('[redacted]');
  });

  it('redacts raw token strings inside arrays', () => {
    const result = sanitizeForLog({
      values: ['plain', 'eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiIxMjM0NTY3ODkwIn0.abcdefghijk'],
    });
    expect(JSON.stringify(result)).not.toContain('eyJhbGciOiJIUzI1NiJ9');
  });

  it('keeps ordinary fields intact', () => {
    const result = sanitizeForLog({ route: '/api/track', status: 500 });
    expect(result).toEqual({ route: '/api/track', status: 500 });
  });

  it('stops at a depth limit instead of recursing forever', () => {
    const deep = { a: { b: { c: { d: { e: { f: 'x' } } } } } };
    expect(() => JSON.stringify(sanitizeForLog(deep))).not.toThrow();
  });
});

describe('redactText', () => {
  it('removes bearer tokens and JWTs from free text', () => {
    expect(redactText('failed with Bearer sk_live_abcdefghijk')).not.toContain(
      'sk_live_abcdefghijk'
    );
    expect(
      redactText(
        'jwt eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiIxMjM0NTY3ODkwIn0.dozjgNryP4J3jVmNHl0w5N_XgL0n3I9PlFUP0THsR8U'
      )
    ).not.toContain('eyJhbGciOiJIUzI1NiJ9');
  });
});
