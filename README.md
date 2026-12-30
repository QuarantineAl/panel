# panel

A web page that shows everything on an organization's
[Quarantine platform](https://github.com/QuarantineAl/platform) servers.

**Being built.** The agent works; the page does not exist yet.

There is one panel per organization and one small agent on each of its
servers. They are the same image, and `ROLE` picks one:

- `ROLE=agent` asks its own server for its status every 10 seconds, over the
  unix socket of `quarantine panel api`, and sends it to each panel the server
  has joined. It opens no port. If the server does not answer, it says that,
  and never repeats an old status.
- `ROLE=panel` is the web page, on port 8080. For now it only answers
  `/healthz`.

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
docker build -t panel:local .
scripts/smoke.sh panel:local   # the image between a fake server and a fake panel
```

`scripts/fake-host.mjs` pretends to be a server, `scripts/fake-panel.mjs` a
panel.
