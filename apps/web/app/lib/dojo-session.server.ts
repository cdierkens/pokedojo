const COOKIE_NAME = 'pokedojo-session';
const ONE_YEAR_SECONDS = 60 * 60 * 24 * 365;
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export interface DojoSession {
  cookieHeader: string;
  sessionId: string;
}

export function getOrCreateDojoSession(request: Request): DojoSession {
  const cookieHeaderIn = request.headers.get('cookie') ?? '';
  const match = new RegExp(`(?:^|;\\s*)${COOKIE_NAME}=([^;]+)`).exec(cookieHeaderIn);
  const existing = match?.[1];
  const sessionId = existing && UUID_RE.test(existing) ? existing : crypto.randomUUID();
  const secure = process.env.NODE_ENV === 'production' ? '; Secure' : '';
  const cookieHeader = `${COOKIE_NAME}=${sessionId}; Path=/; Max-Age=${ONE_YEAR_SECONDS}; SameSite=Lax; HttpOnly${secure}`;
  return { cookieHeader, sessionId };
}
