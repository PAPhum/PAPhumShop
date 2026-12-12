import { describe, it, expect } from 'vitest';
import { checkRateLimit, getClientIp } from '../../src/lib/rate-limit';

function makeRequest(headers: Record<string, string>): Request {
  return new Request('https://example.test/api/track', { headers });
}

describe('getClientIp', () => {
  it('prefers x-real-ip set by the proxy', () => {
    expect(
      getClientIp(
        makeRequest({ 'x-real-ip': '203.0.113.9', 'x-forwarded-for': '1.2.3.4' })
      )
    ).toBe('203.0.113.9');
  });

  it('takes the right-most forwarded hop, not the spoofable left-most one', () => {
    expect(
      getClientIp(makeRequest({ 'x-forwarded-for': '1.2.3.4, 198.51.100.7, 203.0.113.5' }))
    ).toBe('203.0.113.5');
  });

  it('ignores garbage values and falls back to unknown', () => {
    expect(getClientIp(makeRequest({ 'x-forwarded-for': '<script>alert(1)</script>' }))).toBe(
      'unknown'
    );
    expect(getClientIp(makeRequest({}))).toBe('unknown');
  });
});

describe('checkRateLimit', () => {
  it('blocks once the limit is reached and reports retryAfter', () => {
    const key = `test-${Math.random()}`;
    expect(checkRateLimit(key, 2, 60_000).ok).toBe(true);
    expect(checkRateLimit(key, 2, 60_000).ok).toBe(true);
    const blocked = checkRateLimit(key, 2, 60_000);
    expect(blocked.ok).toBe(false);
    expect(blocked.retryAfter).toBeGreaterThan(0);
  });
});
