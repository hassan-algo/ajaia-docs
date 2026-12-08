import { test, expect } from '@playwright/test';

async function signIn(page, name) {
  await page.goto('/');
  await page.getByRole('button', { name: new RegExp(name) }).click();
  await expect(page.locator('.profile-btn')).toBeVisible();
}

const status = async (page, id) => (await page.request.get(`/api/documents/${id}`)).status();

test('delete: confirm dialog, Undo brings it back; deleting from the editor returns to the list and removes it', async ({
  page,
}) => {
  test.setTimeout(45_000);
  await signIn(page, 'Alice Owner');
  const id = (await (await page.request.post('/api/documents', { data: { title: 'Scratch to delete' } })).json()).document.id;
  await page.reload();
  const card = page.locator('.doc-grid > li', { hasText: 'Scratch to delete' });
  await expect(card).toBeVisible();

  // From the card's menu: Cancel keeps it; Delete hides it; Undo restores it and nothing is deleted.
  await card.getByRole('button', { name: 'More actions for Scratch to delete' }).click();
  await page.getByRole('menuitem', { name: 'Delete' }).click();
  const dialog = page.getByRole('dialog', { name: 'Delete this document?' });
  await expect(dialog).toBeVisible();
  await dialog.getByRole('button', { name: 'Cancel' }).click();
  await expect(card).toBeVisible();

  await card.getByRole('button', { name: 'More actions for Scratch to delete' }).click();
  await page.getByRole('menuitem', { name: 'Delete' }).click();
  await dialog.getByRole('button', { name: 'Delete' }).click();
  await expect(card).toHaveCount(0);
  await page.getByRole('button', { name: 'Undo' }).click();
  await expect(card).toBeVisible();
  await page.waitForTimeout(5500);
  await expect.poll(() => status(page, id)).toBe(200); // poll: a socket idle past the server's keep-alive can reset once

  // From the editor: back to the list, gone after the Undo window.
  await card.locator('a.doc-card').click();
  await expect(page.getByLabel('Document title')).toHaveValue('Scratch to delete');
  await page.getByRole('button', { name: 'Delete document' }).click();
  await page.getByRole('dialog', { name: 'Delete this document?' }).getByRole('button', { name: 'Delete' }).click();
  await expect(page).toHaveURL(/#\/$/);
  await expect(page.getByRole('heading', { name: /My documents/ })).toBeVisible();
  await expect(card).toHaveCount(0);
  await expect.poll(() => status(page, id), { timeout: 10_000 }).toBe(404);
});
