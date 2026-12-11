import type { BrowserContext } from '@playwright/test';

/** The landing page's Slots Demo link signs in via /auth/demo; stub it so no backend is needed. */
export async function stubDemoLogin(context: BrowserContext) {
  await context.route('**/api/v1/auth/refresh', (route) =>
    route.fulfill({ status: 401, contentType: 'application/json', body: '{}' })
  );
  await context.route('**/api/v1/auth/demo', (route) =>
    route.fulfill({
      status: 201,
      contentType: 'application/json',
      body: JSON.stringify({
        access_token: 'e2e.mock.token',
        token_type: 'Bearer',
        expires_in: 900,
      }),
    })
  );
}
