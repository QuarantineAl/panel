// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import { History } from '../components/History.tsx';
import { People } from '../components/People.tsx';
import type { ServerView } from '../lib/servers.ts';
import { stateView, type HistoryEntry } from '../lib/view.ts';
import { answerPeople, demoPeople, OPERATIONS } from '../scripts/fake-people.mjs';
import { NOW, report } from './helpers/report.ts';

const change = vi.hoisted(() => vi.fn());
vi.mock('../app/people/actions.ts', () => ({ change }));

const server = (over: Partial<ServerView> = {}, says: object = {}): ServerView => ({
  id: 'one', environment: 'dev', domain: 'dev.example.test', joinedAt: NOW, lastSeenAt: NOW, reachable: true, problem: null,
  report: { ...report(), access: 'people', operations: OPERATIONS, ...says } as never, reportedAt: NOW, since: {}, runnerLastUp: {}, ...over,
});
let world: ReturnType<typeof demoPeople>;
let servers: ServerView[];
let reads: any[];
let state: object | null; // how the next change ends; null: ask the fake server
let last: Promise<any>;
const ID = '0b6e2c1a-1111-4222-8333-444455557777';

beforeEach(() => {
  vi.useFakeTimers();
  history.replaceState(null, '', '/people');
  world = demoPeople();
  servers = [server()];
  reads = [];
  state = null;
  change.mockReset().mockImplementation(async (_server: string, op: string, args: any) => {
    last = answerPeople(world, 'people', { op, id: `${change.mock.calls.length}`, args });
    return { id: ID };
  });
  vi.stubGlobal('fetch', vi.fn(async (url: string, init?: any) => {
    if (url === '/api/state') return Response.json(stateView(servers, NOW));
    if (url.startsWith('/api/changes/')) {
      if (state) return Response.json(state);
      const reply = await last;
      return Response.json(reply.ok ? { state: 'done', result: reply.result } : { state: 'refused', code: reply.code });
    }
    const body = JSON.parse(init.body);
    reads.push(body);
    const read = async (op: string, args: object) => (await answerPeople(world, 'view', { op, args })).result;
    return Response.json(body.setup ? { ...(await read('people.apps', {})), signup: await read('signup.get', {}) } : await read('people.list', { ...body, limit: 50 }));
  }));
});
afterEach(() => { cleanup(); vi.useRealTimers(); });
const pass = (ms: number) => act(() => vi.advanceTimersByTimeAsync(ms));
async function show(wanted?: string) {
  render(<People initial={stateView(servers, NOW)} org="Example" logo={null} wanted={wanted} />);
  await pass(50);
}
const rows = () => [...document.querySelectorAll('[data-person]')].map((e) => e.querySelector('small')!.textContent);
const openPerson = (name: RegExp) => fireEvent.click(within(screen.getByRole('region', { name: 'People' })).getByRole('button', { name }));
const side = () => screen.getByRole('complementary', { name: 'Details' });
const button = (name: RegExp | string) => within(side()).queryByRole('button', { name });
const type = (label: RegExp, value: string) => fireEvent.change(within(side()).getByLabelText(label), { target: { value } });
const text = () => document.body.textContent!;

