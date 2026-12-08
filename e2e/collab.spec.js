import { test, expect } from '@playwright/test';

// Two people on one shared document, each in their own browser context (separate cookies).
async function signIn(page, name) {
  await page.goto('/');
  await page.getByRole('button', { name: new RegExp(name) }).click();
  await expect(page.locator('.profile-btn')).toBeVisible();
}

async function typeAtEnd(page, text) {
  await page.locator('.prose').click();
  await page.keyboard.press('ControlOrMeta+End');
  await page.keyboard.type(text);
}

const savedContent = async (page, id) => (await (await page.request.get(`/api/documents/${id}`)).json()).document.content;

test("two editors: Bob's edit appears for Alice; overlapping edits raise the conflict banner, not data loss", async ({
  browser,
}) => {
  test.setTimeout(60_000);
  const aliceCtx = await browser.newContext();
  const bobCtx = await browser.newContext();
  const alice = await aliceCtx.newPage();
  const bob = await bobCtx.newPage();
  try {
    await signIn(alice, 'Alice Owner');
    await signIn(bob, 'Bob Collaborator');
    const created = await alice.request.post('/api/documents', {
      data: { title: 'Team notes', content: '<p>Agenda</p>' },
    });
    const id = (await created.json()).document.id;
    await alice.request.post(`/api/documents/${id}/shares`, { data: { email: 'bob@demo.com', role: 'edit' } });

    await alice.goto(`/#/doc/${id}`);
    await bob.goto(`/#/doc/${id}`);
    // Presence: each sees the other within a heartbeat or two.
    await expect(alice.getByText('Bob is editing')).toBeVisible({ timeout: 15_000 });
    await expect(bob.getByText('Alice is editing')).toBeVisible({ timeout: 15_000 });

    // Bob types; Alice (idle) gets it in place, with a note saying who changed it.
    await typeAtEnd(bob, ' - budget from Bob');
    await expect.poll(() => savedContent(bob, id), { timeout: 10_000 }).toContain('budget from Bob');
    await expect(alice.locator('.prose')).toContainText('budget from Bob', { timeout: 12_000 });
    await expect(alice.getByText(/Updated by/)).toContainText('Bob');

    // Overlap: Bob's tab misses Alice's save (its sync is paused), then Bob edits the old version.
    await bob.route('**/presence', (route) => route.abort());
    await bob.route(`**/api/documents/${id}`, (route) =>
      route.request().method() === 'GET' ? route.abort() : route.continue(),
    );
    await typeAtEnd(alice, ' - dates from Alice');
    await expect.poll(() => savedContent(alice, id), { timeout: 10_000 }).toContain('dates from Alice');
    await typeAtEnd(bob, ' - venue from Bob');
    const banner = bob.getByRole('alert').filter({ hasText: 'saved changes while you were editing' });
    await expect(banner).toBeVisible({ timeout: 10_000 });
    // Nothing was overwritten: Alice's save stands until Bob chooses.
    expect(await savedContent(alice, id)).toContain('dates from Alice');
    expect(await savedContent(alice, id)).not.toContain('venue from Bob');

    // Bob keeps his version on purpose; it is saved on top of Alice's and reaches her screen.
    await bob.unrouteAll();
    await banner.getByRole('button', { name: 'Keep mine' }).click();
    await expect(banner).toBeHidden();
    await expect.poll(() => savedContent(alice, id), { timeout: 10_000 }).toContain('venue from Bob');
    await expect(alice.locator('.prose')).toContainText('venue from Bob', { timeout: 12_000 });
  } finally {
    await aliceCtx.close();
    await bobCtx.close();
  }
});
