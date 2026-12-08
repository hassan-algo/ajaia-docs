import { test, expect } from '@playwright/test';

// Every failure shows a custom screen with a way out; the page is never blank.

async function signIn(page, name) {
  await page.goto('/');
  await page.getByRole('button', { name: new RegExp(name) }).click();
  await expect(page.locator('.profile-btn')).toBeVisible();
}

async function notBlank(page) {
  const text = (await page.locator('body').innerText()).trim();
  expect(text.length).toBeGreaterThan(20);
}

test('unknown hash route and unknown path show "Page not found"', async ({ page }) => {
  await signIn(page, 'Alice Owner');
  await page.goto('/#/nope');
  await expect(page.getByRole('heading', { name: 'Page not found' })).toBeVisible();
  await notBlank(page);
  await page.getByRole('link', { name: 'Back to documents' }).click();
  await expect(page.getByRole('heading', { name: 'Documents', exact: true })).toBeVisible();

  await page.goto('/does-not-exist');
  await expect(page.getByRole('heading', { name: 'Page not found' })).toBeVisible();
  await notBlank(page);
});

test('a document that does not exist shows "Document not found"', async ({ page }) => {
  await signIn(page, 'Alice Owner');
  await page.goto('/#/doc/999999');
  await expect(page.getByRole('heading', { name: 'Document not found' })).toBeVisible();
  await expect(page.getByRole('link', { name: 'Back to documents' })).toBeVisible();
});

test('Carol opening a document not shared with her gets the no-access screen', async ({ page }) => {
  await signIn(page, 'Alice Owner');
  await page.getByRole('button', { name: 'New document', exact: true }).click();
  await expect(page).toHaveURL(/#\/doc\/\d+/);
  const url = page.url();
  await page.locator('.profile-btn').click();
  await page.getByRole('dialog', { name: 'Account' }).locator('[data-email="carol@demo.com"]').click();
  await expect(page.locator('.profile-btn')).toHaveAttribute('data-email', 'carol@demo.com');
  await page.goto(url);
  await expect(page.getByRole('heading', { name: "This document hasn't been shared with you" })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Try again' })).toHaveCount(0);
  await notBlank(page);
});

test('a server error on the list shows the server screen, and Try again recovers', async ({ page }) => {
  await signIn(page, 'Alice Owner');
  let fail = true;
  await page.route('**/api/documents', (route) =>
    fail
      ? route.fulfill({ status: 500, contentType: 'application/json', body: '{"error":"Something went wrong","requestId":"req-test-500"}' })
      : route.continue(),
  );
  await page.reload();
  await expect(page.getByRole('heading', { name: 'The server ran into a problem' })).toBeVisible();
  await page.getByText('Technical details').click();
  await expect(page.getByText('Request ID: req-test-500')).toBeVisible();
  await notBlank(page);
  fail = false;
  await page.getByRole('button', { name: 'Try again' }).click();
  await expect(page.getByRole('heading', { name: 'My documents' })).toBeVisible();
});

test('offline: opening a document shows the offline screen; Try again works once back online', async ({ page, context }) => {
  await signIn(page, 'Alice Owner');
  await page.getByRole('button', { name: 'New document', exact: true }).click();
  await expect(page.locator('.prose')).toBeVisible();
  const id = page.url().match(/#\/doc\/(\d+)/)[1];
  await page.goto('/#/');
  await expect(page.getByRole('heading', { name: 'My documents' })).toBeVisible();
  await context.setOffline(true);
  await page.evaluate((docId) => (window.location.hash = `/doc/${docId}`), id);
  await expect(page.getByRole('heading', { name: "You're offline" })).toBeVisible();
  await expect(page.getByText("You're offline. Edits are kept here")).toBeVisible();
  await notBlank(page);
  await context.setOffline(false);
  await page.getByRole('button', { name: 'Try again' }).click();
  await expect(page.locator('.prose')).toBeVisible();
});

test('an expired session returns to sign-in with a note', async ({ page, context }) => {
  await signIn(page, 'Alice Owner');
  await context.clearCookies();
  await page.evaluate(() => (window.location.hash = '/doc/1'));
  await expect(page.getByText('Your session expired. Sign in again to continue.')).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Sign in' })).toBeVisible();
});

test('rate limited: a 429 shows the slow-down screen', async ({ page }) => {
  await signIn(page, 'Alice Owner');
  await page.route('**/api/documents', (route) =>
    route.fulfill({ status: 429, contentType: 'application/json', body: '{"error":"Too many requests"}' }),
  );
  await page.reload();
  await expect(page.getByRole('heading', { name: 'Slow down a moment' })).toBeVisible();
});

test('if the app script never loads, the page shows a reload message instead of a blank screen', async ({ page }) => {
  test.setTimeout(30_000);
  await page.route(/\/assets\/.*\.js$/, (route) => route.abort());
  await page.goto('/');
  await expect(page.getByText("Ajaia Docs didn't load")).toBeVisible({ timeout: 15_000 });
  await expect(page.getByRole('link', { name: 'Reload' })).toBeVisible();
});

test('benign noise (ResizeObserver loop, aborted fetch, cross-origin script error) shows no toast; a real error does', async ({
  page,
}) => {
  const logged = [];
  page.on('console', (m) => m.type() === 'error' && logged.push(m.text()));
  await page.goto('/');
  await page.getByRole('button', { name: /Alice Owner/ }).click();
  await expect(page.locator('.profile-btn')).toBeVisible();
  await page.evaluate(() => {
    window.dispatchEvent(new ErrorEvent('error', { message: 'ResizeObserver loop completed with undelivered notifications.' }));
    window.dispatchEvent(new ErrorEvent('error', { message: 'Script error.' }));
    const c = new AbortController();
    fetch('/api/documents', { signal: c.signal }); // left unhandled on purpose: rejects with an AbortError
    c.abort();
    Promise.reject(new TypeError('Failed to fetch'));
  });
  await page.waitForTimeout(800);
  await expect(page.locator('.toast-error')).toHaveCount(0);
  expect(logged.some((t) => /Uncaught/.test(t))).toBe(true);

  await page.evaluate(() => setTimeout(() => { throw new Error('real bug'); }));
  await expect(page.locator('.toast-error')).toContainText('Something went wrong');
  await page.evaluate(() => setTimeout(() => { throw new Error('real bug again'); }));
  await page.waitForTimeout(500);
  await expect(page.locator('.toast-error')).toHaveCount(1); // at most once per 30 s
});