describe('looking', () => {
  test('the team, what each may do, and what stands out', async () => {
    await show();
    expect(screen.getByRole('heading', { level: 1 }).textContent).toBe('People on dev');
    expect(rows()).toEqual(['admin@qualisoft.example', 'alice@qualisoft.example', 'ben@qualisoft.example', 'chloe@qualisoft.example', 'dario@qualisoft.example', 'shared@qualisoft.example', 'shared@qualisoft.example']);
    expect(screen.getByRole('button', { name: /^Ben/ }).textContent).toContain('Billing (Use Billing), VPN');
    expect(screen.getByRole('button', { name: /^Dario/ }).textContent).toContain('Email not confirmed yet');
    expect(screen.getByRole('button', { name: 'Team 7' })).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Signed up through apps' }));
    await pass(50);
    expect(rows()).toEqual(['farid@client.example', 'greta@client.example']);
    expect(reads.filter((r) => r.setup)).toHaveLength(1);
  });
  test('searching waits for the end of typing', async () => {
    await show();
    reads.length = 0;
    for (const value of ['b', 'be', 'ben']) { fireEvent.change(screen.getByRole('searchbox'), { target: { value } }); await pass(100); }
    await pass(400);
    expect(reads.map((r) => r.search)).toEqual(['ben']);
    expect(rows()).toEqual(['ben@qualisoft.example']);
    fireEvent.change(screen.getByRole('searchbox'), { target: { value: 'nobody' } });
    await pass(400);
    expect(text()).toContain('Nobody matches.');
  });
  test('more than one page', async () => {
    const one = world.people[2];
    world.people = Array.from({ length: 120 }, (_, i) => ({ ...one, user_id: `${i}`, name: `N${i}`, email: `p${String(i).padStart(3, '0')}@example.com` }));
    await show();
    expect(rows()).toHaveLength(50);
    fireEvent.click(screen.getByRole('button', { name: 'Show more (50 of 120)' }));
    await pass(50);
    fireEvent.click(screen.getByRole('button', { name: 'Show more (100 of 120)' }));
    await pass(50);
    expect(new Set(rows()).size).toBe(120);
    expect(screen.queryByRole('button', { name: /Show more/ })).toBeNull();
  });
  test('a hostile name is only text', async () => {
    world.people[2].name = '<img src=x onerror=alert(1)>';
    await show();
    openPerson(/^<img/);
    expect(document.querySelector('img')).toBeNull();
    expect(within(side()).getByRole('heading', { level: 2 }).textContent).toBe('<img src=x onerror=alert(1)>');
  });
  test('at "view": nothing to change, and how to allow it', async () => {
    servers = [server({}, { access: 'view' })];
    await show();
    expect(screen.queryByRole('button', { name: /Add a person|sign-up/ })).toBeNull();
    expect(within(side()).getByText('quarantine panel access people')).toBeTruthy();
    openPerson(/^Dario/);
    expect(button(/Remove|Send/)).toBeNull();
    for (const box of within(side()).getAllByRole('checkbox')) expect(box.getAttribute('aria-disabled')).toBe('true');
    fireEvent.click(within(side()).getByLabelText('Connect'));
    expect(change).not.toHaveBeenCalled();
  });
  test('not reachable, an older platform, none at all', async () => {
    servers = [server({ reachable: false })];
    await show();
    expect(text()).toContain("This server can't be reached right now.");
    expect(reads).toEqual([]);
    cleanup();
    servers = [server({}, { operations: ['status'] })];
    await show();
    expect(text()).toContain('needs platform 1.29.0 or newer');
    cleanup();
    servers = [];
    await show();
    expect(text()).toContain('No servers yet');
    expect(reads).toEqual([]);
  });
  test('the server in the address, and the way to the other pages', async () => {
    servers = [server({ id: 'p', environment: 'prod' }), server()];
    await show('dev');
    expect(screen.getByRole('heading', { level: 1 }).textContent).toBe('People on dev');
    fireEvent.click(screen.getByRole('button', { name: /^prod/ }));
    await pass(50);
    expect(location.search).toBe('?server=prod');
    expect(reads.at(-1).server).toBe('p');
    expect(screen.getByRole('link', { name: 'History' }).getAttribute('href')).toBe('/history?server=prod');
  });
});

