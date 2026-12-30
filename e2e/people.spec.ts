// Managing people for real: browser, panel, agent and database. Only the
// login and the servers behind the agents are pretended.
import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Page } from '@playwright/test';
import { startDev } from '../scripts/dev.mjs';
import { demoPeople } from '../scripts/fake-people.mjs';

let dev: Awaited<ReturnType<typeof startDev>>;
const problems: string[] = [];
test.beforeAll(async () => { dev = await startDev({ port: 4500 + 10 * test.info().parallelIndex }); });
test.afterAll(() => dev?.stop());
test.beforeEach(({ page }) => {
  for (const { world } of Object.values(dev.servers)) Object.assign(world, demoPeople());
  dev.login.person.body = JSON.parse(here);
  problems.length = 0;
  page.on('pageerror', (error) => problems.push(error.message));
  page.on('console', (message) => { if (message.type() === 'error') problems.push(message.text()); });
});
const ROLES = 'urn:zitadel:iam:org:project:1234:roles';
const here = JSON.stringify({ sub: 'user-1', [ROLES]: { 'panel:admin': {} } });

const SLOW = { timeout: 20_000 };
const row = (page: Page, email: string) => page.locator('[data-person]', { hasText: email });
const side = (page: Page) => page.getByRole('complementary');
const vpn = (page: Page) => side(page).getByLabel('Connect');
async function open(page: Page, server = 'dev') {
  await page.goto(`${dev.url}/people?server=${server}`);
  await expect(row(page, 'ben@qualisoft.example')).toBeVisible(SLOW);
  await expect(side(page)).toContainText('Anyone can make an account', SLOW); // the apps are read too
}

test('someone is added, gets and loses a role, and is removed; the history has it all', async ({ page }) => {
  const seen: string[] = [];
  page.on('response', async (response) => { if (response.url().startsWith(dev.url)) seen.push(await response.text().catch(() => '')); });
  await open(page);
  await page.getByRole('button', { name: 'Add a person' }).click();
  await side(page).getByLabel('Email').fill('zoe@qualisoft.example');
  await side(page).getByLabel('First name').fill('Zoë "Z"');
  await side(page).getByLabel('Last name').fill("O'Neil <b>");
  await side(page).getByLabel('Use Billing').check();
  await side(page).getByRole('button', { name: 'Add and send the email' }).click();
  await expect(side(page)).toContainText('the email is on its way to zoe@qualisoft.example', SLOW);
  await expect(side(page).getByRole('heading', { level: 2 })).toHaveText('Zoë "Z" O\'Neil <b>');
  await expect(side(page).getByLabel('Use Billing')).toBeChecked();
  await expect(row(page, 'zoe@')).toContainText('Billing (Use Billing)');

  await vpn(page).click();
  await expect(vpn(page)).toBeChecked(SLOW);
  await side(page).getByLabel('Use Billing').click();
  await expect(side(page).getByLabel('Use Billing')).not.toBeChecked(SLOW);
  expect(dev.servers.dev.world.people.find((p: any) => p.email.startsWith('zoe')).roles).toEqual([{ app: 'vpn', role: 'vpn:access' }]);

  await side(page).getByRole('button', { name: 'Remove from dev…' }).click();
  await side(page).getByLabel(/^Type/).fill('zoe@qualisoft.example');
  await side(page).getByRole('button', { name: 'Remove from dev', exact: true }).click();
  await expect(page.getByText('zoe@qualisoft.example is removed from dev.')).toBeVisible(SLOW);
  await expect(row(page, 'zoe@')).toHaveCount(0);

  await page.getByRole('link', { name: 'History' }).click();
  const lines = page.getByRole('listitem');
  await expect(lines.nth(0)).toContainText('Removed zoe@qualisoft.example');
  await expect(lines.nth(1)).toContainText('Took billing:access in billing from zoe@qualisoft.example');
  await expect(lines.nth(2)).toContainText('Gave zoe@qualisoft.example vpn:access in vpn');
  await expect(lines.nth(3)).toContainText('Added zoe@qualisoft.example with billing:access');
  await expect(lines.nth(0)).toContainText('alice@example.test on dev');
  expect(problems).toEqual([]);
  expect(seen.join('\n')).not.toMatch(/access-1|tok_|"token"/);
});

