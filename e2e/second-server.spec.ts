// From one server to two: the command, the code, and the new server's files.
import AxeBuilder from '@axe-core/playwright';
import { expect, test } from '@playwright/test';
import { startDev } from '../scripts/dev.mjs';

let dev: Awaited<ReturnType<typeof startDev>>;
test.beforeAll(async () => { dev = await startDev({ port: 4600 + 10 * test.info().parallelIndex }); });
test.afterAll(() => dev?.stop());

test('a dev server beside prod, up to its first save', async ({ page }) => {
  const shot = async (name: string) => { if (process.env.SHOTS) await page.screenshot({ path: `${process.env.SHOTS}/second-${name}.png`, fullPage: true }); };
  const fits = async () => expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  const clean = async () => {
    await expect(page).toHaveTitle(/platform/); // each refresh of this page puts it in again
    expect((await new AxeBuilder({ page }).analyze()).violations.map(({ id, nodes }) => `${id} ${nodes[0].html}`)).toEqual([]);
  };
  await page.setViewportSize({ width: 1440, height: 1000 });
  await page.goto(`${dev.url}/servers`);
  await page.getByLabel(/organization/i).fill('QualiSoft');
  await page.getByRole('button', { name: 'Connect GitHub' }).click();
  await expect(page.getByText('Connected to QualiSoft/platform')).toBeVisible({ timeout: 20_000 });
  await expect(page.getByLabel('Its address')).toHaveCount(0); // there is a dev server
  await page.getByRole('button', { name: 'Remove dev' }).click();
  await page.getByRole('button', { name: 'Remove dev' }).click();

  await expect(page.getByLabel('Its address')).toHaveValue('dev.qualisoft.example', { timeout: 20_000 });
  await shot('1-address'); await clean();
  await page.getByLabel('Its address').fill('qualisoft.example');
  await page.getByRole('button', { name: 'Show the command' }).click();
  await expect(page.getByRole('alert').filter({ hasText: 'address of another server' })).toBeVisible({ timeout: 20_000 });
  await page.getByLabel('Its address').fill('dev.qualisoft.example');
  await page.getByRole('button', { name: 'Show the command' }).click();
  await expect(page.locator('code', { hasText: '--setup --version 1.42.0 --join' })).toContainText('--domain dev.qualisoft.example', { timeout: 20_000 });
  const codes = page.locator('code', { hasText: /^[A-Z2-9]{4}(-[A-Z2-9]{4}){3}$/ });
  const old = (await codes.textContent())!;
  await shot('2-command'); await clean();
  await page.setViewportSize({ width: 390, height: 900 });
  await page.waitForTimeout(600);
  await fits(); await shot('2-phone');
  await page.setViewportSize({ width: 1440, height: 1000 });
  await page.getByRole('button', { name: 'Make a new code' }).click();
  await expect(codes).not.toHaveText(old, { timeout: 20_000 });

  // The new server: `quarantine setup` asks again after a code that is too old.
  const { world, report, joinPanel } = dev.servers.dev;
  report.access = 'manage';
  Object.assign(world.setup, { fresh: true, git: 'local', app: '', repository: '', email: false, job: null, backup: { state: 'off', last: '', public_key: '' } });
  Object.assign(world, { stepMs: 500, refuse: '' });
  dev.github.stepMs = 400;
  expect(await joinPanel(old)).toBe(403);
  expect(await joinPanel((await codes.textContent())!)).toBe(200);
  await expect(page.getByRole('heading', { name: 'dev has joined' })).toBeVisible({ timeout: 20_000 });
  await shot('3-joined'); await clean();
  await page.getByRole('link', { name: 'Finish setting up dev' }).click();

  // Its own app, for the same repository.
  await expect(page.getByRole('heading', { name: 'Finish setting up dev' })).toBeVisible({ timeout: 30_000 });
  await page.getByRole('button', { name: 'Connect GitHub' }).click();
  await expect(page.getByRole('listitem', { name: 'Create the repository' })).toContainText('QualiSoft/platform');
  await page.waitForTimeout(500);
  await shot('4-github'); await clean();
  await page.getByRole('button', { name: 'Connect dev' }).click(); // GitHub, and back
  const installed = page.getByRole('button', { name: 'I installed it' });
  if (await installed.waitFor({ timeout: 3_000 }).then(() => true, () => false)) await installed.click();
  await expect(page.getByRole('listitem', { name: 'GitHub', exact: true })).toContainText('QualiSoft/platform', { timeout: 30_000 });
  await expect.poll(() => [...dev.github.runs.values()].map((run: any) => `${run.inputs.action} ${run.inputs.environment}`), { timeout: 20_000 }).toEqual(['first-save dev']);
  await expect(page.getByRole('listitem', { name: 'Second server' })).toContainText('2 servers');
  await shot('5-saved');
});
