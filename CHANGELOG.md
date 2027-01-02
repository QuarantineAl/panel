# Changelog

## 0.13.1

- The history names a restarted app as the map does.
- After one of your own apps is turned on, the page no longer says that nobody may open it: its roles were kept.

## 0.13.0

- Turn your own apps off and on, like tools. While one is off, its deploys don't start it; turning it on runs its newest version. Needs platform 1.42.0.
- Restart an app as it is: same version, same data, nothing in git. Needs platform 1.42.0.
- To turn something off on prod, type its name instead of `prod`.

## 0.12.2

Small things in the list of a new server.

- "Cancel" closes the form for email or backups after it failed.
- An old page can't create a second app on GitHub, for a server or for the panel.
- When it is unclear whether a test message or a backup worked, the page no longer points to GitHub.
- Without its encryption key, the panel says why it can't be connected.
- An SFTP storage whose first backup failed no longer asks for the server's key again.
- "Later" says why it did not work. A lost connection is not reported as a lost role.
- The keyboard stays where you were after Connect, Choose, Later and Take up.
- After the browser's Back from GitHub, the button works again.

## 0.12.1

What one review of the whole first setup found.

- Security: before the page sends you to install a server's app, it asks GitHub whether the app is private. A server that someone took over could name an app of theirs.
- The list keeps asking after a lost answer, and stays on the page.
- A first deploy that runs or failed no longer shows as done, and can be tried again there.
- "Try again" looks first where the panel's app is installed now. An app that was deleted on GitHub can be disconnected right there.
- Every form says why its button can't be pressed yet, and the list says how to go on when the panel may only look.
- A dev server that stopped while it joined can get another code. One that was removed and set up again starts from nothing.
- What GitHub answered shows on the server it is about, and once.

## 0.12.0

- Add a dev server beside prod from the Servers page: type its address, and the page shows one command for the empty server and a code that works once, for an hour. The server shows up by itself, and its own list says what is left.
- A second server's files go into the repository that is already connected. Only the app that lets this server read it is new.
- Needs platform 1.41.0.

## 0.11.0

- Set up email on a new server from the first page. Your browser encrypts the password for your server, which tries the mail server with a real message before anything is saved. A button sends you a test message.
- Set up backups there too: a restic REST server, or any computer with SSH. The address is encrypted in the same way, the first backup starts at once, and the page says when the last one was.
- Choose first apps from a list that says how much memory each one uses.
- Email, backups, first apps and a second server can wait: set them aside, and take them up again from the side bar. Without backups the map keeps a reminder.
- Only for servers made with `quarantine setup`. Needs platform 1.40.0.

## 0.10.0

- Connect a new server to GitHub from the first page, in three steps: create the repository, connect the server, connect the panel. Then the server's files are saved there by themselves. When a step stops, the page says why, and it goes on where it was after a closed browser.
- The server gets its own app on GitHub. The panel passes on the code for it and never sees its key.
- Only for servers made with `quarantine setup`. The repository that yours is made from is not public yet.
- Needs platform 1.39.0.

## 0.9.0

- A server made with `quarantine setup` joins by itself, and the first page shows what is left to do: GitHub, email, backups and a second server. For now each one links to its guide.
- Needs platform 1.38.0 for the list. Servers you already have don't show it.

## 0.8.1

- The side bar is a card of its own now. It always fits the screen and stays there while you scroll, and a form's buttons stay in sight.
- On a phone it takes the whole screen.
- Every page begins at the same place, and forms have even spacing.
- Fixed: with the mouse over it, a red button's text could not be read.

## 0.8.0

- New page Programs: accounts for programs that call an app by themselves. Add one, give and take its roles, and remove it. Its password goes straight into the encrypted secrets of the app that uses it; no page shows it.
- Fixed: when an undo was refused, the page forgot the failed change it was for. It still offers Undo now, and other changes still wait for it.
- Settings that are numbers take only whole numbers.
- Fixed: the word "finished" beside a container broke into pieces on a narrow panel.
- Needs platform 1.37.0, and the level `manage`.

## 0.7.0

- Secrets: give an app a new password or key from the map. Your browser encrypts it for the one server that can open it; the panel, its database and GitHub never see it, and no page shows a saved value. It can be undone.
- Needs platform 1.36.0.

## 0.6.0

- Settings: what an app or a part of the platform declares can be changed from the map, for example Postgres's connections or the name of your organization. The page checks each value, says who is interrupted, and can undo it.
- The history shows the old and the new value.
- Needs platform 1.35.0.

## 0.5.0

- Turn SigNoz and the VPN on and off from the map. Turning one off has a step of its own that stops it; its data stays.
- Before SigNoz goes on, the page shows whether the server has enough memory for it.
- Fixed: a change that failed, and came with a later deploy after all, no longer shows as failed.
- Needs platform 1.34.0, and one more input in your `change.yml`. See its [release notes](https://github.com/QuarantineAl/platform/blob/main/CHANGELOG.md).

## 0.4.1

- Fixed: after a failed deploy the page showed clean-up steps and a general message. Now it shows the error that made it fail.

## 0.4.0

- Turn an app of the platform on or off from the map, or change its version. The page follows it step by step; when it fails it shows why, with Undo and Try again.
- On prod it first lists everything else that is merged and goes along, and you type `prod` to start.
- The changes go through your own GitHub repository. Connect it once on the Servers page: the panel can start your workflows there, and can't write files.
- The history has these changes too.
- Needs platform 1.31.0 on the panel's own server and on each server you want to change, the level `manage` there (`quarantine panel access manage`), and a new workflow in your repository. See [Change components](https://github.com/QuarantineAl/platform/blob/main/docs/site/guides/panel.md#change-components).

## 0.3.0

- New page People: who can sign in on a server, and their roles in every app. Search by name or email.
- Where the server allows it: add, invite and remove people, give and take roles, and open or close sign-up. Allow it on the server with `quarantine panel access people`.
- New page History: who changed what, on which server, and how it ended. Kept for 12 months.
- Before each change the panel asks Zitadel whether you are still a panel admin.
- The chosen server stays the same from page to page.
- Needs platform 1.29.0 on the panel's own server, and on each server whose people you want to see. Older servers still show on the map.

## 0.2.1

- Fixed: the page answered "431" to someone whose browser holds many login cookies of other apps on the same domain.

## 0.2.0

- Livelier: the map draws itself when the page opens, and a soft wave passes over it each time the server reports.
- A component that fails or recovers shows a ripple. Choosing one lights up everything it is connected to.
- Changing between map and table moves every component to its new place; changing between light and dark spreads from the button.
- The table shows each component's icon.
- With "reduce motion" switched on in your system, none of this moves.

## 0.1.0

- The page: every server as a live map or a table, with details for each component.
- Servers join with a one-time code and can be removed on the Servers page.
- The agent: sends a server's status to every panel the server has joined, every 10 seconds.
