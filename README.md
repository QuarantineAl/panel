# panel

A web page that shows everything on an organization's
[Quarantine platform](https://github.com/QuarantineAl/platform) servers.

It draws each server as a map: what runs, what needs attention, what is off.
It only looks; it changes nothing.

To use it, follow
[The panel](https://github.com/QuarantineAl/platform/blob/main/docs/site/guides/panel.md)
in the platform's docs. The rest of this page is for working on it.

There is one panel per organization and one small agent on each of its
servers. They are the same image, and `ROLE` picks one:

- `ROLE=agent` asks its own server for its status every 10 seconds, over the
  unix socket of `quarantine panel api`, and sends it to each panel the server
  has joined. It opens no port. If the server does not answer, it says that,
  and never repeats an old status.
- `ROLE=panel` is the web page, on port 8080. It keeps the last status of
  each server in Postgres. Its own tables are made at start.

## Settings of the panel

| Variable | |
|---|---|
| `DATABASE_HOST`, `DATABASE_PORT`, `DATABASE_NAME`, `DATABASE_USER`, `DATABASE_PASSWORD` | Postgres |
| `OIDC_ISSUER`, `OIDC_CLIENT_ID`, `OIDC_PROJECT_ID` | who may have made a login token, and for whom |
| `PANEL_URL` | its own address, shown in the join command |
| `PANEL_ORG_TITLE`, `PANEL_ORG_LOGO_URL` | the name and logo on the page (optional) |

A login proxy (oauth2-proxy) must stand in front of it and send the person's
Zitadel ID token as `Authorization: Bearer`. The panel checks that token on
every request and asks for the role `panel:admin`. Only `/agent/` works
without a login; it takes a join code or a server's token.

## Settings of the agent

| Variable | Default | |
|---|---|---|
| `PANEL_API_SOCKET` | `/run/quarantine-panel/api.sock` | the server's socket |
| `PANELS_FILE` | `/config/panels.json` | the joined panels, written by `quarantine panel join` |

The container needs group `64710` (`group_add`) to read both. Mount the
folders that hold them, not the files themselves: both can be replaced while
the agent runs.

## What the agent sends

`POST <panel>/agent/v1/status` with `Authorization: Bearer <token>`. The body
is what `quarantine status --json` prints
([example](scripts/fixtures/status.json)), or
`{"schema":1,"error":"status_unavailable"}`.

## Work on it

Needs Node 26 and Docker.

```bash
npm ci
npm test
npm run typecheck
npm run demo                   # the page with two invented servers
npm run build && npm run e2e   # the same in a real browser (npx playwright install chromium)
docker build -t panel:local .
scripts/smoke.sh panel:local   # the image between a fake server and a fake panel
```

`scripts/fake-host.mjs` pretends to be a server, `scripts/fake-panel.mjs` a
panel, `scripts/fake-login.mjs` Zitadel. `scripts/dev.mjs` puts them together.

Colors and sizes come from `@quarantineal/design-tokens`, copied into
`app/globals.css` so that this public repository needs no private package.
