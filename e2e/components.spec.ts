// Changing components for real: browser, panel, agents and database. Only the
// login, GitHub and the servers behind the agents are pretended.
import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Page } from '@playwright/test';
import { startDev } from '../scripts/dev.mjs';

let dev: Awaited<ReturnType<typeof startDev>>;
const problems: string[] = [];
test.describe.configure({ mode: 'serial' }); // the first one connects
test.beforeAll(async () => { dev = await startDev({ port: 4500 + 10 * test.info().parallelIndex }); dev.servers.prod.report.access = 'manage'; });
test.afterAll(() => dev?.stop());
test.beforeEach(({ page }) => {
  Object.assign(dev.github, { fail: null, unsaved: false, stepMs: 0, auto: true });
  problems.length = 0;
  page.on('pageerror', (error) => problems.push(error.message));
  page.on('console', (message) => { if (message.type() === 'error') problems.push(message.text()); });
});
const SLOW = { timeout: 20_000 };
const side = (page: Page) => page.getByRole('complementary');
const press = (page: Page, name: string | RegExp) => side(page).getByRole('button', { name, exact: typeof name === 'string' }).click();
async function open(page: Page, app: string, server = 'dev') {
  await page.goto(`${dev.url}/?server=${server}`);
  await expect(page.locator(`[data-node="${app}"]`)).toBeVisible(SLOW);
  await page.locator(`[data-node="${app}"]`).click();
}
const axe = async (page: Page) => {
  // The map draws itself first. The turning circle never ends.
  await page.waitForFunction(() => document.getAnimations().every((one) => one.effect?.getTiming().iterations === Infinity || one.playState !== 'running'));
  expect((await new AxeBuilder({ page }).analyze()).violations.map(({ id, nodes }) => `${id} ${nodes[0].html}`)).toEqual([]);
};

test('connects GitHub, which is asked for no right to write', async ({ page }) => {
  await open(page, 'listmonk');
  await expect(side(page)).toContainText('quarantine app remove listmonk', SLOW);
  await side(page).getByRole('link', { name: 'connect GitHub' }).click();
  await page.getByLabel('Your organization on GitHub').fill('QualiSoft');
  await axe(page);
  await page.getByRole('button', { name: 'Connect GitHub' }).click();
  await expect(page.getByText('Connected to QualiSoft/platform')).toBeVisible(SLOW);
  expect(dev.github.manifest.default_permissions).toEqual({ actions: 'write', metadata: 'read' });
  expect(problems).toEqual([]);
});

test('turns an app on: the steps, the map and the history', async ({ page }) => {
  Object.assign(dev.github, { stepMs: 1_500, unsaved: true });
  await open(page, 'portainer');
  await expect(side(page)).toContainText('the first visitor chooses its admin password', SLOW);
  await expect(side(page)).toContainText('2.4.0, the default');
  await press(page, 'Turn on');
  await expect(side(page).getByRole('heading', { name: 'Turning on' })).toBeVisible(SLOW);
  await expect(side(page)).toContainText('dev agrees', SLOW);
  await axe(page);
  await expect(side(page).getByRole('heading', { name: 'Turned on' })).toBeVisible(SLOW);
  await expect(page.locator('[data-node="portainer"]')).toHaveAttribute('data-s', 'running', SLOW);
  await page.getByRole('link', { name: 'History' }).click();
  await expect(page.getByRole('listitem').first()).toContainText('Turned on Portainer');
  expect(problems).toEqual([]);
});

test('turning off asks first; a version can go back to the default', async ({ page }) => {
  await open(page, 'uptime-kuma');
  await press(page, 'Change version…');
  await side(page).getByLabel('Version').fill('not a version');
  await expect(side(page).getByRole('button', { name: 'Change the version' })).toBeDisabled();
  await side(page).getByLabel('Version').fill('2.5.0');
  await axe(page);
  await press(page, 'Change the version');
  await expect(side(page).getByRole('heading', { name: 'Version changed' })).toBeVisible(SLOW);
  await expect(side(page).locator('.facts')).toContainText('2.5.0', SLOW);
  await press(page, 'Turn off…');
  await expect(side(page)).toContainText('Its data, roles and secrets stay');
  await press(page, 'Turn off on dev');
  await expect(side(page).getByRole('heading', { name: 'Turned off' })).toBeVisible(SLOW);
  expect(problems).toEqual([]);
});

