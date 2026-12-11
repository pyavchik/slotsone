import { expect, test } from '@playwright/test';
import { stubDemoLogin } from './demoStub';

const PDF_PATH = '/QA_Oleksander_Pyavchik_CV.pdf';

test.describe('CV Landing', { tag: ['@smoke', '@regression'] }, () => {
  test.beforeEach(async ({ page }) => {
    await page.goto('/');
    await expect(page.getByTestId('cv-title')).toHaveText('Oleksander Pyavchik');
  });

  test('has a page title and social preview metadata', async ({ page }) => {
    await expect(page).toHaveTitle('Oleksander Pyavchik — QA Engineer');
    await expect(page.locator('meta[name="description"]')).toHaveAttribute(
      'content',
      /QA Engineer/
    );
    await expect(page.locator('meta[property="og:url"]')).toHaveAttribute(
      'content',
      'https://pyavchikstream.online/'
    );
  });

  test('PDF link opens the CV in a new tab and the file is a PDF', async ({ page, request }) => {
    const link = page.getByTestId('cv-download-pdf');
    await expect(link).toHaveText('Download PDF CV');
    await expect(link).toHaveAttribute('href', PDF_PATH);
    await expect(link).toHaveAttribute('target', '_blank');

    const response = await request.get(PDF_PATH);
    expect(response.headers()['content-type']).toContain('application/pdf');
  });

  test('Slots Demo signs in and opens the lobby in one click', async ({ page, context }) => {
    await stubDemoLogin(context);
    await page.getByTestId('cv-open-slots').click();
    await expect(page).toHaveURL(/\/slots$/);
  });

  test('Admin Panel and Allure Report links are correct', async ({ page }) => {
    await expect(page.getByTestId('cv-admin')).toHaveAttribute('href', '/admin');

    const allure = page.getByTestId('cv-allure-report');
    await expect(allure).toHaveAttribute('href', '/allure-report');
    await expect(allure).toHaveAttribute('target', '_blank');
  });

  test('AI workflow runs from AI drafting to a human verdict', async ({ page }) => {
    const workflow = page.getByTestId('cv-ai-workflow');
    await expect(workflow.getByRole('heading', { name: 'AI-Driven QA Workflow' })).toBeVisible();
    await expect(workflow.getByRole('heading', { level: 3 })).toHaveText([
      'Draft',
      'Review',
      'Verify',
      'Challenge',
      'Decide',
    ]);
  });

  test('experience lists employers newest first', async ({ page }) => {
    await expect(page.locator('.cv-job h3')).toHaveText([
      'QA Engineer, Crew Matrix',
      'QA Engineer, Bestprice',
      'QA Automation Engineer, EG',
      'QA Automation Engineer, Digicode',
      'Manual/Automation QA, Innovation Group',
    ]);
  });

  test('portfolio shows every group', async ({ page }) => {
    const portfolio = page.getByTestId('cv-portfolio');
    await expect(portfolio.getByRole('heading', { level: 3 })).toHaveText([
      'Manual QA',
      'Automation & API',
      'iGaming & Performance',
      'Tools',
    ]);
    await expect(portfolio.getByTestId('cv-card-bug-reports')).toHaveAttribute(
      'href',
      '/bug-report.html'
    );
    await expect(portfolio.getByTestId('cv-card-swagger')).toHaveAttribute('href', '/api-docs');
  });

  test('every static portfolio page exists', async ({ page, request }) => {
    const hrefs = await page
      .locator('.cv-card')
      .evaluateAll((cards) => cards.map((card) => card.getAttribute('href') ?? ''));
    const pages = hrefs.filter((href) => href.endsWith('.html'));
    expect(pages.length).toBeGreaterThan(0);

    for (const path of pages) {
      const response = await request.get(path);
      expect.soft(response.status(), path).toBe(200);
      // A missing file falls back to the SPA shell, which still answers 200.
      expect.soft(await response.text(), path).not.toContain('<div id="root">');
    }
  });

  test('does not state automated test counts', async ({ page }) => {
    await expect(page.locator('body')).not.toContainText('1500');
  });
});

test.describe('Jira and Zephyr showcases', { tag: ['@regression'] }, () => {
  for (const path of ['/jira.html', '/zephyr.html']) {
    test(`${path} exposes no credentials or Atlassian links`, async ({ page }) => {
      await page.goto(path);
      await expect(page.getByRole('link', { name: 'Back to CV' })).toHaveAttribute('href', '/');
      expect(await page.content()).not.toMatch(/password|2fa|guest|atlassian\.net/i);
    });
  }
});
