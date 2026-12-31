// What a new server shows on its first day.
import AxeBuilder from '@axe-core/playwright';
import { expect, test } from '@playwright/test';
import { startDev } from '../scripts/dev.mjs';

let dev: Awaited<ReturnType<typeof startDev>>;
test.beforeAll(async () => { dev = await startDev({ port: 4500 + 10 * test.info().parallelIndex }); });
test.afterAll(() => dev?.stop());

test('a new server says what is left to do; the others do not', async ({ page }) => {
  const { world, report } = dev.servers.prod;
  report.access = 'manage';
  Object.assign(world.setup, { fresh: true, git: 'local', repository: '', email: false, backup: { state: 'off', last: '', public_key: '' } });
  await page.goto(`${dev.url}/?server=prod`);
  const list = page.getByRole('region', { name: 'Finish setting up QualiSoft' });
  await expect(list.getByRole('listitem')).toHaveCount(5, { timeout: 20_000 });
  await expect(list).toContainText('only copy of its settings');
  await expect(list).toContainText('sudo quarantine panel access view', { timeout: 20_000 });
  await page.waitForFunction(() => document.getAnimations().every((one) => one.effect?.getTiming().iterations === Infinity || one.playState !== 'running'));
  expect((await new AxeBuilder({ page }).analyze()).violations.map(({ id, nodes }) => `${id} ${nodes[0].html}`)).toEqual([]);
  for (const [name, width, scheme] of [['wide', 1440, 'light'], ['phone', 390, 'dark']] as const) {
    await page.setViewportSize({ width, height: 900 });
    await page.emulateMedia({ colorScheme: scheme });
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
    await page.waitForTimeout(600); // the side bar leaves
    if (process.env.SHOTS) await page.screenshot({ path: `${process.env.SHOTS}/setup-${name}.png`, fullPage: true });
  }
  await page.goto(`${dev.url}/?server=dev`);
  await expect(page.locator('[data-node="postgres"]')).toBeVisible({ timeout: 20_000 });
  await expect(list).toHaveCount(0);
});