test('a deploy that fails: why, and undo', async ({ page }) => {
  Object.assign(dev.github, { fail: 'deploy', error: 'ERROR: searxng is not healthy after 120 s' });
  await open(page, 'searxng');
  await press(page, 'Turn off…');
  await press(page, 'Turn off on dev');
  await expect(side(page).getByRole('alert')).toHaveText('searxng is not healthy after 120 s', SLOW);
  await expect(side(page)).toContainText('dev runs what it ran before, but git has the change');
  await axe(page);
  await page.reload();
  await page.locator('[data-node="searxng"]').click();
  dev.github.fail = null;
  await press(page, 'Undo');
  await expect(side(page).getByRole('heading', { name: 'Turned on' })).toBeVisible(SLOW);
  expect(problems).toEqual([]);
});

test('prod: shows what comes along, and wants its name', async ({ page }) => {
  await open(page, 'n8n', 'prod');
  await press(page, 'Turn off…');
  await expect(side(page)).toContainText('Send the backup alerts to Telegram (#212)', SLOW);
  const go = side(page).getByRole('button', { name: 'Turn off on prod' });
  await expect(go).toBeDisabled();
  await side(page).getByLabel(/^Type/).fill('n8n');
  await axe(page);
  await go.click();
  await expect(side(page).getByRole('heading', { name: 'Turned off' })).toBeVisible(SLOW);
  expect([...dev.github.runs.values()].at(-1).inputs).toMatchObject({ environment: 'prod', expect: '2'.repeat(40) });
  // Without the list, nothing can start.
  dev.servers.prod.world.pending = null;
  await open(page, 'listmonk', 'prod');
  await press(page, 'Turn on…');
  await side(page).getByLabel(/^Type/).fill('prod');
  await expect(side(page).getByRole('alert')).toContainText("can't be read", SLOW);
  await expect(side(page).getByRole('button', { name: 'Turn on on prod' })).toBeDisabled();
  expect(problems).toEqual([]);
});

test('SigNoz off and on, and a VPN that is not installed', async ({ page }) => {
  await open(page, 'signoz');
  await press(page, 'Turn off…');
  await expect(side(page)).toContainText('its alerts are silent');
  await axe(page);
  await press(page, 'Turn off on dev');
  await expect(side(page).getByRole('heading', { name: 'Turned off' })).toBeVisible(SLOW);
  await expect(page.locator('[data-node="signoz"]')).toHaveAttribute('data-s', 'off', SLOW);
  await expect(side(page)).toContainText('about 1.2 GB of memory');
  await press(page, 'Turn on');
  await expect(side(page).getByRole('heading', { name: 'Turned on' })).toBeVisible(SLOW);
  await page.locator('[data-node="vpn"]').click();
  await expect(side(page)).toContainText('quarantine vpn install');
  await axe(page);
  expect(problems).toEqual([]);
});

test('the side bar stays whole on the screen, its buttons too', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 640 });
  await open(page, 'postgres');
  await press(page, 'Change settings…');
  const save = page.getByRole('button', { name: 'Save on dev' });
  for (const to of [0, 10_000]) {
    await page.evaluate((y) => scrollTo(0, y), to);
    const card = await page.locator('aside .insp').boundingBox();
    expect(card!.y).toBeGreaterThanOrEqual(16);
    expect(card!.y + card!.height).toBeLessThanOrEqual(640 - 16);
    await expect(save).toBeInViewport({ ratio: 1 }); // without scrolling the bar itself
    // and it doesn't cover the field that is being filled in
    const field = await page.locator('aside :focus').boundingBox();
    expect(field!.y + field!.height).toBeLessThanOrEqual((await save.boundingBox())!.y);
  }
});

test('settings: a mistake is said at the field, the change is saved, and undone', async ({ page }) => {
  await open(page, 'postgres');
  await expect(side(page)).toContainText('30 seconds, the default', SLOW);
  await axe(page);
  await press(page, 'Change settings…');
  const field = side(page).getByLabel('Connections, all apps together');
  await expect(field).toHaveValue('150');
  await field.fill('5000');
  await expect(side(page)).toContainText('The highest is 1000.');
  await expect(side(page).getByRole('button', { name: 'Save on dev' })).toBeDisabled();
  await axe(page);
  await field.fill('300');
  await expect(side(page)).toContainText('Saving restarts Postgres');
  await side(page).getByLabel('Longest time for one query').selectOption('No limit');
  await press(page, 'Save on dev');
  await expect(side(page).getByRole('heading', { name: 'Settings changed' })).toBeVisible(SLOW);
  await expect(side(page).getByRole('definition').filter({ hasText: 'No limit' })).toBeVisible(SLOW);
  await axe(page);
  await press(page, 'Undo');
  await expect(side(page).getByRole('definition').filter({ hasText: /^150$/ })).toBeVisible(SLOW);
  await page.getByRole('link', { name: 'History' }).click();
  await expect(page.getByRole('listitem').first()).toContainText('300 → 150');
  await axe(page);
  expect(problems).toEqual([]);
});

