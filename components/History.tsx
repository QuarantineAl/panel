'use client';
import { useRef, useState } from 'react';
import type { HistoryEntry } from '../lib/view.ts';
import { Bar, Choices } from './Bar.tsx';
import { keyOf, nameOf, useServerChoice } from './ServerChoice.tsx';
import { span } from './time.ts';
import { why, whyComponent, whyGitHub, whyProgram, whyRestart } from './why.tsx';

type Server = { id: string; environment: string; domain: string };
type Props = { servers: Server[]; initial: HistoryEntry[]; pageSize: number; now: string; org: string; logo: string | null; wanted?: string };

// What was done, and the same words for when it was only tried.
function words({ action, target, server, detail }: HistoryEntry): [string, string] {
  const who = target ?? 'someone';
  const role = `${detail.role} in ${detail.app}`;
  const roles = detail.roles?.length ? ` with ${detail.roles.map((one) => one.role).join(', ')}` : '';
  const version = detail.version || "the platform's default version";
  const sentences: Record<string, [string, string]> = {
    'person.add': [`Added ${who}${roles}`, `Add ${who}${roles}`],
    'person.invite': [`Sent ${who} the email again`, `Send ${who} the email again`],
    'person.grant': [`Gave ${who} ${role}`, `Give ${who} ${role}`],
    'person.revoke': [`Took ${role} from ${who}`, `Take ${role} from ${who}`],
    'person.remove': [`Removed ${who}`, `Remove ${who}`],
    'signup.set': detail.open ? ['Opened sign-up', 'Open sign-up'] : ['Closed sign-up', 'Close sign-up'],
    'component.on': [`Turned on ${detail.app}`, `Turn on ${detail.app}`],
    'component.off': [`Turned off ${detail.app}`, `Turn off ${detail.app}`],
    'component.version': [`Changed ${detail.app} to ${version}`, `Change ${detail.app} to ${version}`],
    'component.set': [`Changed the settings of ${detail.app}`, `Change the settings of ${detail.app}`],
    'component.secret': [`Set the secret “${detail.secret}” of ${detail.app}`, `Set the secret “${detail.secret}” of ${detail.app}`],
    'component.secret-undo': [`Put back the secret “${detail.secret}” of ${detail.app}`, `Put back the secret “${detail.secret}” of ${detail.app}`],
    'component.machine-add': [`Added the program ${detail.program} with ${detail.role}, used ${detail.elsewhere ? 'somewhere else' : `by ${detail.app}`}`, `Add the program ${detail.program} with ${detail.role}`],
    'machine.grant': [`Gave the program ${who} ${role}`, `Give the program ${who} ${role}`],
    'machine.revoke': [`Took ${role} from the program ${who}`, `Take ${role} from the program ${who}`],
    'machine.remove': [`Removed the program ${who}`, `Remove the program ${who}`],
    'component.first-save': ['Saved the files of this server on GitHub', 'Save the files of this server on GitHub'],
    'component.email': [`Set the mail server to ${detail.host}`, `Set the mail server to ${detail.host}`],
    'app.restart': [`Restarted ${detail.app}`, `Restart ${detail.app}`],
    'smtp.test': [`Sent ${who} a test message`, `Send ${who} a test message`],
    'backup.set': ['Started setting up backups', 'Set up backups'],
    'component.again': [`Tried ${detail.app} again`, `Try ${detail.app} again`],
    'github.create': server ? [`Created the app of ${server} on GitHub`, `Create the app of ${server} on GitHub`] : ['Created the app on GitHub', 'Create the app on GitHub'],
    'github.connect': server ? [`Asked ${server} to connect to GitHub`, `Ask ${server} to connect to GitHub`] : [`Connected GitHub to ${detail.app}`, `Connect GitHub to ${detail.app}`],
    'github.disconnect': ['Disconnected GitHub', 'Disconnect GitHub'],
    'join_code.create': ['Made a join code', 'Make a join code'],
    'server.join': ['Joined the server to the panel', 'Join the server'],
    'server.remove': ['Removed the server from the panel', 'Remove the server'],
  };
  return Object.hasOwn(sentences, action) ? sentences[action] : [action, action];
}

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
// In UTC, like the servers' logs.
function utc(at: string): string {
  const date = new Date(at);
  return `${date.getUTCDate()} ${MONTHS[date.getUTCMonth()]} ${date.getUTCFullYear()}, ${at.slice(11, 16)} UTC`;
}

