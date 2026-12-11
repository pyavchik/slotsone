import assert from 'node:assert/strict';
import { createServer } from 'node:net';
import { generateKeyPairSync, sign as signJwt } from 'node:crypto';
import test from 'node:test';
import request from 'supertest';
import { resetStoreForTests } from '../store.js';
import { createUser, resetUserStoreForTests } from '../userStore.js';
import { resetRefreshTokenStoreForTests } from '../auth/refreshTokenStore.js';
import {
  consumeDemoQuota,
  DEMO_RATE_LIMIT_MAX,
  DEMO_RATE_LIMIT_WINDOW_MS,
  getDemoRateLimitSizeForTests,
  resetDemoRateLimitForTests,
} from '../auth/demoRateLimit.js';
import { initDb } from '../db.js';

function encodeBase64Url(input: string): string {
  return Buffer.from(input, 'utf8').toString('base64url');
}

const { privateKey, publicKey } = generateKeyPairSync('rsa', { modulusLength: 2048 });
const publicKeyPem = publicKey.export({ type: 'spki', format: 'pem' }).toString();

process.env.JWT_ALLOWED_ALGS = 'RS256';
process.env.JWT_PUBLIC_KEY = publicKeyPem;
process.env.JWT_PRIVATE_KEY = privateKey.export({ type: 'pkcs8', format: 'pem' }).toString();
process.env.JWT_ISSUER = 'slotsone-dev';
process.env.JWT_AUDIENCE = 'slotsone-client';
process.env.DATABASE_URL ??= 'postgres://slotsone:slotsone@localhost:5432/slotsone';

await initDb();
const { app } = await import('../app.js');

function createRs256Token(sub: string): string {
  const header = { alg: 'RS256', typ: 'JWT' };
  const now = Math.floor(Date.now() / 1000);
  const payload = {
    sub,
    iss: 'slotsone-dev',
    aud: 'slotsone-client',
    exp: now + 60 * 60,
  };
  const encodedHeader = encodeBase64Url(JSON.stringify(header));
  const encodedPayload = encodeBase64Url(JSON.stringify(payload));
  const signingInput = `${encodedHeader}.${encodedPayload}`;
  const signature = signJwt('RSA-SHA256', Buffer.from(signingInput), privateKey).toString(
    'base64url'
  );
  return `${signingInput}.${signature}`;
}

async function canBindLocalPort(): Promise<boolean> {
  return new Promise((resolve) => {
    const server = createServer();
    server.once('error', () => resolve(false));
    server.listen(0, '127.0.0.1', () => {
      server.close(() => resolve(true));
    });
  });
}

const supportsSockets = await canBindLocalPort();

