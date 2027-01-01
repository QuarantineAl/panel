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
  await expect(list.getByRole('listitem')).toHaveCount(6, { timeout: 20_000 });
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

test('email, backups and what can wait', async ({ page }) => {
  const { world, report } = dev.servers.prod;
  const shot = async (name: string) => { if (process.env.SHOTS) await page.screenshot({ path: `${process.env.SHOTS}/steps-${name}.png`, fullPage: true }); };
  const fits = async () => expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  const clean = async () => expect((await new AxeBuilder({ page }).analyze()).violations.map(({ id, nodes }) => `${id} ${nodes[0].html}`)).toEqual([]);
  const row = (name: string) => page.getByRole('listitem', { name, exact: true });
  report.access = 'manage';
  for (const c of report.components) if (['tools', 'apps'].includes(c.category)) Object.assign(c, { wanted: false, services: [], containers: [] });
  Object.assign(world, { stepMs: 1_500, refuse: '' });
  Object.assign(world.setup, { fresh: true, git: 'saved', repository: 'QualiSoft/platform', email: false, job: null, backup: { state: 'off', last: '', public_key: '' } });
  dev.github.stepMs = 500;
  await page.setViewportSize({ width: 1440, height: 1000 });
  await page.goto(`${dev.url}/servers`);
  await page.getByLabel(/organization/i).fill('QualiSoft');
  await page.getByRole('button', { name: 'Connect GitHub' }).click();
  await expect(page.getByText('Connected to QualiSoft/platform')).toBeVisible({ timeout: 20_000 });
  await page.goto(`${dev.url}/?server=prod`);

  // Email: on prod, its name and what comes along.
  await page.getByRole('button', { name: 'Set up Email' }).click({ timeout: 20_000 });
  await page.getByLabel('Address of the mail server').fill('smtp.example.com');
  await page.getByLabel('Name to sign in').fill('mailer');
  await page.getByLabel('Password').fill('a-mail-password');
  await page.getByLabel('Sender', { exact: true }).fill('hello@qualisoft.example');
  await page.getByLabel('Type prod to confirm').fill('prod');
  await expect(page.getByRole('button', { name: 'Test and save' })).toBeEnabled({ timeout: 20_000 });
  await page.waitForTimeout(1_500);
  await shot('email'); await fits(); await clean();
  await page.getByRole('button', { name: 'Test and save' }).click();
  await expect(page.getByText('Setting up email')).toBeVisible({ timeout: 20_000 });
  await expect(row('Email')).toContainText('Invitations are sent', { timeout: 30_000 });
  expect(world.mailPassword).toBe('a-mail-password');
  await page.getByRole('button', { name: 'Send me a test message' }).click();
  await expect(page.getByText('Sent. Look in your inbox')).toBeVisible({ timeout: 20_000 });

  // Backups: refused, then one that must let the server in first.
  await page.getByRole('button', { name: 'Set up Backups' }).click();
  await page.getByLabel('Address', { exact: true }).fill('https://backup.example.com:8000/prod');
  await shot('backups');
  world.refuse = 'the storage did not work: 401 Unauthorized';
  await page.getByRole('button', { name: 'Start backups' }).click();
  await expect(page.getByRole('alert').filter({ hasText: '401 Unauthorized' })).toBeVisible({ timeout: 20_000 });
  world.refuse = '';
  await page.getByLabel('Kind of storage').selectOption('sftp');
  await page.getByLabel('Address', { exact: true }).fill('10.0.0.1');
  await page.getByLabel('User').fill('backup');
  await page.getByLabel('Folder').fill('/srv/backups/prod');
  await page.getByRole('button', { name: 'Start backups' }).click();
  await expect(page.getByText('ssh-ed25519')).toBeVisible({ timeout: 20_000 });
  await page.waitForTimeout(500);
  await shot('backups-key'); await clean();
  await page.setViewportSize({ width: 390, height: 900 });
  await page.waitForTimeout(600);
  await fits(); await shot('backups-phone');
  await page.setViewportSize({ width: 1440, height: 1000 });
  world.stepMs = 3_000; // the page looks every 2 seconds
  await page.getByRole('button', { name: 'I added it' }).click();
  await expect(page.getByText('Making the first backup')).toBeVisible({ timeout: 20_000 });
  await expect(row('Backups')).toContainText('The last one was', { timeout: 20_000 });

  // Apps: chosen here, switched beside the map.
  await page.getByRole('button', { name: 'Choose First apps' }).click();
  await page.waitForTimeout(500);
  await shot('apps'); await clean();
  await page.getByRole('button', { name: /^Vaultwarden/ }).first().click();
  await expect(page.getByRole('complementary', { name: 'Details' }).getByText('about 70 MB')).toBeVisible();
  await shot('apps-open');

  // What is left can wait, and the map says what is missing.
  Object.assign(world.setup, { backup: { state: 'off', last: '', public_key: '' }, job: null });
  await page.reload();
  await page.route('**/*', (route) => (route.request().method() === 'POST' ? route.abort() : route.fallback()));
  const wait = page.getByRole('button', { name: 'Later: Backups' });
  await wait.focus();
  await page.keyboard.press('Enter');
  await expect(row('Backups').getByRole('alert')).toContainText('Check your connection', { timeout: 20_000 });
  await expect(row('Backups')).toBeFocused();
  await page.waitForTimeout(1_500); // the map comes in
  await shot('not-set-aside'); await clean();
  await page.unroute('**/*');
  for (const name of ['Backups', 'First apps', 'Second server']) {
    const later = page.getByRole('button', { name: `Later: ${name}` });
    if (await later.waitFor({ timeout: 10_000 }).then(() => true, () => false)) await later.click();
    if (name === 'Backups') { await expect(row(name)).toContainText('Set aside'); await shot('later'); }
  }
  await expect(page.getByRole('heading', { name: 'Finish setting up QualiSoft' })).toHaveCount(0, { timeout: 20_000 });
  await page.waitForTimeout(500);
  await shot('mark'); await clean();
  await page.getByRole('button', { name: 'No backups' }).click();
  await expect(page.getByRole('heading', { name: 'Finish setting up QualiSoft' })).toBeFocused();
  await page.getByRole('button', { name: 'Take up Backups' }).click();
  await expect(page.getByRole('button', { name: 'Set up Backups' })).toBeVisible({ timeout: 20_000 });
});
