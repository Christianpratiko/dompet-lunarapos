import { createHash, randomBytes } from 'node:crypto';
import { OAuth2Client } from 'google-auth-library';

export const GOOGLE_CLIENT_ID = process.env.GOOGLE_CLIENT_ID;
const GOOGLE_CLIENT_SECRET = process.env.GOOGLE_CLIENT_SECRET;
export const GOOGLE_CONFIGURED = Boolean(GOOGLE_CLIENT_ID && GOOGLE_CLIENT_SECRET);
export const DUMMY_ENABLED = !GOOGLE_CLIENT_ID && !GOOGLE_CLIENT_SECRET;
export const COOKIE = 'dompet_session';
export const OAUTH_COOKIE = 'dompet_oauth';
export const NEXT_COOKIE = 'dompet_next';
const SESSION_DAYS = 30;
export const google = new OAuth2Client(GOOGLE_CLIENT_ID, GOOGLE_CLIENT_SECRET);

export const sha256 = (s) => createHash('sha256').update(s).digest('hex');

function decodeCookieValue(value) {
  try {
    return decodeURIComponent(value);
  } catch {
    // A malformed escape must not turn every request into a 500: fall back to the raw value.
    return value;
  }
}

export function parseCookies(header = '') {
  const out = {};
  for (const part of String(header ?? '').split(';')) {
    const eq = part.indexOf('=');
    if (eq < 0) continue;
    const key = part.slice(0, eq).trim();
    if (key) out[key] = decodeCookieValue(part.slice(eq + 1).trim());
  }
  return out;
}

/** Only allow same-origin relative paths as post-login destinations. */
export function safeNextPath(value) {
  const raw = typeof value === 'string' ? value : '';
  // Backslashes are normalised to slashes by browsers, so `/\evil.com` is an open redirect.
  if (!raw || !raw.startsWith('/') || raw.startsWith('//') || raw.includes('\\')) return '/';
  return raw;
}

function firstHeader(value) {
  if (!value) return '';
  const raw = Array.isArray(value) ? value[0] : String(value);
  return raw.split(',')[0].trim();
}

const HOST_RE = /^[A-Za-z0-9.-]+(?::\d{1,5})?$/;

/**
 * Public origin of this request, honoring proxy headers from Cloudflare Tunnel.
 * PUBLIC_ORIGIN pins it when set; otherwise forwarded headers are only accepted
 * in a syntactically valid host shape (they still drive invite links, so never
 * echo arbitrary header content back into a URL).
 */
export function requestOrigin(req) {
  if (process.env.PUBLIC_ORIGIN) return process.env.PUBLIC_ORIGIN.replace(/\/+$/, '');
  const proto = firstHeader(req.headers['x-forwarded-proto']) === 'https' ? 'https' : 'http';
  const rawHost = firstHeader(req.headers['x-forwarded-host']) || firstHeader(req.headers.host);
  const host = HOST_RE.test(rawHost) ? rawHost : `localhost:${process.env.PORT ?? 3000}`;
  return `${proto}://${host}`;
}

/** Must exactly match an Authorized redirect URI in the Google Cloud console. */
export function googleRedirectUri(req) {
  return process.env.GOOGLE_REDIRECT_URI || `${requestOrigin(req)}/auth/google/callback`;
}

/** Cookies are Secure automatically behind HTTPS (e.g. Cloudflare Tunnel). */
function isHttps(req) {
  return req.secure || firstHeader(req.headers['x-forwarded-proto']) === 'https';
}

function setSessionCookie(req, res, token) {
  const parts = [
    `${COOKIE}=${token}`,
    'Path=/',
    'HttpOnly',
    'SameSite=Lax',
    `Max-Age=${SESSION_DAYS * 24 * 3600}`
  ];
  if (process.env.COOKIE_SECURE === '1' || isHttps(req)) parts.push('Secure');
  res.append('Set-Cookie', parts.join('; '));
}

export function clearSessionCookie(req, res) {
  const parts = [`${COOKIE}=`, 'Path=/', 'HttpOnly', 'SameSite=Lax', 'Max-Age=0'];
  if (process.env.COOKIE_SECURE === '1' || isHttps(req)) parts.push('Secure');
  res.append('Set-Cookie', parts.join('; '));
}

/** Short-lived OAuth state + PKCE verifier for the redirect round trip. */
export function setOAuthCookie(req, res, value) {
  const parts = [`${OAUTH_COOKIE}=${value}`, 'Path=/', 'HttpOnly', 'SameSite=Lax', 'Max-Age=600'];
  if (process.env.COOKIE_SECURE === '1' || isHttps(req)) parts.push('Secure');
  res.append('Set-Cookie', parts.join('; '));
}

export function clearOAuthCookie(req, res) {
  const parts = [`${OAUTH_COOKIE}=`, 'Path=/', 'HttpOnly', 'SameSite=Lax', 'Max-Age=0'];
  if (process.env.COOKIE_SECURE === '1' || isHttps(req)) parts.push('Secure');
  res.append('Set-Cookie', parts.join('; '));
}

export function setNextCookie(req, res, value) {
  const parts = [`${NEXT_COOKIE}=${encodeURIComponent(value)}`, 'Path=/', 'HttpOnly', 'SameSite=Lax', 'Max-Age=600'];
  if (process.env.COOKIE_SECURE === '1' || isHttps(req)) parts.push('Secure');
  res.append('Set-Cookie', parts.join('; '));
}

export function clearNextCookie(req, res) {
  const parts = [`${NEXT_COOKIE}=`, 'Path=/', 'HttpOnly', 'SameSite=Lax', 'Max-Age=0'];
  if (process.env.COOKIE_SECURE === '1' || isHttps(req)) parts.push('Secure');
  res.append('Set-Cookie', parts.join('; '));
}

export async function userFromRequest(pool, req) {
  const token = parseCookies(req.headers.cookie)[COOKIE];
  if (!token) return null;
  const { rows } = await pool.query(
    `select u.id, u.email, u.name, u.picture
     from sessions s join users u on u.id = s.user_id
     where s.token_hash = $1 and s.valid_until > now()`,
    [sha256(token)]
  );
  return rows[0] ?? null;
}

/** Returns 401 and ends the response when there is no valid session. */
export function requireUser(pool) {
  return async (req, res, next) => {
    try {
      const user = await userFromRequest(pool, req);
      if (!user) return res.status(401).json({ error: 'unauthorized' });
      req.user = user;
      next();
    } catch (e) {
      next(e);
    }
  };
}

/** Shared session creation for both sign-in paths. */
export async function startSession(pool, req, res, user) {
  const token = randomBytes(32).toString('base64url');
  await pool.query(
    `insert into sessions (token_hash, user_id, valid_until)
     values ($1, $2, now() + interval '${SESSION_DAYS} days')`,
    [sha256(token), user.id]
  );
  setSessionCookie(req, res, token);
}