describe('who can be changed', () => {
  test.each([
    [/^Zitadel Admin/, 'Zitadel admins are removed in the Zitadel Console.'],
    [/^Alice/, 'To remove a panel admin, use quarantine user on the server.'],
    [/^Emma/, "can't tell these two accounts apart"],
  ])('%s cannot be removed', async (name, reason) => {
    await show();
    openPerson(name);
    expect(side().textContent).toContain(reason);
    expect(button(/Remove/)).toBeNull();
  });
  test('an app\'s customer: roles, but no removing', async () => {
    await show();
    fireEvent.click(screen.getByRole('button', { name: 'Signed up through apps' }));
    await pass(50);
    openPerson(/^Greta/);
    expect(side().textContent).toContain('removed in the app they signed up with');
    expect(button(/Remove/)).toBeNull();
    expect(within(side()).getByLabelText('Connect').getAttribute('aria-disabled')).toBeNull();
  });
  test('panel:admin is never given or taken here', async () => {
    await show();
    openPerson(/^Ben/);
    const panel = within(side()).getByRole('group', { name: 'Panel' });
    fireEvent.click(within(panel).getByRole('checkbox'));
    expect(change).not.toHaveBeenCalled();
    expect(panel.textContent).toContain('Only on the server, with quarantine user');
  });
  test('apps that need more than a role say so', async () => {
    await show();
    openPerson(/^Ben/);
    expect(within(side()).getByRole('group', { name: 'Client portal' }).textContent).toContain('Anyone with an account can open it');
    expect(within(side()).getByRole('group', { name: 'VPN' }).textContent).toContain('does not remove devices');
    fireEvent.click(button(/^Remove from dev/)!);
    expect(side().textContent).toContain('VPN: Taking the role away does not remove devices');
  });
});

describe('changing', () => {
  test('a role shows as changed only once the server says so', async () => {
    await show();
    openPerson(/^Ben/);
    const box = () => within(side()).getByLabelText('Administrator', { selector: 'fieldset:first-of-type input' }) as HTMLInputElement;
    fireEvent.click(box());
    await pass(500);
    expect([box().checked, box().getAttribute('aria-busy')]).toEqual([false, 'true']);
    fireEvent.click(within(side()).getByLabelText('Connect')); // one at a time
    await pass(1_000);
    expect(change).toHaveBeenCalledOnce();
    expect(change).toHaveBeenCalledWith('one', 'person.grant', { user_id: '3', email: 'ben@qualisoft.example', app: 'billing', role: 'billing:admin' }, undefined);
    expect([box().checked, box().getAttribute('aria-busy')]).toEqual([true, null]);
  });
  test('a role someone else gave in the meantime shows after a change', async () => {
    await show();
    openPerson(/^Ben/);
    (world.people[2].roles as object[]).push({ app: 'portal', role: 'portal:staff' });
    fireEvent.click(within(side()).getByLabelText('Connect'));
    await pass(1_100);
    expect((within(side()).getByLabelText('Connect') as HTMLInputElement).checked).toBe(false);
    expect((within(side()).getByLabelText('Staff') as HTMLInputElement).checked).toBe(true);
  });
  test('adding: with the email sent, and without', async () => {
    await show();
    for (const [email, mail, says] of [['new@example.com', true, 'the email is on its way to new@example.com'], ['two@example.com', false, 'Added, but no email went out. On the server: quarantine user invite two@example.com']] as const) {
      world.mail = mail;
      fireEvent.click(screen.getByRole('button', { name: 'Add a person' }));
      type(/^Email/, email); type(/^First/, ' Zoë '); type(/^Last/, "D'Amico");
      fireEvent.click(within(side()).getByLabelText('Connect'));
      fireEvent.click(button('Add and send the email')!);
      await pass(1_100);
      expect(change).toHaveBeenLastCalledWith('one', 'person.add', { email, given_name: 'Zoë', family_name: "D'Amico", roles: [{ app: 'vpn', role: 'vpn:access' }] }, undefined);
      expect(side().textContent).toContain(says);
      expect(rows()[0]).toBe(email);
      expect((within(side()).getByLabelText('Connect') as HTMLInputElement).checked).toBe(true);
    }
    expect(screen.getByRole('button', { name: 'Team 9' })).toBeTruthy();
  });
  test('adding someone who is there already keeps the form', async () => {
    await show();
    fireEvent.click(screen.getByRole('button', { name: 'Add a person' }));
    type(/^Email/, 'ben@qualisoft.example'); type(/^First/, 'B'); type(/^Last/, 'O');
    fireEvent.click(button('Add and send the email')!);
    await pass(1_100);
    expect(side().textContent).toContain('already has an account here');
    expect((within(side()).getByLabelText(/^Email/) as HTMLInputElement).value).toBe('ben@qualisoft.example');
  });
  test('sending the email again', async () => {
    await show();
    openPerson(/^Dario/);
    fireEvent.click(button('Send the email again')!);
    await pass(1_100);
    expect(side().textContent).toContain('The email is on its way to dario@qualisoft.example.');
  });
  test('removing needs the email typed', async () => {
    await show();
    openPerson(/^Ben/);
    fireEvent.click(button(/^Remove from dev/)!);
    const sure = () => button('Remove from dev') as HTMLButtonElement;
    type(/^Type/, 'ben@qualisoft');
    expect(sure().disabled).toBe(true);
    type(/^Type/, 'Ben@qualisoft.example ');
    fireEvent.click(sure());
    await pass(1_100);
    expect(change).toHaveBeenCalledWith('one', 'person.remove', { user_id: '3', email: 'ben@qualisoft.example' }, 'Ben@qualisoft.example ');
    expect(rows()).not.toContain('ben@qualisoft.example');
    expect(text()).toContain('ben@qualisoft.example is removed from dev.');
    expect(screen.getByRole('button', { name: 'Team 6' })).toBeTruthy();
  });
  test('when nobody can tell, the person is read again', async () => {
    await show();
    openPerson(/^Ben/);
    state = { state: 'unconfirmed', code: 'unconfirmed' };
    fireEvent.click(within(side()).getByLabelText('Connect'));
    reads.length = 0;
    await pass(1_100);
    expect(side().textContent).toContain("can't tell whether this worked");
    expect(reads).toEqual([{ server: 'one', group: 'team', search: 'ben@qualisoft.example', offset: 0 }]);
    expect((within(side()).getByLabelText('Connect') as HTMLInputElement).checked).toBe(false); // it did
  });
  test.each([
    ['not_allowed', 'quarantine panel access people'], ['expired', 'too late'], ['busy', 'Another change'], ['changed', 'changed in the meantime'],
    ['exists', 'already has an account'], ['shared_email', 'Two accounts'], ['zitadel_admin', 'Use the Zitadel Console'], ['panel_admin', 'managed on the server'],
    ['customer', 'belongs to an app'], ['has_password', 'already set a password'], ['email_failed', 'quarantine user invite ben@qualisoft.example'],
    ['unknown_role', "doesn't exist on this server"], ['no-role', 'not a panel admin any more'], ['unavailable', "Zitadel doesn't answer"], ['no-login', 'Sign in again'],
    ['something_new', 'Something went wrong on the server. Its log says why.'], ['constructor', 'Something went wrong'],
  ])('%s in words', async (code, words) => {
    await show();
    openPerson(/^Ben/);
    change.mockResolvedValue({ refused: code });
    fireEvent.click(within(side()).getByLabelText('Connect'));
    await pass(100);
    expect(side().textContent).toContain(words);
  });
});

