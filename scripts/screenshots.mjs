// Captures README screenshots. Usage: BASE_URL=http://localhost:3000 node scripts/screenshots.mjs [outDir]
import { chromium } from '@playwright/test';

const base = process.env.BASE_URL || 'http://localhost:3000';
const out = process.argv[2] || 'docs/screenshots';
const browser = await chromium.launch(
  process.env.PW_CHROMIUM_PATH ? { executablePath: process.env.PW_CHROMIUM_PATH } : {},
);

async function shoot(viewport, prefix) {
  const ctx = await browser.newContext({ viewport, deviceScaleFactor: 2 });
  const page = await ctx.newPage();
  await page.goto(base);
  await page.getByRole('button', { name: /Alice Owner/ }).click();
  await page.getByText('My documents').waitFor();
  await page.screenshot({ path: `${out}/${prefix}1-documents.png` });
  await page.getByText('Welcome to Ajaia Docs').first().click();
  await page.locator('.prose h1').waitFor();
  await page.waitForTimeout(300);
  await page.screenshot({ path: `${out}/${prefix}2-editor-sharing.png` });
  await page.locator('#user-switch').selectOption('bob@demo.com');
  await page.getByText('Shared with me').waitFor();
  await page.waitForTimeout(300);
  await page.screenshot({ path: `${out}/${prefix}3-shared-with-me.png` });
  await ctx.close();
}
await shoot({ width: 1360, height: 860 }, '');
if (process.env.PHONE) await shoot({ width: 390, height: 844 }, 'phone-');
await browser.close();
