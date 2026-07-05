import { afterEach, describe, expect, it } from 'vitest';

import { getOrCreateDojoSession } from './dojo-session.server';

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function makeRequest(cookie?: string): Request {
  const headers = new Headers();
  if (cookie !== undefined) headers.set('cookie', cookie);
  return new Request('http://localhost/dojo', { headers });
}

describe('getOrCreateDojoSession', () => {
  const originalNodeEnv = process.env.NODE_ENV;
  afterEach(() => {
    process.env.NODE_ENV = originalNodeEnv;
  });

  it('generates a new UUID sessionId when no cookie is present', () => {
    const { cookieHeader, sessionId } = getOrCreateDojoSession(makeRequest());
    expect(sessionId).toMatch(UUID_RE);
    expect(cookieHeader).toContain(`pokedojo-session=${sessionId}`);
    expect(cookieHeader).toContain('Max-Age=31536000');
    expect(cookieHeader).toContain('Path=/');
    expect(cookieHeader).toContain('SameSite=Lax');
    expect(cookieHeader).toContain('HttpOnly');
  });

  it('reuses an existing valid session cookie', () => {
    const existing = '12345678-1234-1234-1234-123456789abc';
    const { cookieHeader, sessionId } = getOrCreateDojoSession(
      makeRequest(`pokedojo-session=${existing}; other=abc`),
    );
    expect(sessionId).toBe(existing);
    expect(cookieHeader).toContain(`pokedojo-session=${existing}`);
  });

  it('generates a fresh UUID when existing cookie value is not a UUID', () => {
    const { sessionId } = getOrCreateDojoSession(
      makeRequest('pokedojo-session=not-a-uuid'),
    );
    expect(sessionId).toMatch(UUID_RE);
    expect(sessionId).not.toBe('not-a-uuid');
  });

  it('generates a fresh UUID when cookie header is malformed', () => {
    const { sessionId } = getOrCreateDojoSession(makeRequest('malformed cookie header'));
    expect(sessionId).toMatch(UUID_RE);
  });

  it('picks the correct cookie when multiple cookies are present', () => {
    const existing = 'aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee';
    const { sessionId } = getOrCreateDojoSession(
      makeRequest(`foo=bar; pokedojo-session=${existing}; baz=qux`),
    );
    expect(sessionId).toBe(existing);
  });

  it('omits Secure attribute outside production', () => {
    process.env.NODE_ENV = 'development';
    const { cookieHeader } = getOrCreateDojoSession(makeRequest());
    expect(cookieHeader).not.toContain('Secure');
  });

  it('includes Secure attribute in production', () => {
    process.env.NODE_ENV = 'production';
    const { cookieHeader } = getOrCreateDojoSession(makeRequest());
    expect(cookieHeader).toContain('Secure');
  });
});

