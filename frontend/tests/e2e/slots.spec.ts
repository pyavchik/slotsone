import { expect, test, type BrowserContext, type Page } from '@playwright/test';
import { stubDemoLogin } from './demoStub';

const MOCK_CONFIG = {
  reels: 5,
  rows: 3,
  paylines: 20,
  currencies: ['USD'],
  min_bet: 0.1,
  max_bet: 100,
  min_lines: 1,
  max_lines: 20,
  default_lines: 20,
  line_defs: [
    [1, 1, 1, 1, 1],
    [0, 0, 0, 0, 0],
    [2, 2, 2, 2, 2],
    [1, 0, 0, 0, 1],
    [1, 2, 2, 2, 1],
  ],
  bet_levels: [0.1, 0.2, 0.5, 1, 2, 5, 10],
  paytable_url: '',
  paytable: {
    line_wins: [
      { symbol: 'Star', x3: 0.5, x4: 2, x5: 10 },
      { symbol: 'A', x3: 0.5, x4: 1.5, x5: 5 },
    ],
    scatter: {
      symbol: 'Scatter',
      awards: [
        { count: 3, free_spins: 5 },
        { count: 4, free_spins: 10 },
      ],
    },
    wild: {
      symbol: 'Wild',
      substitutes_for: ['10', 'J', 'Q', 'K', 'A', 'Star'],
    },
  },
  rules_url: '',
  rtp: 96.5,
  volatility: 'high',
  features: ['free_spins', 'multipliers', 'scatter'],
};

async function stubGame(
  context: BrowserContext,
  { win, balance }: { win: number; balance: number }
): Promise<void> {
  await context.route('**/api/v1/game/init', (route) =>
    route.fulfill({
      json: {
        session_id: 'sess_e2e_stub',
        game_id: (route.request().postDataJSON() as { game_id: string }).game_id,
        config: MOCK_CONFIG,
        balance: { amount: balance, currency: 'USD' },
        expires_at: new Date(Date.now() + 60 * 60 * 1000).toISOString(),
      },
    })
  );
  await context.route('**/api/v1/spin', (route) => {
    const body = route.request().postDataJSON() as { game_id: string; bet: object };
    return route.fulfill({
      json: {
        spin_id: 'spin_e2e_stub',
        session_id: 'sess_e2e_stub',
        game_id: body.game_id,
        balance: { amount: balance, currency: 'USD' },
        bet: body.bet,
        outcome: {
          reel_matrix: [
            ['A', 'Q', '10'],
            ['A', 'K', 'J'],
            ['A', 'K', 'Q'],
            ['10', 'K', 'J'],
            ['Q', 'J', '10'],
          ],
          win: { amount: win, currency: 'USD', breakdown: [] },
          bonus_triggered: null,
        },
        next_state: 'base_game',
        timestamp: Date.now(),
      },
    });
  });
  await context.route('**/api/v1/images/generate', (route) =>
    route.fulfill({ status: 503, json: { error: 'unavailable' } })
  );
}

interface PlayedSound {
  seconds: number;
  loop: boolean;
  stopped: boolean;
}

declare global {
  interface Window {
    __sounds: { decoded: number; tones: number; played: PlayedSound[] };
  }
}

/** Note every sound the page starts and stops. */
async function recordSounds(page: Page): Promise<void> {
  await page.addInitScript(() => {
    window.__sounds = { decoded: 0, tones: 0, played: [] };
    const decode = OfflineAudioContext.prototype.decodeAudioData;
    OfflineAudioContext.prototype.decodeAudioData = async function (...args) {
      const buffer = await decode.apply(this, args);
      window.__sounds.decoded += 1;
      return buffer;
    };
    const { start, stop } = AudioBufferSourceNode.prototype;
    const entries = new WeakMap<AudioBufferSourceNode, PlayedSound>();
    AudioBufferSourceNode.prototype.start = function (...args: number[]) {
      const entry = { seconds: this.buffer?.duration ?? 0, loop: this.loop, stopped: false };
      entries.set(this, entry);
      window.__sounds.played.push(entry);
      start.apply(this, args as [number]);
    };
    AudioBufferSourceNode.prototype.stop = function (...args: number[]) {
      const entry = entries.get(this);
      if (entry) entry.stopped = true;
      stop.apply(this, args as [number]);
    };
    const tone = OscillatorNode.prototype.start;
    OscillatorNode.prototype.start = function (...args: number[]) {
      window.__sounds.tones += 1;
      tone.apply(this, args as [number]);
    };
  });
}

