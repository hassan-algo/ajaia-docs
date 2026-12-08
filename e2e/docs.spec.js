import { test, expect } from '@playwright/test';

async function signIn(page, name) {
  await page.goto('/');
  await page.getByRole('button', { name: new RegExp(name) }).click();
  await expect(page.locator('.profile-btn')).toBeVisible();
}

async function switchUser(page, email) {
  await page.locator('.profile-btn').click();
  await page.getByRole('dialog', { name: 'Account' }).locator(`[data-email="${email}"]`).click();
  await expect(page.locator('.profile-btn')).toHaveAttribute('data-email', email);
}

function section(page, title) {
  return page.locator('section', { has: page.getByRole('heading', { name: new RegExp(title) }) });
}

test('create, format, rename, autosave and reload: content persists', async ({ page }) => {
  await signIn(page, 'Alice Owner');
  await page.getByRole('button', { name: 'New document', exact: true }).click();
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
  // .txt/.md show a preview before the document is created
  const preview = page.getByRole('dialog', { name: 'Import preview' });
  await expect(preview).toBeVisible();
  await expect(preview.frameLocator('iframe').locator('h1')).toHaveText('Meeting notes');
  await preview.getByRole('button', { name: 'Create document' }).click();
  await expect(page.getByLabel('Document title')).toHaveValue('meeting-notes');
  await expect(page.locator('.prose h1')).toHaveText('Meeting notes');
  await expect(page.locator('.prose ul li strong')).toHaveText('Decision:');

  await page.goto('/');
  await page.locator('input[type=file]').setInputFiles({ name: 'photo.png', mimeType: 'image/png', buffer: Buffer.from('x') });
  await expect(page.getByText(/Unsupported file type/)).toBeVisible();
});

test('share with Bob: it appears under "Shared with me"; Carol gets access denied', async ({ page }) => {
  await signIn(page, 'Alice Owner');
  await page.getByRole('button', { name: 'New document', exact: true }).click();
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
  // Bob's default list mixes in what is shared with him, with who shared it and his role.
  const card = section(page, 'My documents').locator('.doc-card', { hasText: 'Launch checklist' });
  await expect(card).toBeVisible();
  await expect(card).toContainText('Shared by Alice Owner');
  await expect(card).toContainText('Can edit');
  await page.getByRole('radio', { name: /Owned by me/ }).click();
  await expect(section(page, 'Owned by me').getByText('Launch checklist')).toHaveCount(0);
  await page.getByRole('radio', { name: /Shared with me/ }).click();
  const shared = section(page, 'Shared with me');
  await expect(shared.getByText('Launch checklist')).toBeVisible();
  await page.getByLabel('Search documents').fill('launch');
  await expect(shared.getByText('Launch checklist')).toBeVisible();
  await shared.getByText('Launch checklist').click();
  await expect(page.locator('.prose')).toContainText('Only Alice and Bob should see this.');
  await expect(page.getByText(/Shared with you by alice@demo.com/)).toBeVisible();

  await switchUser(page, 'carol@demo.com');
  await page.goto(docUrl);
  await expect(page.getByRole('heading', { name: "This document hasn't been shared with you" })).toBeVisible();
});

test('search filters the list; find in document highlights matches', async ({ page }) => {
  await signIn(page, 'Alice Owner');
  await page.getByRole('button', { name: 'New document', exact: true }).click();
  await page.getByLabel('Document title').fill('Zebra findings');
  await page.locator('.prose').click();
  await page.keyboard.type('alpha beta alpha gamma alpha');
  await expect(page.getByText('All changes saved')).toBeVisible({ timeout: 10_000 });

  await page.getByRole('button', { name: 'Find in document' }).click();
  await page.getByRole('searchbox', { name: 'Find in document' }).fill('alpha');
  await expect(page.getByText('1 of 3')).toBeVisible();
  await expect(page.locator('.find-hit')).toHaveCount(3);
  await page.getByRole('button', { name: 'Next match' }).click();
  await expect(page.getByText('2 of 3')).toBeVisible();

  await page.goto('/');
  const mine = section(page, 'My documents');
  await expect(mine.getByText('Zebra findings')).toBeVisible();
  await page.getByLabel('Search documents').fill('zebra');
  await expect(mine.getByText('Zebra findings')).toBeVisible();
  await page.getByLabel('Search documents').fill('no-such-document-xyz');
  await expect(mine.getByText('Zebra findings')).toHaveCount(0);
  await expect(mine.getByText(/No matches/)).toBeVisible();
});

