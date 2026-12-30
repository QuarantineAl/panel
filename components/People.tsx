'use client';
import { ChevronRight, UserPlus } from 'lucide-react';
import NextLink from 'next/link';
import { useLayoutEffect, useRef, useState } from 'react';
import { mustType } from '../lib/confirm.ts';
import type { App, Person } from '../lib/messages.ts';
import type { Group, SetupView } from '../lib/people.ts';
import type { ServerState, StateView } from '../lib/view.ts';
import { AddPerson, type NewPerson } from './AddPerson.tsx';
import { Bar, Choices } from './Bar.tsx';
import { Confirm } from './Confirm.tsx';
import { Command } from './Copy.tsx';
import { fold, rise } from './motion.ts';
import { Notice } from './Panel.tsx';
import { Flags, PersonDetails, Said, type Message } from './Person.tsx';
import { ServerChoices, useServerChoice } from './ServerChoice.tsx';
import { useChange, type Outcome } from './useChange.ts';
import { usePeople } from './usePeople.ts';
import { useServers } from './useServers.ts';
import { useSide } from './useSide.ts';
import { why } from './why.tsx';

type Props = { initial: StateView; org: string; logo: string | null; wanted?: string };

export function People({ initial, org, logo, wanted }: Props) {
  const { state, now, link } = useServers(initial);
  const { server, choose, key } = useServerChoice(state.servers, wanted, state.servers[0]);
  const problem = !server ? null : !server.reachable ? 'not_reachable' : server.coreVersion && !server.operations.includes('people.list') ? 'too_old' : null;
  return (
    <>
      <Bar org={org} logo={logo} here="people" server={key}>
        {server && <ServerChoices servers={state.servers} link={link} value={key} onChange={choose} />}
      </Bar>
      {!server || problem || !server.coreVersion ? (
        <main className="page plain">
          <Notice link={link} now={now} state={state} server={server} />
          <h1>{server ? `People on ${server.environment}` : 'No servers yet'}</h1>
          {server ? <p className="sub">{problem ? why(problem) : 'Waiting for its first report.'}</p>
            : <p><NextLink className="btn main" href="/servers">Add a server</NextLink></p>}
        </main>
      ) : <PeopleOn key={server.id} server={server} notice={<Notice link={link} now={now} state={state} server={server} />} />}
    </>
  );
}

