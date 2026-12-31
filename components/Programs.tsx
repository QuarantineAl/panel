'use client';
import { Bot, ChevronRight } from 'lucide-react';
import NextLink from 'next/link';
import { useCallback, useEffect, useRef, useState } from 'react';
import type { MachinesView } from '../lib/machines.ts';
import type { App, Machine } from '../lib/messages.ts';
import type { ServerState, StateView } from '../lib/view.ts';
import { AddProgram, keysOf } from './AddProgram.tsx';
import { Bar } from './Bar.tsx';
import { Confirm } from './Confirm.tsx';
import { Command } from './Copy.tsx';
import { fold } from './motion.ts';
import { Notice } from './Panel.tsx';
import { Head, Said, type Message } from './Person.tsx';
import { Roles } from './Roles.tsx';
import { ServerChoices, useServerChoice } from './ServerChoice.tsx';
import { useChange } from './useChange.ts';
import { useComponentChange } from './useComponentChange.ts';
import { useServers } from './useServers.ts';
import { useSide } from './useSide.ts';
import { whyProgram } from './why.tsx';

type Props = { initial: StateView; org: string; logo: string | null; wanted?: string };
type Read = MachinesView | { refused: string };

export function Programs({ initial, org, logo, wanted }: Props) {
  const { state, now, link } = useServers(initial);
  const { server, choose, key } = useServerChoice(state.servers, wanted, state.servers[0]);
  const problem = !server ? null : !server.reachable ? 'not_reachable' : server.coreVersion && !server.operations.includes('machine.list') ? 'too_old' : null;
  const notice = <Notice link={link} now={now} state={state} server={server} />;
  return (
    <>
      <Bar org={org} logo={logo} here="programs" server={key}>
        {server && <ServerChoices servers={state.servers} link={link} value={key} onChange={choose} />}
      </Bar>
      {!server || problem || !server.coreVersion ? (
        <main className="page plain">
          {notice}
          <h1>{server ? `Programs on ${server.environment}` : 'No servers yet'}</h1>
          {server ? <p className="sub">{problem ? whyProgram(problem) : 'Waiting for its first report.'}</p>
            : <p><NextLink className="btn main" href="/servers">Add a server</NextLink></p>}
        </main>
      ) : <ProgramsOn key={server.id} server={server} now={now} notice={notice} />}
    </>
  );
}

async function get(server: string): Promise<Read> {
  try {
    const reply = await fetch(`/api/programs?server=${server}`, { redirect: 'manual', signal: AbortSignal.timeout(50_000) });
    if (reply.type === 'opaqueredirect' || reply.status === 401) return { refused: 'no-login' };
    if (reply.status === 403) return { refused: 'no-role' };
    return reply.ok ? await reply.json() : { refused: 'no_answer' };
  } catch { return { refused: 'no_answer' }; }
}

// A program can't manage the panel, so it is not offered that role.
const offered = (apps: App[]) => apps.map((app) => ({ ...app, roles: app.roles.filter(({ key }) => key !== 'panel:admin') })).filter(({ roles }) => roles.length > 0);

function ProgramsOn({ server, now, notice }: { server: ServerState; now: number; notice: React.ReactNode }) {
  const env = server.environment;
  const [read, setRead] = useState<Read | null>(null);
  const [open, setOpen] = useState<string | null>(null); // 'add', or a name
  const [message, setMessage] = useState<Message>(null);
  const { busy, run } = useChange(server.id);
  const { job, refresh } = useComponentChange(server);
  const page = useRef<HTMLElement>(null);
  const latest = useRef(open);
  latest.current = open;

  const reload = useCallback(async () => { setRead(await get(server.id)); }, [server.id]);
  useEffect(() => { void reload(); }, [reload]);

  // When adding one ends, the list is read again. `ended`: the last end that
  // was seen; one from before the page opened is not news.
  const adding = job?.change?.action === 'machine-add' ? job.change : null;
  const ended = useRef<string | null>(null);
  useEffect(() => {
    if (!job) return;
    const end = adding?.result ? `${adding.id} ${adding.result}` : '';
    const before = ended.current;
    ended.current = end;
    if (!adding || !end || before === null || before === end) return;
    void (async () => {
      await reload();
      if (adding.result !== 'done' || latest.current !== 'add') return;
      const [id, secret] = keysOf(adding.program!);
      const user = server.components.find(({ name }) => name === adding.app);
      setOpen(adding.program);
      setMessage({ good: true, text: adding.app === 'zitadel' ? 'Added.' : <>Added. {user?.title ?? adding.app} gets its name and password as <code>{id}</code> and <code>{secret}</code>.</> });
    })();
  }, [job, adding, reload, server.components]);

  const view = read && !('refused' in read) ? read : null;
  const program = view?.machines.find(({ name }) => name === open);
  const side = open === 'add' || program ? open : null;
  const show = (next: string | null) => { setOpen(next); setMessage(null); };
  useSide(page, side, (id) => (id === 'add' ? '[data-add]' : `[data-program="${id}"] button`), () => show(null));
  const canChange = server.access === 'manage';
  const apps = view?.apps ? offered(view.apps) : null;

  async function change(who: Machine, label: string, op: string, more: object, typed?: string) {
    setMessage(null);
    const outcome = await run(label, op, { user_id: who.user_id, name: who.name, ...more }, {
      typed, async after({ state }) {
        if (op === 'machine.remove' && state === 'done') await fold(page.current?.querySelector<HTMLElement>(`[data-program="${CSS.escape(who.name)}"]`) ?? null);
        await reload();
      },
    });
    if (outcome.state !== 'done') setMessage({ good: false, text: <>{who.name}: {whyProgram(outcome.code)}</> });
    else if (op === 'machine.remove') { setOpen((old) => (old === who.name ? null : old)); setMessage({ good: true, text: <>{who.name} is removed from {env}.</> }); }
  }

  const about = <About env={env} canChange={canChange} />;
  return (
    <main className={`page ${side ? 'open' : ''}`} ref={page}>
      <div className="head">
        <div><h1>Programs on {env}</h1><p className="sub">Accounts for programs that call an app by themselves, such as a nightly report. Each server has its own.</p></div>
        {canChange && <button className="btn main" data-add onClick={() => show('add')}><Bot className="i" aria-hidden />{adding?.result === null ? 'See how it goes' : 'Add a program'}</button>}
      </div>
      {notice}
      <section aria-label="Programs">
        {!side && <Said message={message} />}
        {!read ? <div className="ghosts" role="status"><span className="vh">Reading the programs on {env}…</span>{[52, 38, 60].map((width) => <i key={width} style={{ '--w': `${width}%` } as React.CSSProperties} />)}</div>
          : !view ? <div className="empty"><p>{whyProgram((read as { refused: string }).refused)}</p><button className="btn" onClick={() => { setRead(null); void reload(); }}>Try again</button></div>
          : view.machines.length === 0 ? <div className="empty"><p>No program has an account yet.</p></div>
          : (
            <ul className="people">
              {[...view.machines].sort((a, b) => Number(a.locked) - Number(b.locked)).map((one) => (
                <li key={one.user_id} data-program={one.name}>
                  <button onClick={() => show(one.name)} aria-pressed={one.name === side}>
                    <span className="who"><b>{one.name}</b></span>
                    <span className="what">
                      {one.locked ? <span className="pill">Used by the platform</span> : !one.saved && <span className="pill unexpected">Password not saved</span>}
                      {one.roles.length > 0 && <span className="roles">{one.roles.map(({ role }) => role).join(', ')}</span>}
                    </span>
                    <ChevronRight className="i" aria-hidden />
                  </button>
                </li>
              ))}
            </ul>
          )}
      </section>
      <div className="below">{about}</div>
      <aside aria-label="Details"><div className="slide">
        {open === 'add' && canChange ? <AddProgram server={server} view={view} apps={apps} job={job} now={now} refresh={refresh} onClose={() => show(null)} />
          : program ? <Details key={program.user_id} program={program} apps={apps} env={env} canChange={canChange} busy={busy} message={message} onChange={change} onClose={() => show(null)} />
          : <div className="insp">{about}</div>}
      </div></aside>
    </main>
  );
}