test.describe('Slots app', { tag: ['@e2e', '@regression'] }, () => {
  test('opens from CV page via lobby and performs a spin', async ({ page, context }) => {
    test.slow(); // waits out the reel safety timer twice
    let spinRequests = 0;
    let balance = 1000;

    await context.route('**/api/v1/game/init', async (route) => {
      const request = route.request();
      const authHeader = request.headers()['authorization'];
      expect(authHeader).toBeDefined();
      expect(authHeader).toMatch(/^Bearer /);

      await route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({
          session_id: 'sess_e2e_1',
          game_id: 'slot_mega_fortune_001',
          config: MOCK_CONFIG,
          balance: { amount: balance, currency: 'USD' },
          expires_at: new Date(Date.now() + 60 * 60 * 1000).toISOString(),
        }),
      });
    });

    await context.route('**/api/v1/spin', async (route) => {
      spinRequests += 1;
      const request = route.request();
      const authHeader = request.headers()['authorization'];
      const idempotencyKey = request.headers()['idempotency-key'];

      expect(authHeader).toBeDefined();
      expect(authHeader).toMatch(/^Bearer /);
      expect(idempotencyKey).toBeDefined();

      const requestBody = request.postDataJSON() as {
        bet?: { amount?: number; currency?: string; lines?: number };
      };
      expect(requestBody.session_id).toBeDefined();
      expect(requestBody.game_id).toBeDefined();
      expect(requestBody.bet).toBeDefined();
      expect(requestBody.bet?.amount).toBeGreaterThan(0);

      const betAmount = requestBody.bet?.amount ?? 1;
      const lines = requestBody.bet?.lines ?? 20;
      const currency = requestBody.bet?.currency ?? 'USD';
      const winAmount = 0.2;
      balance = Math.round((balance - betAmount + winAmount) * 100) / 100;

      await route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({
          spin_id: `spin_e2e_${spinRequests}`,
          session_id: 'sess_e2e_1',
          game_id: 'slot_mega_fortune_001',
          balance: { amount: balance, currency },
          bet: { amount: betAmount, currency, lines },
          outcome: {
            reel_matrix: [
              ['A', 'Q', '10'],
              ['A', 'K', 'J'],
              ['A', 'Wild', 'Q'],
              ['10', 'K', 'J'],
              ['Q', 'J', '10'],
            ],
            win: {
              amount: winAmount,
              currency,
              breakdown: [
                { type: 'line', line_index: 0, symbol: 'A', count: 3, payout: winAmount },
              ],
            },
            bonus_triggered: null,
          },
          next_state: 'base_game',
          timestamp: Date.now(),
        }),
      });
    });

    // Stub thumbnail generation to avoid real API calls
    await context.route('**/api/v1/images/generate', (route) =>
      route.fulfill({
        status: 503,
        contentType: 'application/json',
        body: '{"error":"unavailable"}',
      })
    );

    await page.goto('/');

    await expect(page.getByTestId('cv-title')).toBeVisible();

    const slotsButton = page.getByTestId('cv-open-slots').first();
    await expect(slotsButton).toBeVisible();

    await stubDemoLogin(page.context());
    await slotsButton.click();
    await expect(page).toHaveURL(/\/slots$/);

    // Now on the lobby — click Mega Fortune to launch the game
    const megaFortuneCard = page.locator('.game-card-title', { hasText: 'Mega Fortune' });
    await expect(megaFortuneCard).toBeVisible({ timeout: 5000 });
    await megaFortuneCard.click();

    await expect(page).toHaveURL(/\/slots\/mega-fortune/);

    const slotsPage = page;
    await slotsPage.waitForLoadState();

    const spinButton = slotsPage.getByRole('button', { name: /spin/i });
    await expect(spinButton).toBeVisible();
    await spinButton.click();

    await expect.poll(() => spinRequests).toBe(1);

    // Win badge only appears after the reel spin animation completes
    const winBadge = slotsPage.getByTestId('hud-win-badge');
    await expect(winBadge).toBeVisible({ timeout: 15000 });
    await expect(winBadge).toContainText('WIN');
    await expect(winBadge).toContainText('+0.20');

    const balancePanel = slotsPage.getByTestId('hud-balance');
    await expect(balancePanel).toContainText('USD');

    // A stalled renderer must not leave the next spin stuck.
    const readyButton = page.locator('.spin-button-ready');
    await expect(readyButton).toBeVisible({ timeout: 10_000 });
    await page.evaluate(() => {
      const original = window.requestAnimationFrame;
      window.requestAnimationFrame = () => 1;
      Object.assign(window, { restoreFrames: () => (window.requestAnimationFrame = original) });
    });
    for (const expectedRequests of [2, 3]) {
      await readyButton.click({ force: true });
      await expect.poll(() => spinRequests).toBe(expectedRequests);
      await expect(readyButton).toBeVisible({ timeout: 10_000 });
    }
    await page.evaluate(() => (window as unknown as { restoreFrames: () => void }).restoreFrames());
  });

  for (const slug of ['mega-fortune', 'book-of-dead']) {
    test(`a spin clicked as early as possible still finishes: ${slug}`, async ({
      page,
      context,
    }) => {
      test.slow(); // software rendering is slow on busy machines; a stuck spin never recovers
      await stubGame(context, { win: 0.2, balance: 1000 });
      // Click in the same moment the button becomes active, before a person could.
      await page.addInitScript(() => {
        const timer = setInterval(() => {
          const button = document.querySelector<HTMLButtonElement>('.spin-button-ready');
          if (!button) return;
          clearInterval(timer);
          button.click();
        }, 1);
      });
      await page.goto(`/slots/${slug}`);

      await expect(page.getByTestId('hud-win-badge')).toBeVisible({ timeout: 40_000 });
      await expect(page.locator('.spin-button-ready')).toBeVisible();
    });
  }

  for (const input of ['mouse', 'keyboard'] as const) {
    test(`holding STOP until the reels land places no second bet: ${input}`, async ({
      page,
      context,
    }) => {
      test.slow();
      await stubGame(context, { win: 0.2, balance: 1000 });
      // The reels cannot land before the answer, so the press below is certain to be on STOP.
      let answer = () => {};
      const pressed = new Promise<void>((resolve) => (answer = resolve));
      let bets = 0;
      await context.route('**/api/v1/spin', async (route) => {
        bets += 1;
        await pressed;
        await route.fallback();
      });
      await page.goto('/slots/mega-fortune');
      await page.locator('.spin-button-ready').click();

      const stop = page.locator('.spin-button-stop');
      await stop.hover();
      await stop.focus();
      if (input === 'mouse') await page.mouse.down();
      else await page.keyboard.down('Space');
      await expect(stop).toHaveText('STOP');
      answer();

      const ready = page.locator('.spin-button-ready');
      await expect(ready).toBeVisible({ timeout: 40_000 });
      if (input === 'mouse') await page.mouse.up();
      else await page.keyboard.up('Space');
      await page.waitForTimeout(300); // give a wrong bet time to be sent
      expect(bets).toBe(1);

      // A normal click still works afterwards.
      await ready.click();
      await expect.poll(() => bets).toBe(2);
    });
  }

  test('the win amount never overlaps the balance or the top buttons', async ({
    page,
    context,
  }) => {
    await stubGame(context, { win: 1234.5, balance: 10_000 });
    await page.setViewportSize({ width: 375, height: 740 });
    await page.goto('/slots/mega-fortune');
    await page.locator('.spin-button-ready').click();
    const badge = page.getByTestId('hud-win-badge');
    await expect(badge).toContainText('+1234.50', { timeout: 15_000 });

    for (const width of [320, 375, 412, 480, 600, 720, 721, 768, 1280]) {
      await page.setViewportSize({ width, height: 740 });
      const overlaps = await page.evaluate(() => {
        const box = (selector: string) => document.querySelector(selector)!.getBoundingClientRect();
        const win = box('[data-testid="hud-win-badge"]');
        return ['.hud-card-left', '.hud-actions'].filter((selector) => {
          const other = box(selector);
          return (
            win.left < other.right &&
            other.left < win.right &&
            win.top < other.bottom &&
            other.top < win.bottom
          );
        });
      });
      expect(overlaps, `overlaps at ${width}px`).toEqual([]);
    }
  });

  test('win sounds stop on skip and never replay when the bet changes', async ({
    page,
    context,
  }) => {
    test.slow();
    await stubGame(context, { win: 12, balance: 1000 });
    await recordSounds(page);
    await page.goto('/slots/mega-fortune');
    await page.waitForFunction(() => window.__sounds.decoded === 21);
    await page.locator('.spin-button-ready').click();
    await expect(page.getByTestId('hud-win-badge')).toBeVisible({ timeout: 40_000 });

    const sounds = () => page.evaluate(() => window.__sounds.played);
    const wins = async () => (await sounds()).filter((s) => s.seconds > 3.5 && s.seconds < 3.8);
    await expect.poll(async () => (await wins()).length).toBe(1);
    const reels = (await sounds()).filter((s) => s.loop && s.seconds === 1);
    expect(reels).toHaveLength(1);
    expect(reels[0]!.stopped).toBe(true);

    await page.locator('canvas').click({ position: { x: 300, y: 300 } }); // skip the celebration
    await expect.poll(async () => (await wins())[0]!.stopped).toBe(true);

    await page.getByRole('button', { name: 'Increase bet' }).click();
    await page.waitForTimeout(300);
    expect(await wins()).toHaveLength(1);
    expect((await sounds()).at(-1)!.seconds).toBeLessThan(0.2); // only the button click
  });

  test('synthesised sounds play when the files do not load', async ({ page, context }) => {
    test.slow();
    await stubGame(context, { win: 0.2, balance: 1000 });
    await context.route('**/sounds/**', (route) => route.abort());
    await recordSounds(page);
    await page.goto('/slots/mega-fortune');
    await page.locator('.spin-button-ready').click();
    await expect(page.getByTestId('hud-win-badge')).toBeVisible({ timeout: 40_000 });
    expect(await page.evaluate(() => window.__sounds.tones)).toBeGreaterThan(5);
  });

  test('keeps the top bar on screen when a phone address bar makes the page shorter', async ({
    page,
    context,
  }) => {
    await page.setViewportSize({ width: 412, height: 839 });
    await stubGame(context, { win: 0, balance: 1000 });
    await page.goto('/slots/mega-fortune');
    await expect(page.locator('.spin-button-ready')).toBeEnabled();
    // Android Chrome: the page is 56px shorter than 100vh while the address bar shows.
    await page.addStyleTag({
      content: 'html { height: calc(100vh - 56px) !important; min-height: 0 !important; }',
    });

    await page.locator('.spin-button').evaluate((button) => button.scrollIntoView());

    await expect(page.getByRole('button', { name: 'History' })).toBeInViewport({ ratio: 1 });
    await expect(page.locator('.spin-button')).toBeInViewport({ ratio: 1 });
  });

  test('renders reel grid without waiting for slow symbol image downloads', async ({
    page,
    context,
  }) => {
    await context.route('**/api/v1/game/init', async (route) => {
      await route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({
          session_id: 'sess_e2e_slow_symbols',
          game_id: 'slot_mega_fortune_001',
          config: MOCK_CONFIG,
          balance: { amount: 1000, currency: 'USD' },
          expires_at: new Date(Date.now() + 60 * 60 * 1000).toISOString(),
        }),
      });
    });

    await context.route('**/symbols/**', async (route) => {
      await new Promise<void>((resolve) => setTimeout(resolve, 3500));
      await route.continue();
    });

    // Stub thumbnail generation
    await context.route('**/api/v1/images/generate', (route) =>
      route.fulfill({
        status: 503,
        contentType: 'application/json',
        body: '{"error":"unavailable"}',
      })
    );

    // Navigate directly to the game page
    await page.goto('/slots/mega-fortune');

    await expect
      .poll(
        async () =>
          page.evaluate(() => {
            const renderGameToText = (window as Window & { render_game_to_text?: () => string })
              .render_game_to_text;
            if (typeof renderGameToText !== 'function') return false;

            try {
              const parsed = JSON.parse(renderGameToText()) as { reel_debug?: unknown };
              return Boolean(parsed.reel_debug);
            } catch {
              return false;
            }
          }),
        { timeout: 1500, intervals: [100, 150, 250, 400] }
      )
      .toBe(true);

    await expect(page.locator('canvas')).toBeVisible();
  });
});
