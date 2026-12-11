import { randomBytes, randomUUID } from 'crypto';
import { Router, type Request, type Response } from 'express';
import { RegisterRequestSchema, LoginRequestSchema } from '../contracts/authContract.js';
import { hashPassword, verifyPassword } from '../auth/passwordHash.js';
import { signToken } from '../auth/jwtSigner.js';
import { createUser, findUserByEmail } from '../userStore.js';
import {
  createRefreshToken,
  consumeRefreshToken,
  revokeAllRefreshTokensForUser,
  REFRESH_TOKEN_TTL_MS,
} from '../auth/refreshTokenStore.js';
import { consumeDemoQuota } from '../auth/demoRateLimit.js';
import { getLogger } from '../logger.js';

const router = Router();

export const ACCESS_TOKEN_TTL = 900; // 15 minutes — short-lived, industry standard

// ---------------------------------------------------------------------------
// Cookie helpers
// ---------------------------------------------------------------------------

const COOKIE_NAME = 'refresh_token';
const COOKIE_PATH = '/api/v1/auth';

function setRefreshCookie(res: Response, token: string): void {
  res.cookie(COOKIE_NAME, token, {
    httpOnly: true,
    secure: process.env.NODE_ENV === 'production',
    sameSite: 'lax',
    path: COOKIE_PATH,
    maxAge: REFRESH_TOKEN_TTL_MS,
  });
}

function clearRefreshCookie(res: Response): void {
  res.clearCookie(COOKIE_NAME, {
    httpOnly: true,
    secure: process.env.NODE_ENV === 'production',
    sameSite: 'lax',
    path: COOKIE_PATH,
  });
}

/** Set the refresh cookie and send the access-token response. */
async function issueTokens(res: Response, userId: string, status = 200): Promise<void> {
  setRefreshCookie(res, await createRefreshToken(userId));
  res.status(status).json({
    access_token: signToken(userId, ACCESS_TOKEN_TTL),
    token_type: 'Bearer',
    expires_in: ACCESS_TOKEN_TTL,
  });
}

/** Parse a single named cookie from the raw header without a middleware dep. */
function getRefreshCookie(req: Request): string | undefined {
  const header = req.headers.cookie ?? '';
  for (const part of header.split(';')) {
    const eqIdx = part.indexOf('=');
    if (eqIdx < 0) continue;
    if (part.slice(0, eqIdx).trim() === COOKIE_NAME) {
      return part.slice(eqIdx + 1).trim();
    }
  }
  return undefined;
}

// ---------------------------------------------------------------------------
// Routes
// ---------------------------------------------------------------------------

router.post('/register', async (req, res) => {
  const log = getLogger();
  const ip = req.ip;
  const userAgent = req.headers['user-agent'];

  const parsed = RegisterRequestSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Invalid request', code: 'invalid_body' });
    return;
  }

  const { email, password } = parsed.data;
  const passwordHash = await hashPassword(password);

  let user;
  try {
    user = await createUser(email, passwordHash);
  } catch {
    log.warn({ email, ip, userAgent }, 'auth_register_email_taken');
    res.status(409).json({ error: 'Email already registered', code: 'email_taken' });
    return;
  }

  log.info({ userId: user.id, email, ip }, 'auth_register');

  await issueTokens(res, user.id, 201);
});

router.post('/login', async (req, res) => {
  const log = getLogger();
  const ip = req.ip;
  const userAgent = req.headers['user-agent'];

  const parsed = LoginRequestSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Invalid request', code: 'invalid_body' });
    return;
  }

  const { email, password } = parsed.data;
  const user = await findUserByEmail(email);

  if (!user || !(await verifyPassword(password, user.passwordHash))) {
    log.warn({ email, ip, userAgent }, 'auth_login_failed');
    res.status(401).json({ error: 'Invalid credentials', code: 'invalid_credentials' });
    return;
  }

  log.info({ userId: user.id, email, ip, userAgent }, 'auth_login');

  await issueTokens(res, user.id);
});

/** One-click demo login: creates a fresh throwaway player. */
router.post('/demo', async (req, res, next) => {
  const log = getLogger();
  const ip = req.ip;
  const userAgent = req.headers['user-agent'];

  if (!consumeDemoQuota(ip ?? 'unknown')) {
    log.warn({ ip, userAgent }, 'auth_demo_rate_limited');
    res
      .status(429)
      .json({ error: 'Too many demo sessions, try again later', code: 'rate_limited' });
    return;
  }

  try {
    const email = `demo-${randomUUID()}@demo.slotsone.local`;
    const passwordHash = await hashPassword(randomBytes(24).toString('base64url'));
    const user = await createUser(email, passwordHash);

    log.info({ userId: user.id, email, ip, userAgent }, 'auth_demo');

    await issueTokens(res, user.id, 201);
  } catch (err) {
    next(err);
  }
});

router.post('/refresh', async (req, res) => {
  const log = getLogger();
  const ip = req.ip;

  const incoming = getRefreshCookie(req);
  if (!incoming) {
    res.status(401).json({ error: 'No refresh token', code: 'missing_refresh_token' });
    return;
  }

  const userId = await consumeRefreshToken(incoming);
  if (!userId) {
    log.warn({ ip }, 'auth_refresh_invalid_token');
    clearRefreshCookie(res);
    res
      .status(401)
      .json({ error: 'Invalid or expired refresh token', code: 'invalid_refresh_token' });
    return;
  }

  log.info({ userId, ip }, 'auth_refresh');

  await issueTokens(res, userId);
});

router.post('/logout', async (req, res) => {
  const log = getLogger();
  const ip = req.ip;

  const incoming = getRefreshCookie(req);
  if (incoming) {
    const userId = await consumeRefreshToken(incoming);
    if (userId) {
      await revokeAllRefreshTokensForUser(userId);
      log.info({ userId, ip }, 'auth_logout');
    }
  }
  clearRefreshCookie(res);
  res.status(204).send();
});

export default router;
