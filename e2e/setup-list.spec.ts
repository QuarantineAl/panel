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

test('connecting GitHub, from nothing to the first save', async ({ page }) => {
  const { world, report } = dev.servers.prod;
  const shot = async (name: string) => { if (process.env.SHOTS) await page.screenshot({ path: `${process.env.SHOTS}/connect-${name}.png`, fullPage: true }); };
  report.access = 'manage';
  Object.assign(world.setup, { fresh: true, git: 'local', app: '', repository: '', job: null });
  world.stepMs = 1_500;
  dev.github.stepMs = 800;
  await page.setViewportSize({ width: 1440, height: 1000 });
  await page.goto(`${dev.url}/?server=prod`);
  await page.getByRole('button', { name: 'Connect GitHub' }).click({ timeout: 20_000 });
  await page.getByLabel('Your organization on GitHub').fill('QualiSoft');
  await expect(page.getByRole('link', { name: 'Create it on GitHub' })).toHaveAttribute('href', /template_name=platform-starter/);
  await page.waitForTimeout(1_500);
  await shot('1');
  expect((await new AxeBuilder({ page }).analyze()).violations.map(({ id, nodes }) => `${id} ${nodes[0].html}`)).toEqual([]);

  world.refuse = 'the repository is public. Make it private on GitHub first: it describes your servers';
  await page.getByRole('button', { name: 'Connect prod' }).click(); // GitHub, and back
  await expect(page.getByRole('alert').filter({ hasText: 'The repository is public' })).toBeVisible({ timeout: 20_000 });
  await shot('2-refused');
  await page.setViewportSize({ width: 390, height: 900 });
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  await page.waitForTimeout(600);
  await shot('2-phone');
  await page.setViewportSize({ width: 1440, height: 1000 });
  world.refuse = '';
  await page.getByRole('button', { name: 'Check again' }).click();
  await expect(page.getByText('Starting the runners')).toBeVisible({ timeout: 20_000 });
  await shot('2-running');

  // A closed browser changes nothing: it goes on where the server is.
  await page.goto('about:blank');
  await page.goto(`${dev.url}/?server=prod`);
  await page.getByRole('button', { name: 'Connect the panel' }).click({ timeout: 20_000 });
  await expect(page.getByRole('heading', { name: 'Saving the files of this server' })).toBeVisible({ timeout: 20_000 });
  await page.waitForTimeout(1_000);
  await shot('3-saving');
  await expect(page.getByRole('listitem', { name: 'GitHub', exact: true })).toContainText('QualiSoft/platform', { timeout: 20_000 });
  await expect(page.getByRole('button', { name: 'Connect the panel' })).toHaveCount(0);
  await shot('4-done');
  expect([...dev.github.runs.values()].filter((run: any) => run.inputs.action === 'first-save')).toHaveLength(1);

  await page.goto(`${dev.url}/history`);
  // Nobody looked at how the run ended. The panel does, now and then.
  await expect(async () => { await page.reload(); await expect(page.getByText('Saved the files of this server on GitHub')).toBeVisible({ timeout: 1_000 }); }).toPass({ timeout: 40_000 });
  await expect(page.getByText('Created the app of prod on GitHub')).toBeVisible();
});