describe('sign-up', () => {
  test('closing asks once more; opening on prod needs its name', async () => {
    servers = [server({ environment: 'prod' })];
    await show();
    fireEvent.click(button('Close sign-up…')!);
    fireEvent.click(button('Close sign-up')!);
    await pass(1_100);
    expect(change).toHaveBeenCalledWith('one', 'signup.set', { open: false }, '');
    expect(side().textContent).toContain('Only people you add have an account.');
    fireEvent.click(button('Open sign-up…')!);
    expect((button('Open sign-up') as HTMLButtonElement).disabled).toBe(true);
    type(/^Type/, 'prod');
    fireEvent.click(button('Open sign-up')!);
    await pass(1_100);
    expect(side().textContent).toContain('Anyone can make an account');
  });
  test('set in the Zitadel Console', async () => {
    world.signup = { open: true, switchable: false };
    await show();
    expect(side().textContent).toContain('login policy of its own');
    expect(button(/sign-up/)).toBeNull();
  });
});

test('the history in words', async () => {
  const entry = (over: Partial<HistoryEntry>): HistoryEntry => ({ id: '1', actor: 'alice@example.com', action: 'person.remove', server: 'dev', target: 'ana@example.com', result: 'done', at: '2026-12-30T11:58:00.000Z', detail: {}, ...over });
  const entries = [
    entry({ id: '5' }), entry({ id: '4', action: 'person.grant', result: 'zitadel_admin', detail: { app: 'n8n', role: 'n8n:access' } }),
    entry({ id: '3', action: 'signup.set', result: 'unconfirmed', target: null, detail: { open: true } }), entry({ id: '2', result: null }), entry({ id: '1', action: 'something.new', target: null, actor: null }),
  ];
  const get = vi.fn(async (_url: string) => Response.json([entry({ id: '0', target: 'old@example.com' })]));
  vi.stubGlobal('fetch', get);
  entries.push(entry({ id: '0a', action: 'component.machine-add', target: null, detail: { app: 'Kuma', program: 'report-bot', role: 'n8n:access' } }),
    entry({ id: '0b', action: 'machine.remove', target: 'report-bot', result: 'locked' }));
  render(<History servers={[{ id: 'one', environment: 'dev', domain: 'a' }]} initial={entries} pageSize={7} now={NOW.toISOString()} org="Example" logo={null} />);
  const lines = screen.getAllByRole('listitem').map((e) => e.textContent!);
  expect(lines[0]).toBe('Removed ana@example.comalice@example.com on dev2 min ago30 Dec 2026, 11:58 UTC');
  expect(lines[1]).toContain('Give ana@example.com n8n:access in n8nNot done');
  expect(lines[2]).toContain("Open sign-upCan't tell whether it worked");
  expect(lines[3]).toContain('Remove ana@example.comWaiting for the server');
  expect(lines[4]).toContain('something.newSomeone');
  expect(lines[5]).toContain('Added the program report-bot with n8n:access, used by Kuma');
  expect(lines[6]).toMatch(/Remove the program report-botNot done.*The platform uses this account/);
  fireEvent.click(screen.getByRole('button', { name: 'Show older' }));
  await pass(10);
  expect(get.mock.calls[0][0]).toBe('/api/history?before=0b');
  expect(screen.getAllByRole('listitem')).toHaveLength(8);
  expect(screen.queryByRole('button', { name: 'Show older' })).toBeNull();
  fireEvent.click(screen.getByRole('button', { name: 'dev' }));
  await pass(10);
  expect(get.mock.calls[1][0]).toBe('/api/history?server=one');
  expect(screen.getAllByRole('listitem')).toHaveLength(1);
});

