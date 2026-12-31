// The whole thing: real panel, real agents, real Postgres, in a real browser.
// Only the login and the two servers are pretended (scripts/dev.mjs).
import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Page } from '@playwright/test';
import { container } from '../scripts/demo.mjs';
import { startDev } from '../scripts/dev.mjs';

let dev: Awaited<ReturnType<typeof startDev>>;
const problems: string[] = [];
test.beforeAll(async () => { dev = await startDev({ port: 4500 + 10 * test.info().parallelIndex }); });
test.afterAll(() => dev?.stop());
test.beforeEach(({ page }) => {
  problems.length = 0;
  page.on('pageerror', (error) => problems.push(error.message));
  page.on('console', (message) => { if (message.type() === 'error') problems.push(message.text()); });
});

const node = (page: Page, name: string) => page.locator(`[data-node="${name}"]`);
const title = (page: Page) => page.getByRole('heading', { level: 1 });
async function open(page: Page) {
  await page.goto(dev.url);
  await expect(title(page)).toHaveText('Everything on prod is running', { timeout: 20_000 });
}

test('shows a change on the server by itself, and when it is over', async ({ page }) => {
  await open(page);
  const [kuma] = dev.servers.prod.component('uptime-kuma').containers;
  kuma.state = 'exited'; kuma.exit_code = 137;
  await expect(node(page, 'uptime-kuma')).toHaveAttribute('data-s', 'attention', { timeout: 20_000 });
  await expect(title(page)).toHaveText('1 of 14 components on prod needs attention');
  await node(page, 'uptime-kuma').click();
  await expect(page.getByRole('complementary')).toContainText('uptime-kuma has stopped (exit code 137)');
  await expect(page.getByRole('complementary')).toContainText(/Needs attention for \d+ s/);
  Object.assign(kuma, container('uptime-kuma'));
  await expect(node(page, 'uptime-kuma')).toHaveAttribute('data-s', 'running', { timeout: 20_000 });
  expect(problems).toEqual([]);
});

test('turning a component on moves its box', async ({ page }) => {
  await open(page);
  const booking = dev.servers.prod.component('booking');
  const before = (await node(page, 'booking').boundingBox())!;
  Object.assign(booking, { wanted: true, services: ['booking'], containers: [container('booking')] });
  await expect(node(page, 'booking')).toHaveAttribute('data-s', 'running', { timeout: 20_000 });
  await page.waitForTimeout(400);
  expect((await node(page, 'booking').boundingBox())!.y).toBeLessThan(before.y);
  Object.assign(booking, { wanted: false, services: [], containers: [] });
  await expect(node(page, 'booking')).toHaveAttribute('data-s', 'off', { timeout: 20_000 });
});

test('nothing moves or is drawn again while nothing changes', async ({ page }) => {
  await open(page);
  await expect(page.locator('.opening')).toHaveCount(0);
  await node(page, 'billing').click();
  await page.waitForTimeout(600);
  const changes = await page.evaluate(() => new Promise<number>((resolve) => {
    let n = 0;
    new MutationObserver((list) => { n += list.length; }).observe(document.querySelector('.map')!, { subtree: true, childList: true, attributes: true });
    setTimeout(() => resolve(n), 11_000);
  }));
  expect(changes).toBe(0);
});

test('lines go to what a component talks to', async ({ page }) => {
  await open(page);
  await expect(page.locator('.lines path')).toHaveCount(1);
  await node(page, 'billing').click();
  await expect(page.locator('.lines path')).toHaveCount(5); // internet, Traefik, and the three it needs
  await node(page, 'booking').click(); // off
  await page.mouse.move(5, 5);
  await expect(page.locator('.lines path')).toHaveCount(1);
});

test('a server that goes silent turns grey, and comes back', async ({ page }) => {
  await open(page);
  await page.getByRole('button', { name: /^dev/ }).click();
  await expect(title(page)).toHaveText('Everything on dev is running', { timeout: 20_000 });
  const { dev: server } = dev.servers;
  await server.stopAgent();
  await expect(title(page)).toHaveText('dev is not reachable', { timeout: 45_000 });
  await expect(page.locator('main')).toHaveClass(/gone/);
  server.startAgent();
  await expect(title(page)).toHaveText('Everything on dev is running', { timeout: 20_000 });
});

test('a session that ended says so', async ({ page }) => {
  await open(page);
  const { token } = dev.session;
  dev.session.token = '';
  await expect(page.getByRole('link', { name: 'Sign in again' })).toBeVisible({ timeout: 15_000 });
  dev.session.token = token;
});

test('someone without the role sees no data', async ({ page }) => {
  const { token } = dev.session;
  dev.session.token = await dev.login.token({ 'urn:zitadel:iam:org:project:1234:roles': undefined });
  const [state] = [await page.request.get(`${dev.url}/api/state`)];
  await page.goto(dev.url);
  dev.session.token = token;
  expect(state.status()).toBe(403);
  await expect(title(page)).toHaveText("You don't have access");
  expect(await page.content()).not.toContain('qualisoft.example');
});