function PeopleOn({ server, notice }: { server: ServerState; notice: React.ReactNode }) {
  const env = server.environment;
  const [group, setGroup] = useState<Group>('team');
  const [search, setSearch] = useState('');
  const [open, setOpen] = useState<string | null>(null); // 'add', or someone's id
  const [message, setMessage] = useState<Message>(null);
  const { people, total, refused, setup, counts, more, showMore, reread, setSetup, count, reload } = usePeople(server.id, group, search.trim());
  const { busy, run } = useChange(server.id);
  const page = useRef<HTMLElement>(null);
  const row = (id: string) => page.current?.querySelector<HTMLElement>(`[data-person="${CSS.escape(id)}"]`);

  const person = people?.find(({ user_id }) => user_id === open);
  const side = open === 'add' || person ? open : null;
  const show = (next: string | null) => { setOpen(next); setMessage(null); };
  useSide(page, side, (id) => (id === 'add' ? '[data-add]' : `[data-person="${id}"] button`), () => show(null));
  const canChange = server.access !== 'view';
  const apps = setup === null ? undefined : setup.apps;

  const bad = (outcome: Outcome, email?: string): Message => (outcome.state === 'done' ? null : { good: false, text: why(outcome.code, email) });
  // Changes one person, then reads them again, whatever the answer was.
  async function changePerson(who: Person, label: string, op: string, more: object, done: Message) {
    setMessage(null);
    const outcome = await run(label, op, { user_id: who.user_id, email: who.email, ...more }, { after: () => reread(who) });
    setMessage(outcome.state === 'done' ? done : bad(outcome, who.email));
  }
  async function remove(who: Person, typed: string) {
    setMessage(null);
    const outcome = await run('remove', 'person.remove', { user_id: who.user_id, email: who.email }, {
      typed, async after({ state }) {
        if (state === 'done') { await fold(row(who.user_id)); count(-1); }
        await reread(who);
      },
    });
    if (outcome.state !== 'done') return setMessage(bad(outcome, who.email));
    setOpen(null);
    setMessage({ good: true, text: <>{who.email} is removed from {env}.</> });
  }
  async function add({ email, given_name, family_name, roles }: NewPerson) {
    setMessage(null);
    const outcome = await run('add', 'person.add', { email, given_name, family_name, roles }, {
      async after(got) {
        if (got.state !== 'done') return;
        await reread({ user_id: got.result.user_id, email, team: true });
        count(1);
      },
    });
    if (outcome.state !== 'done') {
      if (outcome.state === 'unconfirmed') reload();
      return setMessage(bad(outcome, email));
    }
    const { user_id, email_sent, roles_failed } = outcome.result;
    if (group !== 'team') setGroup('team');
    setOpen(user_id);
    setMessage({
      good: email_sent && !roles_failed.length,
      text: <>
        {email_sent ? <>Added, and the email is on its way to {email}.</> : <>Added, but no email went out. On the server: <code>quarantine user invite {email}</code></>}
        {roles_failed.length > 0 && <> These roles were not given: {roles_failed.map((one: { role: string }) => one.role).join(', ')}.</>}
      </>,
    });
  }

  const tab = (value: Group, label: string) => ({ value, label: counts[value] === undefined ? label : `${label} ${counts[value]}` });
  const overview = <About server={server} setup={setup} canChange={canChange} busy={busy} run={run} setSetup={setSetup} />;
  return (
    <main className={`page ${side ? 'open' : ''}`} ref={page}>
      <div className="head">
        <div><h1>People on {env}</h1><p className="sub">Everyone who can sign in there. Each server has its own accounts.</p></div>
        {canChange && <button className="btn main" data-add onClick={() => show('add')}><UserPlus className="i" aria-hidden />Add a person</button>}
      </div>
      {notice}
      <section aria-label="People">
        <div className="find">
          <Choices name="Which people" value={group} onChange={(next) => { setGroup(next as Group); show(null); }} choices={[tab('team', 'Team'), tab('apps', 'Signed up through apps')]} />
          <input className="field" type="search" aria-label="Search by name or email" placeholder="Name or email" maxLength={100} value={search} onChange={(event) => setSearch(event.target.value)} />
        </div>
        {!side && <Said message={message} />}
        {refused ? <div className="empty"><p>{why(refused)}</p><button className="btn" onClick={reload}>Try again</button></div>
          : !people ? <Reading env={env} />
          : people.length === 0 ? <div className="empty"><p>{search.trim() ? 'Nobody matches.' : group === 'team' ? 'Nobody yet.' : 'Nobody signed up through an app that keeps its own people.'}</p></div>
          : (
            <ul className="people">
              {people.map((one) => <Row key={one.user_id} person={one} apps={apps} selected={one.user_id === side} onSelect={() => show(one.user_id)} />)}
            </ul>
          )}
        {people && people.length > 0 && people.length < total && (
          <button className="btn" onClick={showMore} disabled={more}>{more ? 'Reading…' : `Show more (${people.length} of ${total})`}</button>
        )}
      </section>
      <div className="below">{overview}</div>
      <aside aria-label="Details"><div className="slide">
        {open === 'add' && canChange ? <AddPerson environment={env} apps={apps} busy={busy} message={message} onAdd={add} onClose={() => show(null)} />
          : person ? (
            <PersonDetails key={person.user_id} person={person} apps={apps} environment={env} canChange={canChange} busy={busy} message={message}
              onRole={(app: App, role, on) => changePerson(person, `${app.app} ${role}`, on ? 'person.grant' : 'person.revoke', { app: app.app, role }, null)}
              onInvite={() => changePerson(person, 'invite', 'person.invite', {}, { good: true, text: <>The email is on its way to {person.email}.</> })}
              onRemove={(typed) => remove(person, typed)} onClose={() => show(null)} />
          ) : <div className="insp">{overview}</div>}
      </div></aside>
    </main>
  );
}

const Reading = ({ env }: { env: string }) => (
  <div className="ghosts" role="status"><span className="vh">Reading the people on {env}…</span>{[62, 48, 70, 55, 66].map((width) => <i key={width} style={{ '--w': `${width}%` } as React.CSSProperties} />)}</div>
);

