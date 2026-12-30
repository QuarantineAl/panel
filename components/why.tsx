// Why something did not work, in words, by the code that says so.
import type { ReactNode } from 'react';

export const PEOPLE_SINCE = '1.29.0'; // the platform's first release that shows people

const WHY: Record<string, string> = {
  expired: 'The server got this too late, so it did nothing. Try again.',
  busy: 'Another change is running on this server. Try again in a moment.',
  unconfirmed: 'The panel can\'t tell whether this worked. Check what the server shows now.',
  unread: 'The panel can\'t tell whether this worked, and the server didn\'t answer when it looked again.',
  changed: 'This account changed in the meantime, so nothing was done. Look at it again.',
  exists: 'This email already has an account here.',
  shared_email: 'Two accounts have this email, so the panel can\'t tell them apart. Sort it out in the Zitadel Console.',
  zitadel_admin: 'Zitadel admins can\'t be changed here. Use the Zitadel Console.',
  customer: 'This account belongs to an app, and is removed there.',
  has_password: 'They already set a password. They can use "forgot password" on the login page.',
  unknown_role: 'That role doesn\'t exist on this server any more.',
  no_answer: 'The server didn\'t answer. Try again.',
  not_switchable: 'Sign-up is set in the Zitadel Console for this organization.',
  not_reachable: 'This server can\'t be reached right now.',
  'no-role': 'You are not a panel admin any more, so nothing was changed.',
  no_role: 'They were not a panel admin any more.',
  unavailable: 'Zitadel doesn\'t answer, so the panel can\'t check who you are. Nothing was changed.',
  typed: 'What you typed doesn\'t match.',
  bad_request: 'The server doesn\'t accept this email or name.',
};

export function why(code: string, email = '<email>'): ReactNode {
  if (code === 'no-login') return <>Your session ended. <a href="/oauth2/start?rd=%2Fpeople">Sign in again</a></>;
  if (code === 'not_allowed') return <>This server doesn&apos;t allow changes from the panel. On the server, as root: <code>quarantine panel access people</code></>;
  if (code === 'panel_admin') return <>Panel admins are managed on the server, with <code>quarantine user</code>.</>;
  if (code === 'email_failed') return <>No email went out. On the server: <code>quarantine user invite {email}</code></>;
  if (code === 'too_old') return <>This server needs platform {PEOPLE_SINCE} or newer. <a href="https://quarantine.al/docs" target="_blank" rel="noreferrer">How to update it</a></>;
  return Object.hasOwn(WHY, code) ? WHY[code] : 'Something went wrong on the server. Its log says why.';
}