export function History({ servers, initial, pageSize, now, org, logo, wanted }: Props) {
  const { server, choose, key } = useServerChoice(servers, wanted);
  const [entries, setEntries] = useState(initial);
  const [end, setEnd] = useState(initial.length < pageSize);
  const [state, setState] = useState<'ok' | 'reading' | 'failed'>('ok');

  const asked = useRef(0); // only the last question's answer counts

  async function read(serverId: string | undefined, before?: string) {
    const mine = ++asked.current;
    setState('reading');
    try {
      const query = new URLSearchParams({ ...(serverId && { server: serverId }), ...(before && { before }) });
      const reply = await fetch(`/api/history?${query}`, { redirect: 'manual', signal: AbortSignal.timeout(8_000) });
      if (!reply.ok) throw new Error();
      const next = await reply.json() as HistoryEntry[];
      if (mine !== asked.current) return;
      setEntries((old) => (before ? [...old, ...next] : next));
      setEnd(next.length < pageSize);
      setState('ok');
    } catch { if (mine === asked.current) setState('failed'); }
  }
  const pick = (next: string) => {
    choose(next);
    void read(servers.find((one) => keyOf(one, servers) === next)?.id);
  };

  return (
    <>
      <Bar org={org} logo={logo} here="history" server={key}>
        <Choices name="Server" value={key} onChange={pick} choices={[{ value: '', label: 'All servers' }, ...servers.map((one) => ({ value: keyOf(one, servers), label: nameOf(one, servers) }))]} />
      </Bar>
      <main className="page plain">
        <h1>History</h1>
        <p className="sub">Changes made with this panel, for the last 12 months. What was done on a server itself is in that server&apos;s log.</p>
        {state === 'failed' && <div className="notice" role="alert"><span>The history could not be read. <a href="/history">Reload the page</a></span></div>}
        {entries.length === 0 ? <p>Nothing was changed yet.</p> : (
          <ol className="history">
            {entries.map((entry) => {
              const [done, tried] = words(entry);
              const { result, detail } = entry;
              return (
                <li key={entry.id}>
                  <div className="grow">
                    <b>{result === 'done' ? done : tried}</b>
                    {result === null ? <span className="pill starting">{entry.action.startsWith('component.') ? 'Still going' : 'Waiting for the server'}</span>
                      : result === 'replaced' ? <span className="pill">Left to a newer deploy</span>
                      : result === 'unconfirmed' ? <span className="pill unexpected">Can&apos;t tell whether it worked</span>
                      : result !== 'done' && <span className="pill attention">Not done</span>}
                    {detail.settings?.map(({ title, from, to }) => <small key={title}>{title}: {from} → {to}</small>)}
                    {result && result !== 'done' && result !== 'unconfirmed' && <small>{entry.action.startsWith('component.') ? whyComponent(result) : entry.action === 'app.restart' ? whyRestart(result) : entry.action.startsWith('machine.') ? whyProgram(result) : /^(github|smtp|backup)\./.test(entry.action) ? whyGitHub(result === 'not_allowed' ? 'not_manage' : result) : why(result, entry.target ?? undefined)}</small>}
                    <small>{entry.actor ?? 'Someone'}{entry.server && ` on ${entry.server}`}</small>
                  </div>
                  <time dateTime={entry.at}>{span(entry.at, Date.parse(now))} ago<small>{utc(entry.at)}</small></time>
                </li>
              );
            })}
          </ol>
        )}
        {!end && <button className="btn" disabled={state === 'reading'} onClick={() => read(server?.id, entries.at(-1)?.id)}>{state === 'reading' ? 'Reading…' : 'Show older'}</button>}
      </main>
    </>
  );
}