function rolesOf(person: Person, apps: App[] | null | undefined): string {
  const names = new Map<string, string[]>();
  for (const { app, role } of person.roles) {
    const known = apps?.find((one) => one.app === app);
    const title = known?.title ?? app;
    const roles = names.get(title) ?? names.set(title, []).get(title)!;
    if (known && known.roles.length > 1) roles.push(known.roles.find(({ key }) => key === role)?.title ?? role);
  }
  return [...names].map(([title, roles]) => (roles.length ? `${title} (${roles.join(', ')})` : title)).join(', ');
}

function Row({ person, apps, selected, onSelect }: { person: Person; apps: App[] | null | undefined; selected: boolean; onSelect(): void }) {
  const item = useRef<HTMLLIElement>(null);
  const isNew = useRef(false);
  // Only someone who joins a list that is already there rises.
  useLayoutEffect(() => {
    const list = item.current!.parentElement!;
    if (list.dataset.ready && !isNew.current && item.current === list.firstElementChild) rise(item.current!);
    isNew.current = true;
    list.dataset.ready = 'yes';
  }, []);
  const roles = rolesOf(person, apps);
  return (
    <li ref={item} data-person={person.user_id}>
      <button onClick={onSelect} aria-pressed={selected}>
        <span className="who"><b>{person.name || person.email}</b><small>{person.email}</small></span>
        <span className="what"><Flags person={person} />{roles && <span className="roles">{roles}</span>}</span>
        <ChevronRight className="i" aria-hidden />
      </button>
    </li>
  );
}

// Beside the list while nobody is chosen: sign-up, and what the panel may do.
function About({ server, setup, canChange, busy, run, setSetup }: {
  server: ServerState; setup: SetupView | null; canChange: boolean; busy: string | null; run: ReturnType<typeof useChange>['run']; setSetup(next: SetupView): void;
}) {
  const env = server.environment;
  const [asking, setAsking] = useState(false);
  const [message, setMessage] = useState<Message>(null);
  const signup = setup?.signup;
  const console_ = server.components.find(({ name }) => name === 'zitadel')?.url;
  async function set(open: boolean, typed?: string) {
    setMessage(null);
    const outcome = await run('signup', 'signup.set', { open }, { typed });
    setAsking(false);
    if (outcome.state === 'done') setSetup({ ...setup!, signup: outcome.result });
    else setMessage({ good: false, text: why(outcome.code) });
  }
  const type = mustType('signup.set', { open: !signup?.open }, env);
  return (
    <>
      <div className="sec">
        <h2>Sign-up</h2>
        {!setup ? <p className="mute">Reading it from the server…</p> : !signup ? <p className="mute">It could not be read. Reload the page to try again.</p> : (
          <>
            <p>{signup.open ? 'Anyone can make an account on the login page. Apps still ask for a role, except the ones open to everyone.' : 'Only people you add have an account.'}</p>
            {!signup.switchable ? <p className="mute">This organization has a login policy of its own. Change it in the {console_ ? <a href={`${console_}/ui/console`} target="_blank" rel="noreferrer">Zitadel Console</a> : 'Zitadel Console'}.</p>
              : !canChange ? null
              : asking ? (
                <Confirm type={type} action={signup.open ? 'Close sign-up' : 'Open sign-up'} busy={busy === 'signup'} waiting={busy !== null} onConfirm={(typed) => set(!signup.open, typed)} onCancel={() => setAsking(false)}>
                  <p>{signup.open ? `Nobody can make a new account on ${env} by themselves. Existing accounts stay.` : `Anyone on the internet can make an account on ${env}.`}</p>
                </Confirm>
              ) : <button className="btn" disabled={busy !== null} onClick={() => setAsking(true)}>{signup.open ? 'Close sign-up…' : 'Open sign-up…'}</button>}
          </>
        )}
        <Said message={message} />
      </div>
      {!canChange && (
        <div className="sec">
          <h2>Only to look at</h2>
          <p>This server doesn&apos;t let the panel change people. To allow it, on the server as root:</p>
          <Command text="quarantine panel access people" />
        </div>
      )}
    </>
  );
}
