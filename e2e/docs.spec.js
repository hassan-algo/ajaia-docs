import { test, expect } from '@playwright/test';

async function signIn(page, name) {
  await page.goto('/');
  await page.getByRole('button', { name: new RegExp(name) }).click();
  await expect(page.locator('#user-switch')).toBeVisible();
}

async function switchUser(page, email) {
  await page.locator('#user-switch').selectOption(email);
  await expect(page.getByText(/Signed in as/).first()).toBeVisible();
  await expect(page.locator('#user-switch')).toHaveValue(email);
}

function section(page, title) {
  return page.locator('section', { has: page.getByRole('heading', { name: new RegExp(title) }) });
}

test('create, format, rename, autosave and reload: content persists', async ({ page }) => {
  await signIn(page, 'Alice Owner');
  await page.getByRole('button', { name: '+ New document' }).click();
  const editor = page.locator('.prose');
  await editor.click();
  await page.getByRole('button', { name: /^Heading 1/ }).click();
  await page.keyboard.type('Quarterly plan');
  await page.keyboard.press('Enter');
  await page.getByRole('button', { name: /^Bold/ }).click();
  await page.keyboard.type('Ship the editor');
  await page.getByRole('button', { name: /^Bold/ }).click();
  await page.keyboard.press('Enter');
  await page.getByRole('button', { name: /^Bulleted list/ }).click();
  await page.keyboard.type('first point');

  const title = page.getByLabel('Document title');
  await title.fill('E2E plan');
  await title.blur();
  await expect(page.getByText('All changes saved')).toBeVisible({ timeout: 10_000 });

  await page.reload();
  await expect(page.locator('.prose h1')).toHaveText('Quarterly plan');
  await expect(page.locator('.prose strong')).toHaveText('Ship the editor');
  await expect(page.locator('.prose ul li')).toHaveText('first point');
  await expect(page.getByLabel('Document title')).toHaveValue('E2E plan');

  await page.goto('/');
  await expect(section(page, 'My documents').getByText('E2E plan')).toBeVisible();
});

test('import a .md file into a new editable document; unsupported types are refused', async ({ page }) => {
  await signIn(page, 'Alice Owner');
  await page.locator('input[type=file]').setInputFiles({
    name: 'meeting-notes.md',
    mimeType: 'text/markdown',
    buffer: Buffer.from('# Meeting notes\n\n- **Decision:** ship Friday\n- Owner: Alice\n'),
  });
  await expect(page.getByLabel('Document title')).toHaveValue('meeting-notes');
  await expect(page.locator('.prose h1')).toHaveText('Meeting notes');
  await expect(page.locator('.prose ul li strong')).toHaveText('Decision:');

  await page.goto('/');
  await page.locator('input[type=file]').setInputFiles({ name: 'photo.png', mimeType: 'image/png', buffer: Buffer.from('x') });
  await expect(page.getByText(/Unsupported file type/)).toBeVisible();
});

test('share with Bob: it appears under "Shared with me"; Carol gets access denied', async ({ page }) => {
  await signIn(page, 'Alice Owner');
  await page.getByRole('button', { name: '+ New document' }).click();
  const title = page.getByLabel('Document title');
  await title.fill('Launch checklist');
  await page.locator('.prose').click();
  await page.keyboard.type('Only Alice and Bob should see this.');
  await expect(page.getByText('All changes saved')).toBeVisible({ timeout: 10_000 });
  const docUrl = page.url();

  // Unknown user is a clear error
  await page.getByLabel('Email to share with').fill('nobody@demo.com');
  await page.getByRole('complementary').getByRole('button', { name: 'Add person' }).click();
  await expect(page.getByText(/No user with email nobody@demo.com/)).toBeVisible();

  await page.getByLabel('Email to share with').fill('bob@demo.com');
  await page.getByRole('complementary').getByRole('button', { name: 'Add person' }).click();
  await expect(page.locator('.share-list').getByText('bob@demo.com')).toBeVisible();

  await page.goto('/');
  await switchUser(page, 'bob@demo.com');
  const shared = section(page, 'Shared with me');
  await expect(shared.getByText('Launch checklist')).toBeVisible();
  await expect(section(page, 'My documents').getByText('Launch checklist')).toHaveCount(0);
  await shared.getByText('Launch checklist').click();
  await expect(page.locator('.prose')).toContainText('Only Alice and Bob should see this.');
  await expect(page.getByText(/Shared with you by alice@demo.com/)).toBeVisible();

  await switchUser(page, 'carol@demo.com');
  await page.goto(docUrl);
  await expect(page.getByRole('heading', { name: 'Access denied' })).toBeVisible();
});