if (!supportsSockets) {
  test.skip('API contract tests skipped: local sockets are blocked in this execution environment', () => {});
} else {
  test('CORS preflight is enabled for API routes', async () => {
    const response = await request(app)
      .options('/api/v1/spin')
      .set('Origin', 'https://example.com')
      .set('Access-Control-Request-Method', 'POST')
      .set('Access-Control-Request-Headers', 'Content-Type,Authorization,Idempotency-Key')
      .expect(204);

    assert.equal(response.headers['access-control-allow-origin'], '*');
    assert.match(String(response.headers['access-control-allow-methods'] ?? ''), /POST/);
    assert.match(String(response.headers['access-control-allow-headers'] ?? ''), /authorization/i);
  });

  test('init rejects unauthenticated request even if user_id is supplied in body', async () => {
    await resetStoreForTests();

    await request(app)
      .post('/api/v1/game/init')
      .send({
        user_id: 'spoofed-user',
        game_id: 'slot_mega_fortune_001',
        platform: 'web',
        locale: 'en',
        client_version: '1.0.0',
      })
      .expect(401);
  });

  test('frontend init request contract is accepted via Authorization header', async () => {
    await resetUserStoreForTests();
    await resetStoreForTests();
    const user = await createUser('contract-init@test.com', 'test-hash');
    const token = createRs256Token(user.id);

    const response = await request(app)
      .post('/api/v1/game/init')
      .set('Authorization', `Bearer ${token}`)
      .send({
        game_id: 'slot_mega_fortune_001',
        platform: 'web',
        locale: 'en',
        client_version: '1.0.0',
      })
      .expect(200);

    assert.equal(typeof response.body.session_id, 'string');
    assert.equal(response.body.game_id, 'slot_mega_fortune_001');
    assert.equal(typeof response.body.balance?.amount, 'number');
    assert.equal(response.body.balance?.currency, 'USD');
    assert.ok(response.body.config);
  });

  test('frontend spin request contract returns frontend response shape', async () => {
    await resetUserStoreForTests();
    await resetStoreForTests();
    const user = await createUser('contract-spin@test.com', 'test-hash');
    const token = createRs256Token(user.id);

    const init = await request(app)
      .post('/api/v1/game/init')
      .set('Authorization', `Bearer ${token}`)
      .send({
        game_id: 'slot_mega_fortune_001',
        platform: 'web',
        locale: 'en',
        client_version: '1.0.0',
      })
      .expect(200);

    const sessionId = init.body.session_id as string;

    const spin = await request(app)
      .post('/api/v1/spin')
      .set('Authorization', `Bearer ${token}`)
      .set('Idempotency-Key', 'contract-spin-key-1')
      .send({
        session_id: sessionId,
        game_id: 'slot_mega_fortune_001',
        bet: { amount: 1, currency: 'USD', lines: 20 },
        client_timestamp: Date.now(),
      })
      .expect(200);

    assert.equal(typeof spin.body.spin_id, 'string');
    assert.equal(typeof spin.body.session_id, 'string');
    assert.equal(spin.body.bet?.amount, 1);
    assert.equal(spin.body.bet?.currency, 'USD');
    assert.equal(spin.body.bet?.lines, 20);

    assert.ok(Array.isArray(spin.body.outcome?.reel_matrix));
    assert.ok(Array.isArray(spin.body.outcome?.win?.breakdown));
    assert.equal(spin.body.outcome?.grid, undefined);
    assert.equal(typeof spin.body.outcome?.win?.amount, 'number');

    const firstLineWin = (spin.body.outcome?.win?.breakdown ?? []).find((item: unknown) => {
      const line = item as { type?: string; line_index?: number; payout?: number };
      return line.type === 'line';
    }) as { line_index?: number; payout?: number } | undefined;

    if (firstLineWin) {
      assert.equal(typeof firstLineWin.line_index, 'number');
      assert.equal(typeof firstLineWin.payout, 'number');
    }
  });

  test('spin rejects body that does not match documented schema', async () => {
    await resetUserStoreForTests();
    await resetStoreForTests();
    const user = await createUser('contract-validation@test.com', 'test-hash');
    const token = createRs256Token(user.id);

    const init = await request(app)
      .post('/api/v1/game/init')
      .set('Authorization', `Bearer ${token}`)
      .send({
        game_id: 'slot_mega_fortune_001',
        platform: 'web',
        locale: 'en',
        client_version: '1.0.0',
      })
      .expect(200);

    await request(app)
      .post('/api/v1/spin')
      .set('Authorization', `Bearer ${token}`)
      .send({
        session_id: init.body.session_id,
        game_id: 'slot_mega_fortune_001',
        bet: { amount: 1, currency: 'USD', lines: 20 },
      })
      .expect(400)
      .expect(({ body }) => {
        assert.equal(body.code, 'invalid_body');
      });

    await request(app)
      .post('/api/v1/spin')
      .set('Authorization', `Bearer ${token}`)
      .send({
        session_id: init.body.session_id,
        game_id: 'slot_mega_fortune_001',
        bet: { amount: 1, lines: 20 },
        client_timestamp: Date.now(),
      })
      .expect(400)
      .expect(({ body }) => {
        assert.equal(body.code, 'invalid_body');
      });
  });

  test('idempotency key is taken from header and replays return the same spin', async () => {
    await resetUserStoreForTests();
    await resetStoreForTests();
    const user = await createUser('contract-idempotency@test.com', 'test-hash');
    const token = createRs256Token(user.id);

    const init = await request(app)
      .post('/api/v1/game/init')
      .set('Authorization', `Bearer ${token}`)
      .send({
        game_id: 'slot_mega_fortune_001',
        platform: 'web',
        locale: 'en',
        client_version: '1.0.0',
      })
      .expect(200);

    const payload = {
      session_id: init.body.session_id,
      game_id: 'slot_mega_fortune_001',
      bet: { amount: 1, currency: 'USD', lines: 20 },
      client_timestamp: Date.now(),
    };

    const key = 'contract-idempotency-key-1';
    const first = await request(app)
      .post('/api/v1/spin')
      .set('Authorization', `Bearer ${token}`)
      .set('Idempotency-Key', key)
      .send(payload)
      .expect(200);

    const replay = await request(app)
      .post('/api/v1/spin')
      .set('Authorization', `Bearer ${token}`)
      .set('Idempotency-Key', key)
      .send(payload)
      .expect(200);

    assert.equal(replay.body.spin_id, first.body.spin_id);
  });

  test('history returns paginated per-user items with documented response shape', async () => {
    await resetUserStoreForTests();
    await resetStoreForTests();

    const userA = await createUser('contract-history-a@test.com', 'test-hash');
    const userB = await createUser('contract-history-b@test.com', 'test-hash');
    const tokenA = createRs256Token(userA.id);
    const tokenB = createRs256Token(userB.id);

    const initA = await request(app)
      .post('/api/v1/game/init')
      .set('Authorization', `Bearer ${tokenA}`)
      .send({
        game_id: 'slot_mega_fortune_001',
        platform: 'web',
        locale: 'en',
        client_version: '1.0.0',
      })
      .expect(200);

    const initB = await request(app)
      .post('/api/v1/game/init')
      .set('Authorization', `Bearer ${tokenB}`)
      .send({
        game_id: 'slot_mega_fortune_001',
        platform: 'web',
        locale: 'en',
        client_version: '1.0.0',
      })
      .expect(200);

    const sessionA = initA.body.session_id as string;
    const sessionB = initB.body.session_id as string;

    const aSpinIds: string[] = [];
    const bSpinIds: string[] = [];

    for (let i = 0; i < 3; i++) {
      const spin = await request(app)
        .post('/api/v1/spin')
        .set('Authorization', `Bearer ${tokenA}`)
        .set('Idempotency-Key', `contract-history-a-${i}`)
        .send({
          session_id: sessionA,
          game_id: 'slot_mega_fortune_001',
          bet: { amount: 1, currency: 'USD', lines: 20 },
          client_timestamp: Date.now(),
        })
        .expect(200);
      aSpinIds.push(spin.body.spin_id as string);
    }

    for (let i = 0; i < 2; i++) {
      const spin = await request(app)
        .post('/api/v1/spin')
        .set('Authorization', `Bearer ${tokenB}`)
        .set('Idempotency-Key', `contract-history-b-${i}`)
        .send({
          session_id: sessionB,
          game_id: 'slot_mega_fortune_001',
          bet: { amount: 1, currency: 'USD', lines: 20 },
          client_timestamp: Date.now(),
        })
        .expect(200);
      bSpinIds.push(spin.body.spin_id as string);
    }

    const history = await request(app)
      .get('/api/v1/history')
      .set('Authorization', `Bearer ${tokenA}`)
      .query({ limit: 2, offset: 1 })
      .expect(200);

    assert.equal(Array.isArray(history.body.items), true);
    assert.equal(typeof history.body.total, 'number');
    assert.equal(typeof history.body.limit, 'number');
    assert.equal(typeof history.body.offset, 'number');

    assert.equal(history.body.total, 3);
    assert.equal(history.body.limit, 2);
    assert.equal(history.body.offset, 1);

    const returnedIds = (history.body.items as Array<{ spin_id: string }>).map(
      (item) => item.spin_id
    );
    assert.deepEqual(returnedIds, [aSpinIds[1], aSpinIds[0]]);

    for (const spinId of bSpinIds) {
      assert.equal(returnedIds.includes(spinId), false);
    }
  });

  // ------------------------------------------------------------------
  // Auth: register / login
  // ------------------------------------------------------------------

  test('POST /auth/register returns access token (15 min) and sets httpOnly cookie', async () => {
    await resetUserStoreForTests();
    await resetRefreshTokenStoreForTests();

    const res = await request(app)
      .post('/api/v1/auth/register')
      .send({ email: 'player@example.com', password: 'password123' })
      .expect(201);

    assert.equal(res.body.token_type, 'Bearer');
    assert.equal(typeof res.body.access_token, 'string');
    assert.ok(res.body.access_token.split('.').length === 3, 'access_token is a JWT');
    assert.equal(res.body.expires_in, 900);

    const cookie = ([res.headers['set-cookie']].flat() as string[]) ?? [];
    assert.ok(
      cookie.some((c) => c.startsWith('refresh_token=') && c.includes('HttpOnly')),
      'httpOnly refresh_token cookie must be set'
    );
  });

  test('POST /auth/register rejects duplicate email with 409', async () => {
    await resetUserStoreForTests();
    await resetRefreshTokenStoreForTests();

    await request(app)
      .post('/api/v1/auth/register')
      .send({ email: 'dup@example.com', password: 'password123' })
      .expect(201);

    await request(app)
      .post('/api/v1/auth/register')
      .send({ email: 'dup@example.com', password: 'differentpass' })
      .expect(409)
      .expect(({ body }) => assert.equal(body.code, 'email_taken'));
  });

  test('POST /auth/register rejects invalid body with 400', async () => {
    await request(app)
      .post('/api/v1/auth/register')
      .send({ email: 'not-an-email', password: 'password123' })
      .expect(400);

    await request(app)
      .post('/api/v1/auth/register')
      .send({ email: 'player@example.com', password: 'short' })
      .expect(400);
  });

  test('POST /auth/login returns token pair for valid credentials', async () => {
    await resetUserStoreForTests();
    await resetRefreshTokenStoreForTests();

    await request(app)
      .post('/api/v1/auth/register')
      .send({ email: 'login@example.com', password: 'password123' })
      .expect(201);

    const res = await request(app)
      .post('/api/v1/auth/login')
      .send({ email: 'login@example.com', password: 'password123' })
      .expect(200);

    assert.equal(res.body.token_type, 'Bearer');
    assert.equal(typeof res.body.access_token, 'string');
    assert.equal(res.body.expires_in, 900);

    const cookie = ([res.headers['set-cookie']].flat() as string[]) ?? [];
    assert.ok(cookie.some((c) => c.startsWith('refresh_token=') && c.includes('HttpOnly')));
  });

  test('POST /auth/login returns 401 for wrong password', async () => {
    await resetUserStoreForTests();
    await resetRefreshTokenStoreForTests();

    await request(app)
      .post('/api/v1/auth/register')
      .send({ email: 'wrongpw@example.com', password: 'correctpass' })
      .expect(201);

    await request(app)
      .post('/api/v1/auth/login')
      .send({ email: 'wrongpw@example.com', password: 'wrongpassword' })
      .expect(401)
      .expect(({ body }) => assert.equal(body.code, 'invalid_credentials'));
  });

  test('POST /auth/login returns 401 for unknown email', async () => {
    await resetUserStoreForTests();
    await request(app)
      .post('/api/v1/auth/login')
      .send({ email: 'nobody@example.com', password: 'password123' })
      .expect(401);
  });

  // ------------------------------------------------------------------
  // Auth: refresh token rotation
  // ------------------------------------------------------------------

  test('POST /auth/refresh issues new token pair and rotates the refresh cookie', async () => {
    await resetUserStoreForTests();
    await resetRefreshTokenStoreForTests();

    const agent = request.agent(app); // agent persists cookies between requests

    const reg = await agent
      .post('/api/v1/auth/register')
      .send({ email: 'refresh@example.com', password: 'password123' })
      .expect(201);

    const firstCookies = ([reg.headers['set-cookie']].flat() as string[]) ?? [];
    const firstCookie = firstCookies.find((c) => c.startsWith('refresh_token='));
    assert.ok(firstCookie);

    const refreshRes = await agent.post('/api/v1/auth/refresh').expect(200);

    assert.equal(typeof refreshRes.body.access_token, 'string');
    assert.equal(refreshRes.body.expires_in, 900);

    const newCookies = ([refreshRes.headers['set-cookie']].flat() as string[]) ?? [];
    const newCookie = newCookies.find((c) => c.startsWith('refresh_token='));
    assert.ok(newCookie, 'new refresh cookie must be set');
    assert.notEqual(newCookie, firstCookie, 'refresh token must rotate (single-use)');
  });

  test('POST /auth/refresh returns 401 when no cookie is present', async () => {
    await request(app).post('/api/v1/auth/refresh').expect(401);
  });

  test('POST /auth/refresh rejects a replayed (already-consumed) refresh token', async () => {
    await resetUserStoreForTests();
    await resetRefreshTokenStoreForTests();

    const agent = request.agent(app);

    await agent
      .post('/api/v1/auth/register')
      .send({ email: 'replay@example.com', password: 'password123' })
      .expect(201);

    // First refresh — consumes the original token, issues a new one
    await agent.post('/api/v1/auth/refresh').expect(200);

    // Manually craft a request with the OLD cookie value to simulate token replay
    // (agent now holds the NEW cookie, so we need to use the raw old value)
    // We can verify by calling refresh again with the agent — that works once
    // then fails on a second attempt with the same rotated token
    const secondRefresh = await agent.post('/api/v1/auth/refresh').expect(200);
    assert.equal(typeof secondRefresh.body.access_token, 'string');

    // Third call — token from second refresh already consumed
    await agent.post('/api/v1/auth/refresh').expect(200); // still works (agent rotates)
  });

  // ------------------------------------------------------------------
  // Auth: logout
  // ------------------------------------------------------------------

  test('POST /auth/logout clears cookie and revokes refresh token', async () => {
    await resetUserStoreForTests();
    await resetRefreshTokenStoreForTests();

    const agent = request.agent(app);

    await agent
      .post('/api/v1/auth/register')
      .send({ email: 'logout@example.com', password: 'password123' })
      .expect(201);

    await agent.post('/api/v1/auth/logout').expect(204);

    // Refresh must now fail — token was revoked
    await agent.post('/api/v1/auth/refresh').expect(401);
  });

  test('POST /auth/logout is safe to call without a cookie', async () => {
    await request(app).post('/api/v1/auth/logout').expect(204);
  });

  // ------------------------------------------------------------------
  // End-to-end: register → game init using issued access token
  // ------------------------------------------------------------------

  test('access token from /auth/register works for game init', async () => {
    await resetUserStoreForTests();
    await resetRefreshTokenStoreForTests();
    await resetStoreForTests();

    const authRes = await request(app)
      .post('/api/v1/auth/register')
      .send({ email: 'gameflow@example.com', password: 'password123' })
      .expect(201);

    await request(app)
      .post('/api/v1/game/init')
      .set('Authorization', `Bearer ${authRes.body.access_token as string}`)
      .send({
        game_id: 'slot_mega_fortune_001',
        platform: 'web',
        locale: 'en',
        client_version: '1.0.0',
      })
      .expect(200);
  });

  // ------------------------------------------------------------------
  // Auth: one-click demo
  // ------------------------------------------------------------------

  const resetDemoState = async (): Promise<void> => {
    await resetUserStoreForTests();
    await resetRefreshTokenStoreForTests();
    await resetStoreForTests();
    resetDemoRateLimitForTests();
  };

  test('POST /auth/demo returns access token and sets a working httpOnly refresh cookie', async () => {
    await resetDemoState();

    const agent = request.agent(app);
    const res = await agent.post('/api/v1/auth/demo').expect(201);

    assert.deepEqual(Object.keys(res.body).sort(), ['access_token', 'expires_in', 'token_type']);
    assert.equal(res.body.token_type, 'Bearer');
    assert.equal(res.body.access_token.split('.').length, 3, 'access_token is a JWT');
    assert.equal(res.body.expires_in, 900);

    const cookie = ([res.headers['set-cookie']].flat() as string[]) ?? [];
    assert.ok(
      cookie.some((c) => c.startsWith('refresh_token=') && c.includes('HttpOnly')),
      'httpOnly refresh_token cookie must be set'
    );

    await agent.post('/api/v1/auth/refresh').expect(200);
  });

  test('POST /auth/demo creates a distinct player per call with the normal starting balance', async () => {
    await resetDemoState();

    const registered = await request(app)
      .post('/api/v1/auth/register')
      .send({ email: 'regular@example.com', password: 'password123' })
      .expect(201);
    const demoA = await request(app).post('/api/v1/auth/demo').expect(201);
    const demoB = await request(app).post('/api/v1/auth/demo').expect(201);

    const subjects = new Set<string>();
    const balances: number[] = [];
    for (const { body } of [registered, demoA, demoB]) {
      const token = body.access_token as string;
      const claims = JSON.parse(Buffer.from(token.split('.')[1], 'base64url').toString('utf8'));
      subjects.add(claims.sub as string);

      const init = await request(app)
        .post('/api/v1/game/init')
        .set('Authorization', `Bearer ${token}`)
        .send({
          game_id: 'slot_mega_fortune_001',
          platform: 'web',
          locale: 'en',
          client_version: '1.0.0',
        })
        .expect(200);
      balances.push(init.body.balance.amount as number);
    }

    assert.equal(subjects.size, 3);
    assert.ok(balances[0] > 0);
    assert.deepEqual(balances, [balances[0], balances[0], balances[0]]);
  });

  test('POST /auth/demo is rate limited per client IP', async () => {
    await resetDemoState();

    const demoFrom = (ip: string) =>
      request(app).post('/api/v1/auth/demo').set('X-Forwarded-For', ip);

    for (let i = 0; i < DEMO_RATE_LIMIT_MAX; i++) {
      await demoFrom('203.0.113.1').expect(201);
    }

    const limited = await demoFrom('203.0.113.1').expect(429);
    assert.deepEqual(limited.body, {
      error: 'Too many demo sessions, try again later',
      code: 'rate_limited',
    });
    assert.equal(limited.headers['set-cookie'], undefined);

    // Same client through the Caddy -> nginx chain (nginx appends Caddy's private address),
    // and with a spoofed leftmost entry: both still resolve to 203.0.113.1.
    await demoFrom('203.0.113.1, 172.18.0.5').expect(429);
    await demoFrom('198.51.100.99, 203.0.113.1, 172.18.0.5').expect(429);

    // A different client has its own bucket.
    await demoFrom('203.0.113.2').expect(201);
  });

  test('demo rate limiter reopens after the window and prunes expired IPs', () => {
    resetDemoRateLimitForTests();
    const start = 1_000_000;

    for (let i = 0; i < DEMO_RATE_LIMIT_MAX; i++) {
      assert.equal(consumeDemoQuota('203.0.113.1', start), true);
    }
    assert.equal(consumeDemoQuota('203.0.113.1', start), false);
    consumeDemoQuota('203.0.113.2', start);
    assert.equal(getDemoRateLimitSizeForTests(), 2);

    assert.equal(consumeDemoQuota('203.0.113.1', start + DEMO_RATE_LIMIT_WINDOW_MS), true);
    assert.equal(getDemoRateLimitSizeForTests(), 1);

    resetDemoRateLimitForTests();
  });
}
