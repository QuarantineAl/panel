// Accounts for programs for real: browser, panel, agents and database. Only
// the login, GitHub and the servers behind the agents are pretended.
import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Page } from '@playwright/test';
import { startDev } from '../scripts/dev.mjs';

let dev: Awaited<ReturnType<typeof startDev>>;
test.beforeAll(async () => { dev = await startDev({ port: 4500 + 10 * test.info().parallelIndex }); dev.servers.dev.report.access = 'manage'; });
test.afterAll(() => dev?.stop());
const SLOW = { timeout: 20_000 };
const side = (page: Page) => page.getByRole('complementary');
const axe = async (page: Page) => {
  await page.waitForFunction(() => document.getAnimations().every((one) => one.effect?.getTiming().iterations === Infinity || one.playState !== 'running'));
  expect((await new AxeBuilder({ page }).analyze()).violations.map(({ id, nodes }) => `${id} ${nodes[0].html}`)).toEqual([]);
};

test('a program is added, gets a role, and is removed; the history has it all', async ({ page }) => {
  const problems: string[] = [];
  page.on('pageerror', (error) => problems.push(error.message));
  page.on('console', (message) => { if (message.type() === 'error') problems.push(message.text()); });
  await page.goto(`${dev.url}/servers`);
  await page.getByLabel('Your organization on GitHub').fill('QualiSoft');
  await page.getByRole('button', { name: 'Connect GitHub' }).click();
  await expect(page.getByText('Connected to QualiSoft/platform')).toBeVisible(SLOW);

  await page.goto(`${dev.url}/programs?server=dev`);
  await expect(page.locator('[data-program]')).toHaveCount(3, SLOW);
  await axe(page);
  await page.getByRole('button', { name: 'Add a program' }).click();
  await side(page).getByLabel('Name').fill('report-bot');
  await side(page).getByLabel('What it may do').selectOption({ label: 'Use Billing' });
  await side(page).getByLabel('Who uses it').selectOption({ label: 'Billing' });
  await axe(page);
  await side(page).getByRole('button', { name: 'Add to dev' }).click();
  await expect(side(page)).toContainText('MACHINE_CLIENT_SECRET_REPORT_BOT', SLOW);
  await expect(side(page)).toContainText('quarantine machine show report-bot');
  await expect(page.locator('[data-program="report-bot"]')).toContainText('billing:access');

  await side(page).getByLabel('Staff').click();
  await expect(page.locator('[data-program="report-bot"]')).toContainText('portal:staff', SLOW);
  await side(page).getByRole('button', { name: 'Remove from dev…' }).click();
  await side(page).getByLabel(/^Type/).fill('report-bot');
  await side(page).getByRole('button', { name: 'Remove from dev', exact: true }).hover(); // red, and still readable
  await axe(page);
  await side(page).getByRole('button', { name: 'Remove from dev', exact: true }).click();
  await expect(page.getByText('report-bot is removed from dev.')).toBeVisible(SLOW);
  await expect(page.locator('[data-program]')).toHaveCount(3);

  await page.getByRole('link', { name: 'History' }).click();
  const lines = page.getByRole('listitem');
  await expect(lines.nth(0)).toContainText('Removed the program report-bot');
  await expect(lines.nth(1)).toContainText('Gave the program report-bot portal:staff in portal');
  await expect(lines.nth(2)).toContainText('Added the program report-bot with billing:access, used by Billing');
  expect(problems).toEqual([]);
});

test('on a phone: the list, one program, and back', async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 812 });
  await page.goto(`${dev.url}/programs?server=dev`);
  await page.locator('[data-program="old-import"] button').click(SLOW);
  await expect(side(page)).toContainText('It is not saved on dev');
  await axe(page);
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(375);
  await page.keyboard.press('Escape');
  await expect(page.locator('[data-program="old-import"] button')).toBeFocused();
});