test('joining and removing a server', async ({ page }) => {
  await page.goto(`${dev.url}/servers`);
  await page.getByRole('button', { name: 'Make a join code' }).click();
  const code = (await page.locator('code', { hasText: /^[A-Z2-9]{4}(-[A-Z2-9]{4}){3}$/ }).textContent())!;
  const join = () => page.request.post(`${dev.url}/agent/v1/join`, { data: { code, environment: 'spare', domain: 'spare.example.test' } });
  expect((await join()).status()).toBe(200);
  expect((await join()).status()).toBe(403); // once
  await expect(page.getByText('spare.example.test')).toBeVisible({ timeout: 10_000 }); // by itself
  await expect(page.getByText(code)).toBeVisible();
  await page.getByRole('button', { name: 'Remove spare' }).click();
  await page.getByRole('button', { name: 'Remove spare' }).click();
  await expect(page.getByText('spare.example.test')).toHaveCount(0);
  expect(problems).toEqual([]);
});

test('works with the keyboard alone', async ({ page }) => {
  await open(page);
  await node(page, 'postgres').focus();
  await page.keyboard.press('Enter');
  await expect(node(page, 'postgres')).toHaveAttribute('aria-pressed', 'true');
  await page.keyboard.press('Escape');
  await expect(node(page, 'postgres')).toBeFocused();
  await expect(node(page, 'postgres')).toHaveAttribute('aria-pressed', 'false');
});

test('a report that arrives passes over the map', async ({ page }) => {
  await open(page);
  await expect(page.locator('.opening')).toHaveCount(0);
  await page.mouse.move(5, 5);
  const lit = () => page.evaluate(() => document.getAnimations().filter((a) => {
    const { target, pseudoElement } = a.effect as KeyframeEffect;
    return pseudoElement === '::after' && target!.matches('.node');
  }).length);
  await expect.poll(lit, { timeout: 15_000, intervals: [100] }).toBeGreaterThan(5);
});

test('can be used while it is still opening', async ({ page }) => {
  await page.goto(dev.url);
  await node(page, 'postgres').click({ force: true });
  await expect(node(page, 'postgres')).toHaveAttribute('aria-pressed', 'true');
});

test('map and table in quick turns end where the last click says', async ({ page }) => {
  await open(page);
  const go = (view: string) => page.getByRole('button', { name: view, exact: true }).click();
  await go('Table'); await go('Map'); await go('Table'); await go('Map');
  await expect(page.locator('.map')).toBeVisible();
  await expect(page.locator('table')).toHaveCount(0);
  await expect.poll(() => page.evaluate(() => [...document.querySelectorAll<HTMLElement>('.tile, .nm')].filter((e) => e.style.viewTransitionName).length)).toBe(0);
  expect(problems).toEqual([]);
});

test('light and dark: the choice is kept', async ({ page }) => {
  await open(page);
  await page.getByRole('button', { name: 'Switch between light and dark' }).click();
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');
  await page.reload();
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');
  expect(problems).toEqual([]);
});

test('with reduced motion nothing runs', async ({ browser }) => {
  const page = await browser.newPage({ reducedMotion: 'reduce' });
  await open(page);
  await node(page, 'billing').click();
  await page.waitForTimeout(100);
  expect(await page.evaluate(() => document.getAnimations().filter((a) => a.playState === 'running').length)).toBe(0);
  await page.close();
});

for (const colorScheme of ['light', 'dark'] as const) {
  test(`accessibility, ${colorScheme}`, async ({ browser }) => {
    const page = await (await browser.newContext({ colorScheme, reducedMotion: 'reduce' })).newPage();
    const check = async (what: string) => {
      const { violations } = await new AxeBuilder({ page }).analyze();
      expect(violations.map((v) => `${what}: ${v.id} ${v.nodes.slice(0, 3).map((n) => n.target).join(' | ')}`)).toEqual([]);
    };
    await open(page);
    await check('map');
    await node(page, 'billing').click();
    await check('details');
    await page.getByRole('button', { name: 'Table' }).click();
    await check('table');
    await page.goto(`${dev.url}/servers`);
    await check('servers');
    await page.close();
  });
}

test('fits a phone', async ({ browser }) => {
  const page = await browser.newPage({ viewport: { width: 375, height: 812 } });
  await open(page);
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(375);
  await node(page, 'billing').click();
  await expect(page.getByRole('button', { name: 'Close details' })).toBeFocused();
  await expect.poll(async () => (await page.locator('aside').boundingBox())!.x).toBe(0);
  await page.keyboard.press('Tab');
  expect(await page.evaluate(() => !!document.activeElement!.closest('aside'))).toBe(true); // not behind it
  await page.keyboard.press('Escape');
  await expect(node(page, 'billing')).toBeFocused();
  await page.close();
});