test('a secret: typed, encrypted for the server, never shown, and put back', async ({ page }) => {
  const sent: string[] = [];
  page.on('request', (request) => sent.push(request.postData() ?? ''));
  const stored = () => dev.servers.dev.world.secrets.billing[1].value;
  await open(page, 'billing');
  await expect(side(page).getByRole('listitem').filter({ hasText: 'Mail password' })).toContainText('Not set', SLOW);
  await axe(page);
  await press(page, 'Set Mail password');
  const field = side(page).getByLabel('New value');
  await field.fill('with \\\\n in it');
  await expect(side(page)).toContainText('as a line break');
  await axe(page);
  await field.fill('hunter2 $x\n');
  await press(page, 'Save on dev');
  await expect(side(page).getByRole('heading', { name: 'Secret saved' })).toBeVisible(SLOW);
  await expect(side(page).getByRole('listitem').filter({ hasText: 'Mail password' })).toContainText('Set, changed here', SLOW);
  expect(stored()).toBe('hunter2 $x');
  expect(sent.join()).not.toContain('hunter2');
  expect(await page.content()).not.toContain('hunter2');
  await axe(page);
  await press(page, 'Undo');
  await expect.poll(stored, SLOW).toBe('');
  await page.getByRole('link', { name: 'History' }).click();
  await expect(page.getByRole('listitem').first()).toContainText('Put back the secret “Mail password” of Billing');
  expect(problems).toEqual([]);
});

test('waiting for a runner that is off: it can be stopped', async ({ page }) => {
  dev.github.auto = false;
  await open(page, 'notify');
  await press(page, 'Turn off…');
  await press(page, 'Turn off on dev');
  await expect(side(page)).toContainText("Waiting for dev's runner", SLOW);
  await page.keyboard.press('Escape');
  await expect(side(page)).toContainText('Changing now');
  await press(page, /^Notify/);
  await press(page, 'Stop it');
  await expect(side(page)).toContainText('It was stopped.', SLOW);
  await expect(side(page)).toContainText('Nothing was changed.');
  expect(problems).toEqual([]);
});

test("what the page can't change says why", async ({ page }) => {
  await open(page, 'postgres');
  await expect(side(page)).toContainText("The platform can't run without it");
  await page.locator('[data-node="garage"]').click();
  await expect(side(page)).toContainText("It can't be turned off while an app keeps files in it", SLOW);
  await expect(side(page).getByRole('button', { name: 'Turn off…' })).toHaveCount(0);
});

test('your own app: restarted, turned off and on again', async ({ page }) => {
  const shot = (name: string) => (process.env.SHOTS ? page.screenshot({ path: `${process.env.SHOTS}/${name}.png`, fullPage: true }) : null);
  await open(page, 'portal');
  await expect(side(page).getByRole('button', { name: 'Turn off…' })).toBeVisible(SLOW);
  await axe(page);
  await shot('own-on');
  await press(page, 'Restart');
  await expect(side(page).getByRole('status').filter({ hasText: 'Restarted' })).toBeVisible(SLOW);
  expect(dev.servers.dev.world.restarted).toEqual(['portal']);
  await axe(page);
  await shot('own-restarted');
  await press(page, 'Turn off…');
  await shot('own-off-asks');
  await press(page, 'Turn off on dev');
  await expect(side(page).getByRole('heading', { name: 'Turned off' })).toBeVisible(SLOW);
  await expect(page.locator('[data-node="portal"]')).toHaveAttribute('data-s', 'off', SLOW);
  await axe(page);
  await shot('own-off');
  await press(page, 'Turn on');
  await expect(side(page).getByRole('heading', { name: 'Turned on' })).toBeVisible(SLOW);
  await expect(page.locator('[data-node="portal"]')).toHaveAttribute('data-s', 'running', SLOW);
  await page.getByRole('link', { name: 'History' }).click();
  await expect(page.getByRole('listitem').nth(2)).toContainText('Restarted Client portal');
  expect(problems).toEqual([]);
});
