import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  SHARED_RATE_LIMIT_SUBJECT,
  clientRateLimitSubject,
  firstValidForwardedIp,
  hashRateLimitSubject,
} from '@/lib/rate-limit';

function headers(values: Record<string, string>) {
  return (name: string) => values[name.toLowerCase()] ?? null;
}

afterEach(() => {
  vi.unstubAllEnvs();
});

describe('forwarded-IP trust for the semantic limiter', () => {
  it('ignores a forged x-forwarded-for when proxy trust is off', () => {
    vi.stubEnv('VERCEL', '');
    vi.stubEnv('TRUST_PROXY_HEADERS', '');

    const first = clientRateLimitSubject(
      headers({ 'x-forwarded-for': '203.0.113.10' }),
    );
    const second = clientRateLimitSubject(
      headers({ 'x-forwarded-for': '198.51.100.22' }),
    );

    expect(first).toBe(SHARED_RATE_LIMIT_SUBJECT);
    expect(second).toBe(SHARED_RATE_LIMIT_SUBJECT);
    expect(first).toBe(second);
  });

  it('uses a validated forwarded IP only with explicit proxy trust', () => {
    vi.stubEnv('VERCEL', '');
    vi.stubEnv('TRUST_PROXY_HEADERS', '1');

    const subject = clientRateLimitSubject(
      headers({ 'x-forwarded-for': '203.0.113.10, 10.0.0.2' }),
    );
    expect(subject).toBe(hashRateLimitSubject('203.0.113.10'));
    expect(subject).not.toBe(SHARED_RATE_LIMIT_SUBJECT);
  });

  it('trusts the forwarded header on Vercel', () => {
    vi.stubEnv('VERCEL', '1');
    vi.stubEnv('TRUST_PROXY_HEADERS', '');

    expect(
      clientRateLimitSubject(headers({ 'x-forwarded-for': '2001:db8::1' })),
    ).toBe(hashRateLimitSubject('2001:db8::1'));
  });

  it('uses a validated x-real-ip as fallback when the proxy is trusted', () => {
    vi.stubEnv('VERCEL', '');
    vi.stubEnv('TRUST_PROXY_HEADERS', '1');

    expect(
      clientRateLimitSubject(headers({ 'x-real-ip': '198.51.100.5' })),
    ).toBe(hashRateLimitSubject('198.51.100.5'));
    expect(
      clientRateLimitSubject(headers({ 'x-real-ip': 'not-an-ip' })),
    ).toBe(SHARED_RATE_LIMIT_SUBJECT);
  });

  it('falls back to the shared subject for missing or malformed addresses', () => {
    vi.stubEnv('VERCEL', '');
    vi.stubEnv('TRUST_PROXY_HEADERS', '1');

    expect(clientRateLimitSubject(headers({}))).toBe(SHARED_RATE_LIMIT_SUBJECT);
    expect(
      clientRateLimitSubject(
        headers({ 'x-forwarded-for': 'not-an-ip, 203.0.113.10' }),
      ),
    ).toBe(SHARED_RATE_LIMIT_SUBJECT);
    expect(
      clientRateLimitSubject(
        headers({ 'x-forwarded-for': '203.0.113.10; DROP TABLE' }),
      ),
    ).toBe(SHARED_RATE_LIMIT_SUBJECT);
  });

  it('validates IPv4/IPv6 forms and rejects junk', () => {
    expect(firstValidForwardedIp('203.0.113.5')).toBe('203.0.113.5');
    expect(firstValidForwardedIp('203.0.113.5, 10.0.0.1')).toBe('203.0.113.5');
    expect(firstValidForwardedIp('[2001:db8::1]:443')).toBe('2001:db8::1');
    expect(firstValidForwardedIp('203.0.113.5:8080')).toBe('203.0.113.5');
    expect(firstValidForwardedIp('2001:db8::1')).toBe('2001:db8::1');
    expect(firstValidForwardedIp('')).toBeNull();
    expect(firstValidForwardedIp('999.1.1.1')).toBeNull();
    expect(firstValidForwardedIp('localhost')).toBeNull();
  });
});