const About = ({ env, canChange }: { env: string; canChange: boolean }) => (
  <>
    <div className="sec">
      <h2>What these are for</h2>
      <p>A program signs in with a name and a password, without a person. A role decides what it may do, as for people.</p>
      <p>The password goes straight into the encrypted secrets of {env}. This page never sees it.</p>
    </div>
    {!canChange && (
      <div className="sec">
        <h2>Only to look at</h2>
        <p>This server doesn&apos;t let the panel change programs. To allow it, on the server as root:</p>
        <Command text="quarantine panel access manage" />
      </div>
    )}
  </>
);

function Details({ program, apps, env, canChange, busy, message, onChange, onClose }: {
  program: Machine; apps: App[] | null; env: string; canChange: boolean; busy: string | null; message: Message;
  onChange(who: Machine, label: string, op: string, more: object, typed?: string): Promise<void>; onClose(): void;
}) {
  const [removing, setRemoving] = useState(false);
  const may = canChange && !program.locked;
  const has = (app: string, role: string) => program.roles.some((one) => one.app === app && one.role === role);
  const other = program.roles.filter((one) => !apps?.some((app) => app.app === one.app && app.roles.some(({ key }) => key === one.role)));
  return (
    <div className="insp">
      <Head title={program.name} onClose={onClose} />
      <Said message={message} />
      {program.locked ? <p className="about">The platform uses this account, or it has rights in Zitadel itself. So it can&apos;t be changed here.</p> : (
        <div className="act">
          <h3>Password</h3>
          {program.saved ? <><p>To see it, on {env} as root:</p><Command text={`quarantine machine show ${program.name}`} /></>
            : <p className="warn">It is not saved on {env}. If you don&apos;t have it either, remove this program and add it again.</p>}
        </div>
      )}
      <div className="act">
        <h3>Roles</h3>
        {!apps ? <p>The apps&apos; roles could not be read. Reload the page to try again.</p> : (
          <>
            {may && <p>They count from its next sign-in.</p>}
            <Roles apps={apps} has={has} busy={busy} locked={busy !== null} onChange={may ? (app, role, on) => void onChange(program, `${app.app} ${role}`, on ? 'machine.grant' : 'machine.revoke', { app: app.app, role }) : undefined} />
          </>
        )}
        {other.length > 0 && <p>{apps && 'Also: '}{other.map((one) => `${one.role} (${one.app})`).join(', ')}</p>}
      </div>
      {may && (
        <div className="act">
          {removing ? (
            <Confirm type={program.name} action={`Remove from ${env}`} danger busy={busy === 'remove'} waiting={busy !== null} onConfirm={(typed) => void onChange(program, 'remove', 'machine.remove', {}, typed)} onCancel={() => setRemoving(false)}>
              <h3>Remove {program.name}?</h3>
              <ul className="plainlist"><li>Whatever uses it stops working at once.</li><li>This can&apos;t be undone.</li><li>It counts for {env} only.</li></ul>
            </Confirm>
          ) : <button className="btn" onClick={() => setRemoving(true)} disabled={busy !== null}>Remove from {env}…</button>}
        </div>
      )}
    </div>
  );
}
