import { test, expect } from '@playwright/test';

async function signIn(page, name) {
  await page.goto('/');
  await page.getByRole('button', { name: new RegExp(name) }).click();
  await expect(page.locator('.profile-btn')).toBeVisible();
}

// What a tap at the centre of an element would hit: the element itself (or something inside it), not a bar on top.
const onTop = (loc) =>
  loc.evaluate((el) => {
    const r = el.getBoundingClientRect();
    const hit = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2);
    return !!hit && (hit === el || el.contains(hit));
  });

for (const width of [390, 412]) {
  test.describe(`phone ${width}px, dark`, () => {
    test.use({ viewport: { width, height: width === 412 ? 915 : 844 }, isMobile: true, hasTouch: true, colorScheme: 'dark' });

    test('doc ⋯ sheet: Delete is visible and not covered by the toolbar; one-row header', async ({ page }) => {
      await signIn(page, 'Alice Owner');
      await page.getByRole('navigation', { name: 'Documents' }).getByRole('button', { name: 'New document' }).click();
      const title = page.getByLabel('Document title');
      await expect(title).toBeVisible();
      await expect(page.getByRole('toolbar', { name: 'Formatting' })).toBeVisible();

      // One-row header: the title and the save dot share a row.
      const save = page.locator('.docbar .meta .save');
      const [tb, sb] = [await title.boundingBox(), await save.boundingBox()];
      expect(Math.abs(tb.y + tb.height / 2 - (sb.y + sb.height / 2))).toBeLessThan(8);

      await page.getByRole('button', { name: 'Document actions' }).click();
      const sheet = page.getByRole('dialog', { name: 'Document actions' });
      await expect(sheet).toBeVisible();
      await expect(page.getByRole('toolbar', { name: 'Formatting' })).toBeHidden();
      const del = sheet.getByRole('button', { name: 'Delete document' });
      await del.scrollIntoViewIfNeeded();
      await expect(del).toBeInViewport({ ratio: 1 });
      expect(await onTop(del)).toBe(true);
      await page.keyboard.press('Escape');
      await expect(sheet).toHaveCount(0);
      await expect(page.getByRole('toolbar', { name: 'Formatting' })).toBeVisible();
    });

    test("Bob's default list (My docs) shows a doc Alice shared with him", async ({ page }) => {
      await signIn(page, 'Alice Owner');
      const t = `Shared on phone ${width}`;
      const id = (await (await page.request.post('/api/documents', { data: { title: t } })).json()).document.id;
      expect((await page.request.post(`/api/documents/${id}/shares`, { data: { email: 'bob@demo.com', role: 'view' } })).ok()).toBe(true);
      await page.request.post('/api/logout');
      await signIn(page, 'Bob Collaborator');
      const card = page.locator('.doc-card', { hasText: t });
      await expect(page.getByRole('navigation', { name: 'Documents' }).getByRole('button', { name: /My docs/ })).toHaveAttribute('aria-current', 'page');
      await expect(card).toBeVisible();
      await expect(card).toContainText('Shared by Alice Owner');
      await expect(card).toContainText('View only');
    });

    test('profile sheet: last item is visible and not covered', async ({ page }) => {
      await signIn(page, 'Alice Owner');
      await page.locator('.profile-btn').click();
      const out = page.getByRole('menuitem', { name: /Sign out/ }).or(page.getByRole('button', { name: /Sign out/ }));
      await expect(out).toBeInViewport({ ratio: 1 });
      expect(await onTop(out)).toBe(true);
    });
  });
}
