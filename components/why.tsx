// Why something did not work, in words, by the code that says so.
import type { ReactNode } from 'react';

export const PEOPLE_SINCE = '1.29.0'; // the platform's first release that shows people
const COMPONENTS_SINCE = '1.31.0'; // and that lets a panel change components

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
  if (code === 'too_old') return <>This server needs platform {PEOPLE_SINCE} or newer. <a href="https://github.com/QuarantineAl/platform/blob/main/docs/site/cli/core.md" target="_blank" rel="noreferrer">How to update it</a></>;
  return Object.hasOwn(WHY, code) ? WHY[code] : 'Something went wrong on the server. Its log says why.';
}

// The same for turning components on and off.
const WHY_COMPONENT: Record<string, string> = {
  changed: 'This was changed in the meantime, so nothing was done. Look at it again.',
  locked: 'This can\'t be changed from the panel.',
  bad_version: 'That is not a version.',
  bad_value: 'The server doesn\'t take this value.',
  not_loaded: 'The app doesn\'t load its secrets file, so it would not get this. The lines its compose file needs are shown with its secrets.',
  not_encrypted: 'Your browser could not encrypt it, so nothing was sent. Try a newer browser.',
  programs_too_old: 'This server needs platform 1.37.0 or newer for this.',
  steps_too_old: 'This server needs platform 1.40.0 or newer for this.',
  settings_too_old: 'This server needs platform 1.35.0 or newer to show its settings.',
  no_containers: 'It has no containers on this server, so there is nothing to restart. The next deploy makes them again.',
  failed: 'It failed. The log on GitHub says why.',
  cancelled: 'It was stopped.',
  no_runner: 'The server\'s runner did not pick it up within 15 minutes, so it was dropped. Nothing was changed.',
  not_started: 'GitHub did not start it. Nothing was changed.',
  replaced: 'It is in git. Either a newer deploy took its place and brings it in a moment, or someone cancelled it on GitHub.',
  unfinished: 'Another change is in git, but not on this server. Undo it or try it again first.',
  github_refused: 'GitHub refused to start it. Check the connection on the Servers page.',
  github_down: 'GitHub doesn\'t answer. Try again in a moment.',
  unconfirmed: 'The panel can\'t tell how this ended. Look at it on GitHub.',
};
export function whyComponent(code: string): ReactNode {
  if (code === 'not_allowed') return <>This server doesn&apos;t let the panel change components. On the server, as root: <code>quarantine panel access manage</code></>;
  if (code === 'not_connected') return <>GitHub is not connected. <a href="/servers#github">Connect it</a></>;
  if (code === 'too_old') return <>This server needs platform {COMPONENTS_SINCE} or newer. <a href="https://github.com/QuarantineAl/platform/blob/main/docs/site/cli/core.md" target="_blank" rel="noreferrer">How to update it</a></>;
  return Object.hasOwn(WHY_COMPONENT, code) ? WHY_COMPONENT[code] : why(code);
}
// A restart is never on GitHub.
export const whyRestart = (code: string): ReactNode => (code === 'unconfirmed' ? why(code) : whyComponent(code));

// And for programs.
const WHY_PROGRAM: Record<string, string> = {
  changed: 'This program changed in the meantime, so nothing was done. Look at it again.',
  locked: 'The platform uses this account, so it can\'t be changed here.',
  bad_request: 'The server doesn\'t accept this name.',
  too_old: 'This server needs platform 1.37.0 or newer to show its programs.',
};
export function whyProgram(code: string): ReactNode {
  if (code === 'no-login') return <>Your session ended. <a href="/oauth2/start?rd=%2Fprograms">Sign in again</a></>;
  if (code === 'not_allowed') return <>This server doesn&apos;t let the panel change programs. On the server, as root: <code>quarantine panel access manage</code></>;
  return Object.hasOwn(WHY_PROGRAM, code) ? WHY_PROGRAM[code] : why(code);
}

// And for connecting GitHub.
const WHY_GITHUB: Record<string, string> = {
  not_created: 'GitHub did not finish creating the app. Start again.',
  not_installed: 'The app is not installed yet. Install it on your platform repository.',
  many_repositories: 'The app is installed on more than one repository. On GitHub, choose only your platform repository, then check again.',
  wrong_rights: 'The app may do more, or less, than it should. On GitHub, leave only "Actions: read and write", then check again.',
  no_workflow: 'That repository has no change.yml on its main branch. Add it as the guide shows, then check again.',
  github_down: 'GitHub did not answer. Try again in a moment.',
  github_refused: 'GitHub refused. The app may be deleted there: disconnect it here, and connect again.',
  foreign_app: 'This server names an app on GitHub that anyone can install. Its own app is private, so don\'t install that one. Start over. If it happens again, someone may have got into this server.',
  bad_name: 'That is not the name of a GitHub organization.',
  github_code: 'GitHub\'s answer could not be used. Start again: it works only once, and for an hour.',
  github_owner: 'The app was created in another organization. Delete it there, then start again in yours.',
  unconfirmed: 'The panel can\'t tell whether this worked. Wait a moment, and look at what the page shows then.',
  panel_silent: 'The panel didn\'t answer. Check your connection, or reload the page if your session ended.',
  app_changed: 'This server\'s app was created, or replaced, in the meantime. Nothing was done. Look at what the page shows now.',
  panel_connected: 'The panel has its app already. Reload the page.',
  already_connected: 'This server is already connected to a repository.',
  other_repository: 'The panel\'s app is installed on another repository than this server\'s. On GitHub, choose this server\'s repository only, then try again.',
  not_allowed: 'You are not a panel admin any more, or your session ended. Reload the page.',
  mail_login: 'The mail server refused the name or the password.',
  mail_unreachable: 'The mail server can\'t be reached at this address and port.',
  mail_tls: 'The mail server offers no encryption on this port. Most use 587 or 465.',
  mail_sender: 'The mail server doesn\'t send for this sender address.',
  mail_recipient: 'The mail server refused your address.',
  mail_refused: 'The mail server refused the message.',
  no_mail_server: 'No mail server is set up.',
  no_email: 'Your account has no email address, so there is nowhere to send it.',
  already_on: 'Backups are on already. To use another storage, run "quarantine backup init" on the server.',
  no_storage: 'There is no storage yet.',
  bad_address: 'That is not the address of a storage that can be used.',
};
export function whyGitHub(code: string): ReactNode {
  if (code === 'github_closed') return <>A new server can be connected only within a week after its setup, so that nobody else does it later. To allow it again, on the server: <code>sudo quarantine panel access manage</code></>;
  if (code === 'not_manage') return <>This server doesn&apos;t let the panel set it up. On the server, as root: <code>quarantine panel access manage</code></>;
  return Object.hasOwn(WHY_GITHUB, code) ? WHY_GITHUB[code] : whyComponent(code);
}