test('the agent stops in the middle of a change and comes back: the change happened once', async ({ page }) => {
  await open(page);
  const { dev: server } = dev.servers;
  await row(page, 'ben@').getByRole('button').click();
  await expect(vpn(page)).toBeChecked();
  server.world.delay = 3_000;
  const asked = server.world.asked.length;
  await vpn(page).click();
  await expect.poll(() => server.world.asked.length).toBeGreaterThan(asked);
  await server.stopAgent();
  await expect(vpn(page)).toBeChecked(); // still what was last known
  server.stopAgent = server.startAgent();
  await expect(vpn(page)).not.toBeChecked(SLOW);
  const ids = server.world.asked.filter((r: any) => r.op === 'person.revoke').map((r: any) => r.id);
  expect([ids.length, new Set(ids).size]).toEqual([2, 1]);
});

test('the role is taken away while the page is open: the next change is refused', async ({ page }) => {
  await open(page);
  await row(page, 'ben@').getByRole('button').click();
  dev.login.person.body = { sub: 'user-1' } as never;
  await vpn(page).click();
  await expect(side(page)).toContainText('You are not a panel admin any more', SLOW);
  await expect(vpn(page)).toBeChecked();
  expect(dev.servers.dev.world.asked.filter((r: any) => r.op === 'person.revoke')).toEqual([]);
  dev.login.person.body = JSON.parse(here);
  await page.goto(`${dev.url}/history`);
  await expect(page.getByRole('listitem').first()).toContainText('Not done');
});

test('a server that only lets the panel look', async ({ page }) => {
  await open(page, 'prod');
  await expect(page.getByRole('button', { name: 'Add a person' })).toHaveCount(0);
  await expect(side(page)).toContainText('quarantine panel access people');
});

test('everything with the keyboard', async ({ page }) => {
  await open(page);
  await row(page, 'dario@').getByRole('button').focus();
  await page.keyboard.press('Enter');
  await expect(side(page).getByRole('heading', { level: 2 })).toHaveText('Dario Conti');
  await vpn(page).focus();
  await page.keyboard.press('Space');
  await expect(vpn(page)).toBeChecked(SLOW);
  await expect(vpn(page)).toBeFocused();
  await side(page).getByRole('button', { name: /^Remove/ }).focus();
  await page.keyboard.press('Enter');
  await page.keyboard.type('dario@qualisoft.example');
  await page.keyboard.press('Enter');
  await expect(row(page, 'dario@')).toHaveCount(0, SLOW);
});

test('on a phone the person covers the page, and closing goes back to their row', async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 812 });
  await page.goto(`${dev.url}/people?server=dev`);
  const ben = row(page, 'ben@').getByRole('button');
  await ben.click(SLOW);
  await expect(side(page).getByRole('button', { name: 'Close' })).toBeFocused();
  await page.keyboard.press('Escape');
  await expect(ben).toBeFocused();
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(375);
});

for (const [name, theme, width] of [['light', 'light', 1440], ['dark', 'dark', 1440], ['phone', 'light', 375]] as const) {
  test(`accessible: ${name}`, async ({ page }) => {
    await page.emulateMedia({ colorScheme: theme, reducedMotion: 'reduce' });
    await page.setViewportSize({ width, height: 900 });
    const check = async (what: string) => {
      // On a phone the open panel covers the page, its title included.
      const { violations } = await new AxeBuilder({ page }).disableRules(width < 861 ? ['page-has-heading-one'] : []).analyze();
      expect(violations.map(({ id, nodes }) => `${what} ${id}: ${nodes.map((n) => n.target).join(' ')}`)).toEqual([]);
      if (process.env.SHOTS) await page.screenshot({ path: `${process.env.SHOTS}/${name}-${what}.png` });
    };
    await page.goto(`${dev.url}/people?server=dev`);
    await expect(row(page, 'ben@')).toContainText('Billing (Use Billing)', SLOW);
    await check('list');
    await row(page, 'ben@').getByRole('button').click();
    await check('person');
    await side(page).getByRole('button', { name: /^Remove/ }).click();
    await check('removing');
    await side(page).getByRole('button', { name: 'Close' }).click();
    await page.getByRole('button', { name: 'Add a person' }).click();
    await check('adding');
    await page.goto(`${dev.url}/history`);
    await check('history');
  });
}