test('download menu exports Markdown; cards preview the text and mark shared docs', async ({ page }) => {
  await signIn(page, 'Alice Owner');
  await page.getByRole('button', { name: 'New document', exact: true }).click();
  await page.getByLabel('Document title').fill('Export me');
  await page.locator('.prose').click();
  await page.keyboard.type('Export body text for the preview');
  await expect(page.getByText('All changes saved')).toBeVisible({ timeout: 10_000 });

  await page.getByRole('button', { name: 'Download', exact: true }).click();
  const [download] = await Promise.all([
    page.waitForEvent('download'),
    page.getByRole('menuitem', { name: /Markdown/ }).click(),
  ]);
  expect(download.suggestedFilename()).toMatch(/\.md$/);

  await page.getByLabel('Email to share with').fill('bob@demo.com');
  await page.getByRole('complementary').getByRole('button', { name: 'Add person' }).click();
  await expect(page.locator('.share-list').getByText('bob@demo.com')).toBeVisible();

  await page.goto('/');
  const card = section(page, 'My documents').locator('.doc-card', { hasText: 'Export me' });
  await expect(card).toContainText('Export body text for the preview');
  await expect(card).toContainText('Shared');
});

test.describe('phone (390px)', () => {
  test.use({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });

  test('bottom nav, toolbar docked at the bottom, share as a sheet, no sideways scroll', async ({ page }) => {
    const noOverflow = async () =>
      expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);
    await signIn(page, 'Alice Owner');
    const nav = page.getByRole('navigation', { name: 'Documents' });
    await expect(nav).toBeVisible();
    await noOverflow();
    // Tab bar switches between the two lists
    await nav.getByRole('button', { name: /Shared/ }).click();
    await expect(page.getByRole('heading', { name: /Shared with me/ })).toBeVisible();
    await expect(page.getByRole('heading', { name: /My documents/ })).toBeHidden();
    await nav.getByRole('button', { name: /My docs/ }).click();
    await expect(page.getByRole('heading', { name: /My documents/ })).toBeVisible();

    await nav.getByRole('button', { name: 'New document' }).click();
    const toolbar = page.getByRole('toolbar', { name: 'Formatting' });
    const tb = await toolbar.boundingBox();
    expect(tb.y + tb.height).toBeGreaterThan(780);
    const bold = await page.getByRole('button', { name: /^Bold/ }).boundingBox();
    expect(bold.height).toBeGreaterThanOrEqual(44);
    await noOverflow();

    // Actions live in a bottom sheet behind the ⋯ button
    await page.getByRole('button', { name: 'Document actions' }).click();
    const actions = page.getByRole('dialog', { name: 'Document actions' });
    await expect(actions).toBeVisible();
    await expect(actions.getByRole('link', { name: /Word document/ })).toHaveAttribute('href', /format=docx/);
    await expect(actions.getByRole('link', { name: /Markdown/ })).toBeVisible();
    await actions.getByRole('button', { name: /^Share/ }).click();
    await expect(actions).toHaveCount(0);

    const sheet = page.getByRole('dialog', { name: 'Share' });
    await expect(sheet).toBeVisible();
    expect((await sheet.boundingBox()).width).toBeLessThanOrEqual(390);
    const fontSize = await page.getByLabel('Email to share with').evaluate((el) => parseFloat(getComputedStyle(el).fontSize));
    expect(fontSize).toBeGreaterThanOrEqual(16);
    await sheet.getByRole('radio', { name: 'View only' }).click();
    await expect(sheet.getByRole('radio', { name: 'View only' })).toHaveAttribute('aria-checked', 'true');
    await page.getByLabel('Email to share with').fill('bob@demo.com');
    await sheet.getByRole('button', { name: 'Add person' }).click();
    await expect(sheet.locator('.share-list').getByText('bob@demo.com')).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(sheet).toHaveCount(0);
    await noOverflow();
  });
});

for (const [label, viewport] of [
  ['desktop', { width: 1280, height: 800 }],
  ['phone', { width: 390, height: 844 }],
]) {
  test(`formatting toolbar stays on screen while scrolling a long document (${label})`, async ({ page }) => {
    await page.setViewportSize(viewport);
    await signIn(page, 'Alice Owner');
    const created = await page.evaluate(async () => {
      const body = Array.from({ length: 80 }, (_, i) => `<p>Paragraph ${i + 1} of a long document.</p>`).join('');
      const r = await fetch('/api/documents', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ title: 'Long document', content: body }),
      });
      return (await r.json()).document.id;
    });
    await page.goto(`/#/doc/${created}`);
    await expect(page.locator('.prose p').last()).toHaveText('Paragraph 80 of a long document.');
    await page.mouse.wheel(0, 4000);
    await page.waitForTimeout(300);
    // Phones scroll the editor area (the page itself stays put); desktop scrolls the window.
    expect(await page.evaluate(() => Math.max(window.scrollY, document.querySelector('.doc-layout').scrollTop))).toBeGreaterThan(1000);
    const box = await page.getByRole('toolbar', { name: 'Formatting' }).boundingBox();
    expect(box.y).toBeGreaterThanOrEqual(0);
    expect(box.y + box.height).toBeLessThanOrEqual(viewport.height + 1);
    await expect(page.getByRole('button', { name: /^Bold/ })).toBeInViewport();
  });
}

