# Deploying Open Stitch with a Cloudflare Tunnel

Open Stitch is a static web app: every design is made and stored in the
visitor's own browser, so the server only hands out files. There is no
database, no account and nothing to back up on the server.

```
 visitor ──HTTPS──▶ Cloudflare ──tunnel──▶ cloudflared ──HTTP──▶ web (nginx, port 8080)
                                          └──────── your machine, Docker ────────┘
```

The tunnel connects outwards from your machine to Cloudflare, so you don't
open any port on your router or firewall. The web server listens only on
127.0.0.1 or on a private Docker network, so it can only be reached through
your Cloudflare hostname.

## On a server that already runs a tunnel (stitch.unrealwire.com)

`deploy/deploy.sh` runs only the app's web container and adds
`stitch.unrealwire.com` to the tunnel that is already on the server. It
doesn't start a second tunnel, and it leaves your other hostnames alone.

```sh
git clone https://github.com/ik-brahim/Open-stitch.git /opt/open-stitch
cd /opt/open-stitch
./deploy/deploy.sh --dry-run      # see what it would do; changes nothing
./deploy/deploy.sh                # deploy (asks before touching the tunnel)
```

Run it as a user that can use Docker. It uses `sudo` for the cloudflared
config file and service if it isn't root. To update later, run
`./deploy/deploy.sh` again: it pulls `main`, rebuilds and restarts the app,
and doesn't touch the tunnel when the route is already there.

**What it does**

1. **Finds the existing cloudflared**: a systemd service (`cloudflared*.service`)
   or a Docker container running `cloudflare/cloudflared`. It tells the two
   kinds of tunnel apart:
   - **Locally-managed** (a `config.yml` with `ingress:` rules).
   - **Dashboard-managed** (run with `--token`).
2. **Starts the app** from a compose file of its own (`deploy/.state/compose.yaml`).
   It **creates no Docker network**, so it works on servers where Docker has run
   out of address pools.
   - It is published on **127.0.0.1:8088** only.
   - If cloudflared runs in Docker, the app joins cloudflared's network
     instead and publishes no port.
   - It waits until the container is healthy.
3. **Records the other sites**: it notes how each other hostname on the
   tunnel answers.
4. **Adds the route** `stitch.unrealwire.com → http://127.0.0.1:8088`:
   - **Locally-managed:**
     1. Inserts the rule just above the catch-all `- service: http_status:404`,
        keeping every other line and comment.
     2. Shows the diff and checks it with `cloudflared tunnel ingress validate`.
     3. Saves a backup and restarts cloudflared. Your other hostnames drop
        for a few seconds during the restart.
   - **Dashboard-managed:** adds the public hostname through the Cloudflare
     API (no restart needed), after saving a backup of the tunnel's
     configuration.
5. **DNS**: creates a proxied CNAME `stitch.unrealwire.com →
   <tunnel-id>.cfargotunnel.com`. It uses `cloudflared tunnel route dns`, or
   the API. If the name already has another record, it stops; run again with
   `--force-dns` to replace it.
6. **Checks the other sites again.** If one stopped answering, it offers to
   roll the tunnel back at once.
7. **Waits** until `https://stitch.unrealwire.com/version.json` reports the
   new build.

**Dashboard-managed tunnel: API token.** Create one under *My Profile → API
Tokens → Create Token → Custom token* with these permissions:

- **Account › Cloudflare Tunnel › Edit**
- **Zone › DNS › Edit** (zone `unrealwire.com`)

Pass it as `CF_API_TOKEN=… ./deploy/deploy.sh`, or save it in
`deploy/.cf-api-token` (git-ignored, `chmod 600`). The script reads the
account and tunnel id from the running cloudflared's token. It never prints
either token.

**Other commands**

```sh
./deploy/deploy.sh --status          # container, build, tunnel and public check
./deploy/deploy.sh --rollback        # tunnel back as before the last change
./deploy/deploy.sh --port 8090       # if 8088 is taken (also in deploy/deploy.env)
./deploy/deploy.sh --yes             # no questions (cron, CI)
docker compose -p open-stitch -f deploy/.state/compose.yaml down   # stop the app
```

Defaults can be set in `deploy/deploy.env` (copy `deploy/deploy.env.example`).
If detection picks the wrong cloudflared, set `--config`, `--service` or
`--container`. `--mode manual` deploys the app and only prints the rule to add
yourself.

## On a server without a tunnel

### What you need

- A machine that stays on, with **Docker** and **Docker Compose** (Linux, a
  NAS, a small VPS, a Raspberry Pi 4/5 — the images are multi-architecture).
- A **Cloudflare account** with your domain on it (for example `example.com`).

### 1. Create the tunnel in Cloudflare

1. In the Cloudflare dashboard, open **Zero Trust → Networks → Tunnels** and
   choose **Create a tunnel** → **Cloudflared**. Name it `open-stitch`.
2. On the **Install and run a connector** page, pick **Docker**. The command
   shown ends with `--token eyJ…`: copy that long token. Don't run the command.
