import { Router } from 'express';
import { createHash, randomBytes } from 'node:crypto';
import {
  GOOGLE_CLIENT_ID,
  GOOGLE_CONFIGURED,
  DUMMY_ENABLED,
  COOKIE,
  OAUTH_COOKIE,
  google,
  googleRedirectUri,
  sha256,
  parseCookies,
  clearSessionCookie,
  userFromRequest,
  startSession,
  setOAuthCookie,
  clearOAuthCookie,
  NEXT_COOKIE,
  setNextCookie,
  clearNextCookie,
  safeNextPath
} from '../auth.mjs';
function loginError(res, code, next = '/') {
  const params = new URLSearchParams({ error: code });
  if (next && next !== '/') params.set('next', next);
  res.redirect(`/login?${params}`);
}

export function authRouter(pool) {
  const r = Router();

  r.get('/config', (_req, res) => {
    res.json({ google: GOOGLE_CONFIGURED, dummy: DUMMY_ENABLED });
  });

  /** Starts Google OAuth authorization-code flow with redirect + PKCE. */
  r.get('/google/start', (req, res, next) => {
    try {
      if (!GOOGLE_CONFIGURED) return res.status(503).type('text/plain').send('Login Google belum dikonfigurasi.');
      const destination = safeNextPath(req.query.next);
      if (destination !== '/') setNextCookie(req, res, destination);
      else clearNextCookie(req, res);
      const state = randomBytes(24).toString('base64url');
      const codeVerifier = randomBytes(32).toString('base64url');
      const codeChallenge = createHash('sha256').update(codeVerifier).digest('base64url');
      setOAuthCookie(req, res, `${state}.${codeVerifier}`);
      res.redirect(
        google.generateAuthUrl({
          access_type: 'online',
          scope: ['openid', 'email', 'profile'],
          state,
          redirect_uri: googleRedirectUri(req),
          prompt: 'select_account',
          code_challenge: codeChallenge,
          code_challenge_method: 'S256'
        })
      );
    } catch (e) {
      next(e);
    }
  });

  /**
   * Local dummy sign-in, only while no Google OAuth credentials are configured.
   * Lets development and staging run without a Google client; disabled as soon
   * as either GOOGLE_CLIENT_ID or GOOGLE_CLIENT_SECRET is set.
   */
  r.post('/dummy', async (req, res, next) => {
    try {
      if (!DUMMY_ENABLED) return res.status(404).json({ error: 'not available' });
      const name = String(req.body?.name ?? '').trim().slice(0, 80) || 'Pengguna Uji';
      const email = `${name.toLowerCase().replace(/[^a-z0-9]+/g, '.') || 'uji'}@dummy.local`;
      const { rows } = await pool.query(
        `insert into users (google_sub, email, name) values ($1,$2,$3)
         on conflict (google_sub) do update set name = excluded.name, last_seen_at = now()
         returning id, email, name, picture`,
        [`dummy:${email}`, email, name]
      );
      await startSession(pool, req, res, rows[0]);
      res.json({ user: rows[0] });
    } catch (e) {
      next(e);
    }
  });

  r.get('/me', async (req, res, next) => {
    try {
      res.json({ user: await userFromRequest(pool, req) });
    } catch (e) {
      next(e);
    }
  });

  r.post('/logout', async (req, res, next) => {
    try {
      const token = parseCookies(req.headers.cookie)[COOKIE];
      if (token) await pool.query('delete from sessions where token_hash = $1', [sha256(token)]);
      clearSessionCookie(req, res);
      res.status(204).end();
    } catch (e) {
      next(e);
    }
  });

  return r;
}

/** Mounted at /auth so the callback path matches Google's Authorized redirect URI. */
export function authCallbackRouter(pool) {
  const r = Router();

  r.get('/google/callback', async (req, res) => {
    const next = safeNextPath(parseCookies(req.headers.cookie)[NEXT_COOKIE]);
    clearOAuthCookie(req, res);
    clearNextCookie(req, res);
    try {
      if (!GOOGLE_CONFIGURED) return loginError(res, 'google_config', next);

      const { error, code, state } = req.query;
      if (typeof error === 'string' && error) return loginError(res, 'google_denied', next);

      const cookie = parseCookies(req.headers.cookie)[OAUTH_COOKIE] ?? '';
      const [expectedState, codeVerifier] = cookie.split('.');
      if (
        typeof code !== 'string' ||
        !code ||
        typeof state !== 'string' ||
        !state ||
        !expectedState ||
        !codeVerifier ||
        state !== expectedState
      ) {
        return loginError(res, 'google_state', next);
      }

      const { tokens } = await google.getToken({
        code,
        codeVerifier,
        redirect_uri: googleRedirectUri(req)
      });
      if (!tokens.id_token) return loginError(res, 'google_failed', next);

      const ticket = await google.verifyIdToken({
        idToken: tokens.id_token,
        audience: GOOGLE_CLIENT_ID
      });
      const p = ticket.getPayload();
      if (!p?.sub || !p.email || p.email_verified === false) return loginError(res, 'google_failed', next);

      const { rows } = await pool.query(
        `insert into users (google_sub, email, name, picture) values ($1,$2,$3,$4)
         on conflict (google_sub) do update set
           email = excluded.email, name = excluded.name, picture = excluded.picture, last_seen_at = now()
         returning id, email, name, picture`,
        [p.sub, p.email, p.name ?? null, p.picture ?? null]
      );
      await startSession(pool, req, res, rows[0]);
      res.redirect(next);
    } catch (e) {
      const status = e?.response?.status;
      const reason = e?.response?.data?.error ?? e?.message ?? 'unknown';
      console.error(`Google callback failed (${status ?? 'error'}): ${reason}`);
      if (!res.headersSent) loginError(res, 'google_failed', next);
    }
  });

  return r;
}