test('profile menu: shows the account, switches account, Esc closes, signs out', async ({ page }) => {
  await signIn(page, 'Alice Owner');
  const btn = page.getByRole('button', { name: 'Account: Alice Owner' });
  await btn.click();
  const menu = page.getByRole('dialog', { name: 'Account' });
  await expect(menu.getByText('alice@demo.com')).toBeVisible();
  await expect(menu.locator('[data-email="bob@demo.com"]')).toBeFocused();
  await page.keyboard.press('Escape');
  await expect(menu).toHaveCount(0);
  await expect(btn).toBeFocused();
  await switchUser(page, 'bob@demo.com');
  await page.getByRole('button', { name: 'Account: Bob Collaborator' }).click();
  await page.getByRole('dialog', { name: 'Account' }).getByRole('button', { name: 'Sign out' }).click();
  await expect(page.getByRole('heading', { name: 'Sign in' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Sign out' })).toHaveCount(0);
});

test.describe('phone profile sheet', () => {
  test.use({ viewport: { width: 390, height: 844 }, hasTouch: true });
  test('opens as a bottom sheet above the tab bar and signs out', async ({ page }) => {
    await signIn(page, 'Alice Owner');
    await page.getByRole('button', { name: 'Account: Alice Owner' }).click();
    const sheet = page.getByRole('dialog', { name: 'Account' });
    await expect(sheet).toHaveClass(/sheet/);
    const out = sheet.getByRole('button', { name: 'Sign out' });
    const box = await out.boundingBox();
    expect(box.height).toBeGreaterThanOrEqual(44);
    await out.click();
    await expect(page.getByRole('heading', { name: 'Sign in' })).toBeVisible();
  });
});

test('theme toggle on the sign-in screen switches to dark and survives a reload', async ({ page }) => {
  await page.goto('/');
  const root = page.locator('html');
  await page.getByRole('button', { name: 'Dark theme' }).click();
  await expect(root).toHaveAttribute('data-theme', 'dark');
  await page.reload();
  await expect(root).toHaveAttribute('data-theme', 'dark');
  await expect(page.getByRole('button', { name: 'Dark theme' })).toHaveAttribute('aria-pressed', 'true');
  await page.getByRole('button', { name: 'Light theme' }).click();
  await expect(root).toHaveAttribute('data-theme', 'light');
  await page.getByRole('button', { name: 'System theme' }).click();
  await expect(root).toHaveAttribute('data-theme-pref', 'system');
});

test.describe('phone: closing a popup does not tap what is behind it', () => {
  test.use({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });
  test('tapping the backdrop over a doc card or the back button only closes the sheet', async ({ page }) => {
    await signIn(page, 'Alice Owner');
    await page.locator('.nav-new').click();
    await expect(page.locator('.prose')).toBeVisible();
    const docHash = new URL(page.url()).hash;

    // Document actions sheet: tap the backdrop right over the Back button.
    const back = await page.getByRole('link', { name: 'Back to documents' }).boundingBox();
    await page.getByRole('button', { name: 'Document actions' }).click();
    await expect(page.getByRole('dialog', { name: 'Document actions' })).toBeVisible();
    await page.touchscreen.tap(back.x + back.width / 2, back.y + back.height / 2);
    await expect(page.getByRole('dialog', { name: 'Document actions' })).toBeHidden();
    await page.waitForTimeout(500);
    expect(new URL(page.url()).hash).toBe(docHash);

    // Profile sheet on the home list: tap the backdrop right over a document card.
    await page.getByRole('link', { name: 'Back to documents' }).click();
    const card = page.locator('.doc-card').first();
    await expect(card).toBeVisible();
    const box = await card.boundingBox();
    await page.locator('.profile-btn').click();
    await expect(page.getByRole('dialog', { name: 'Account' })).toBeVisible();
    // Near the card's top edge: the card sits lower now (filter chips), and its centre can be under the sheet itself.
    await page.touchscreen.tap(box.x + box.width / 2, box.y + 12);
    await expect(page.getByRole('dialog', { name: 'Account' })).toBeHidden();
    await page.waitForTimeout(500);
    expect(new URL(page.url()).hash).toMatch(/^#?\/?$/);
    await expect(page.locator('.prose')).toHaveCount(0);
  });
});