3. Next, add a **public hostname**:
   - Subdomain: `stitch` (or what you like), Domain: `example.com`
   - Service: type **HTTP**, URL **`web:8080`**
4. Save the tunnel.

### 2. Start it

```sh
git clone https://github.com/ik-brahim/Open-stitch.git
cd Open-stitch
cp .env.example .env
# edit .env and paste the token after TUNNEL_TOKEN=
docker compose --profile tunnel up -d --build
```

Check that both containers are up and the tunnel is connected:

```sh
docker compose ps                 # web should say "healthy"
docker compose logs cloudflared   # look for "Registered tunnel connection"
```

Open `https://stitch.example.com`. `https://stitch.example.com/version.json`
shows which build is live.

To try it on the machine itself before going public, uncomment the `ports:`
lines in `compose.yaml` and open <http://127.0.0.1:8080>.

### 3. Update to a new version

```sh
git pull
docker compose --profile tunnel up -d --build
```

People who have the app open see **"A new version of Open Stitch is ready —
Reload"**. Nothing is lost: designs stay in their browser.

## Recommended Cloudflare settings

All optional; the defaults work.

- **SSL/TLS → Edge Certificates**: turn on *Always Use HTTPS*. You can also
  turn on *HSTS* there once you're sure the hostname will stay on HTTPS.
- **Speed → Optimization**: leave *Rocket Loader* **off**. It rewrites script
  tags, which the app's Content Security Policy blocks.
- **Caching**: the defaults respect the app's headers. Scripts and styles are
  cached for a year, because their URLs change with each build; the page and
  the service worker are always revalidated. After deploying, there is no
  need to purge the cache.
- **Want to restrict who can open it later?** Put a **Cloudflare Access**
  application in front of the hostname (Zero Trust → Access → Applications).
  The app needs no change for that.

## Where the data lives

- Designs, palettes and settings are in the browser's **localStorage**.
- Version history is in **IndexedDB**, which has far more room.
- The app asks the browser to keep this storage even when space runs low. In
  **My designs** it shows how much is used.
- **Back up all designs** (in My designs) downloads one `.json` file with
  every design, its versions and saved palettes. **Restore a backup** adds
  them again, for example on another computer or browser. Clearing the
  browser's site data deletes the designs, so suggest regular backups.
- Nothing is sent to the server. The access log holds only the usual request
  lines (IP address, URL, browser).

## Security

- Strict **Content Security Policy**: scripts only from the site itself (no
  inline scripts, no `eval`), no framing, no plug-ins.
- `nosniff`, `Referrer-Policy`, `Permissions-Policy` (camera, microphone and
  location off), `Cross-Origin-Opener-Policy`.
- nginx runs as a **non-root** user, in a **read-only** container with all
  Linux capabilities dropped; hidden files are never served.
- Headers are defined once, in `deploy/nginx/security-headers.conf`.
  `scripts/serve.mjs` reads the same file, so tests run with the production
  headers.

## Locally-managed tunnel (instead of a token)

If you manage tunnels with the `cloudflared` command line:

```sh
cloudflared tunnel login
cloudflared tunnel create open-stitch
cloudflared tunnel route dns open-stitch stitch.example.com
cp deploy/cloudflared/config.example.yml deploy/cloudflared/config.yml
# fill in the tunnel id and hostname, and copy the credentials JSON
# (~/.cloudflared/<id>.json) into deploy/cloudflared/
docker compose -f compose.yaml -f compose.local-tunnel.yaml --profile tunnel up -d --build
```

The credentials file and `config.yml` are listed in `.gitignore`.

## Without Docker

Any static file server works:

1. Run `node scripts/build.mjs` and serve the `dist/` folder with the headers
   from `deploy/nginx/`.
2. Point `cloudflared tunnel run --token …` (installed as a system service) at
   that server, for example `http://localhost:8080`.

## Troubleshooting

| What you see | What to check |
| --- | --- |
| Cloudflare error **1033** | The tunnel isn't running: `docker compose logs cloudflared`. The token may be wrong. |
| **502 Bad Gateway** | With `deploy.sh`: `./deploy/deploy.sh --status`, and check that `curl http://127.0.0.1:8088/healthz` answers on the server. With the tunnel of its own: the service must be `http://web:8080`. |
| `all predefined address pools have been fully subnetted` | Fixed: `deploy.sh` creates no Docker network. Update the checkout (`git pull`) and run it again. |
| `deploy.sh` found the wrong cloudflared | Pass `--config`, `--service` or `--container`, or use `--mode manual`. |
| Old version still showing | Reload once more, or use the "new version" bar. `/version.json` shows what the server has. |
| `web` not healthy | `docker compose logs web`. |

## Building and testing locally

```sh
npm run build        # → dist/
npm run preview      # build, then serve at http://127.0.0.1:8080 with production headers
npm test             # engine and file-format tests
npm run test:ui      # browser smoke test
npm run test:prod    # build + offline, update, storage and header checks
python3 tests/deploy_check.py   # deploy.sh against stand-ins for docker, systemd, cloudflared and the API
```

CI runs all of these. It also builds the Docker image, tests the nginx
configuration, and checks the running container's headers.