describe('nothing untrue about a change', () => {
  const said = () => screen.getAllByRole('status').map((e) => e.textContent).join(' ');
  const cantTell = () => { state = { state: 'unconfirmed', code: 'unconfirmed' }; };
  const silent = () => {
    const answers = fetch;
    vi.stubGlobal('fetch', vi.fn(async (url: string, init?: any) => (url === '/api/people' ? Response.json({ refused: 'no_answer' }) : answers(url, init))));
    return () => vi.stubGlobal('fetch', answers);
  };

  test('sign-up is read again when nobody can tell', async () => {
    await show();
    cantTell();
    fireEvent.click(button('Close sign-up…')!);
    fireEvent.click(button('Close sign-up')!);
    await pass(3000);
    expect(side().textContent).toContain('Only people you add have an account.');
    expect(said()).toContain("can't tell");
  });
  test('sign-up is not shown at all when it can\'t be read again', async () => {
    await show();
    cantTell();
    silent();
    fireEvent.click(button('Close sign-up…')!);
    fireEvent.click(button('Close sign-up')!);
    await pass(3000);
    expect(side().textContent).not.toContain('Anyone can make an account');
    expect(side().textContent).toContain('It could not be read.');
  });
  test.each([['done', null], ['unconfirmed', { state: 'unconfirmed', code: 'unconfirmed' }]])('%s, but the person can\'t be read again: no old roles', async (_name, ends) => {
    await show();
    openPerson(/^Ben/);
    state = ends;
    const answersAgain = silent();
    fireEvent.click(within(side()).getByLabelText('Connect'));
    await pass(3000);
    expect(within(side()).queryByLabelText('Connect')).toBeNull();
    expect(side().textContent).toContain('may have changed');
    expect(screen.getByRole('button', { name: /^Ben/ }).textContent).not.toContain('VPN');
    if (ends) expect(said()).toContain("can't tell");
    answersAgain();
    fireEvent.click(button('Read again')!);
    await pass(100);
    expect((within(side()).getByLabelText('Connect') as HTMLInputElement).checked).toBe(false);
  });
  test('the server goes silent in the middle: the message is still there after', async () => {
    await show();
    openPerson(/^Ben/);
    state = { state: 'waiting' };
    fireEvent.click(within(side()).getByLabelText('Connect'));
    await pass(2000);
    servers = [server({ reachable: false })];
    await pass(6000);
    expect(text()).toContain("This server can't be reached right now.");
    cantTell();
    servers = [server()];
    await pass(20_000);
    await pass(100);
    expect(said()).toContain("can't tell");
    expect(rows()).toContain('ben@qualisoft.example');
  });
  test('the answer about one person never shows as another\'s', async () => {
    await show();
    openPerson(/^Ben/);
    state = { state: 'refused', code: 'busy' };
    fireEvent.click(within(side()).getByLabelText('Connect'));
    openPerson(/^Chlo/);
    await pass(3000);
    expect(side().querySelector('h2')!.textContent).toContain('Chlo');
    expect(side().textContent).not.toContain('Another change');
    expect(said()).toContain('ben@qualisoft.example: Another change is running');
    openPerson(/^Ben/);
    expect(side().textContent).toContain('Another change is running');
  });
  test('removing someone leaves the person open now open', async () => {
    await show();
    openPerson(/^Ben/);
    fireEvent.click(button('Remove from dev…')!);
    type(/^Type/, 'ben@qualisoft.example');
    fireEvent.click(button('Remove from dev')!);
    openPerson(/^Chlo/);
    await pass(4000);
    expect(rows()).not.toContain('ben@qualisoft.example');
    expect(side().querySelector('h2')!.textContent).toContain('Chlo');
    expect(said()).toContain('ben@qualisoft.example is removed from dev.');
  });
  test('after adding or removing someone, the next page misses nobody', async () => {
    const one = world.people[2];
    world.people = Array.from({ length: 60 }, (_, i) => ({ ...one, user_id: `9${i}`, name: `N${i}`, email: `p${String(i).padStart(3, '0')}@example.com` }));
    await show();
    fireEvent.click(screen.getByRole('button', { name: 'Add a person' }));
    type(/^Email/, 'zoe@example.com'); type(/^First/, 'Z'); type(/^Last/, 'Z');
    fireEvent.click(button('Add and send the email')!);
    await pass(3000);
    openPerson(/^N3p/);
    fireEvent.click(button('Remove from dev…')!);
    type(/^Type/, 'p003@example.com');
    fireEvent.click(button('Remove from dev')!);
    await pass(4000);
    fireEvent.click(screen.getByRole('button', { name: /Show more/ }));
    await pass(100);
    expect(rows().toSorted()).toEqual(world.people.map((p) => p.email).toSorted());
    expect(screen.queryByRole('button', { name: /Show more/ })).toBeNull();
  });
});

test('the history never shows a server\'s late answer under another', async () => {
  const entry = (name: string): HistoryEntry => ({ id: name, actor: 'a', action: 'person.remove', server: name, target: `on-${name}@example.com`, result: 'done', at: NOW.toISOString(), detail: {} });
  vi.stubGlobal('fetch', vi.fn(async (url: string) => {
    const slow = url.includes('server=one');
    await new Promise((resolve) => setTimeout(resolve, slow ? 1000 : 100));
    return Response.json([entry(slow ? 'prod' : 'dev')]);
  }));
  render(<History servers={[{ id: 'one', environment: 'prod', domain: 'a' }, { id: 'two', environment: 'dev', domain: 'b' }]} initial={[]} pageSize={50} now={NOW.toISOString()} org="Example" logo={null} />);
  fireEvent.click(screen.getByRole('button', { name: 'prod' }));
  fireEvent.click(screen.getByRole('button', { name: 'dev' }));
  await pass(3000);
  expect(text()).toContain('on-dev@example.com');
  expect(text()).not.toContain('on-prod@example.com');
});
