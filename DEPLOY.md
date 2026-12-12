# Deploying Open Stitch with a Cloudflare Tunnel

Open Stitch is a static web app: every design is made and stored in the
visitor's own browser, so the server only hands out files. There is no
database, no account and nothing to back up on the server.

```
 visitor ──HTTPS──▶ Cloudflare ──tunnel──▶ cloudflared ──HTTP──▶ web (nginx, port 8080)
                                          └──────── your machine, Docker ────────┘
```

The tunnel connects outwards from your machine to Cloudflare, so you don't
open any port on your router or firewall, and the web server publishes no
port at all: it can only be reached through your Cloudflare hostname.

## What you need

- A machine that stays on, with **Docker** and **Docker Compose** (Linux, a
  NAS, a small VPS, a Raspberry Pi 4/5 — the images are multi-architecture).
- A **Cloudflare account** with your domain on it (for example `example.com`).

## 1. Create the tunnel in Cloudflare

1. In the Cloudflare dashboard, open **Zero Trust → Networks → Tunnels** and
   choose **Create a tunnel** → **Cloudflared**. Name it `open-stitch`.
2. On the **Install and run a connector** page, pick **Docker**. The command
   shown ends with `--token eyJ…`: copy that long token. Don't run the command.
3. Next, add a **public hostname**:
   - Subdomain: `stitch` (or what you like), Domain: `example.com`
   - Service: type **HTTP**, URL **`web:8080`**
4. Save the tunnel.

## 2. Start it

```sh
git clone https://github.com/ik-brahim/Open-stitch.git
cd Open-stitch
cp .env.example .env
# edit .env and paste the token after TUNNEL_TOKEN=
docker compose up -d --build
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

## 3. Update to a new version

```sh
git pull
docker compose up -d --build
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
docker compose -f compose.yaml -f compose.local-tunnel.yaml up -d --build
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
| **502 Bad Gateway** | The public hostname's service must be `http://web:8080`, not `localhost`. |
| Old version still showing | Reload once more, or use the "new version" bar. `/version.json` shows what the server has. |
| `web` not healthy | `docker compose logs web`. |

## Building and testing locally

```sh
npm run build        # → dist/
npm run preview      # build, then serve at http://127.0.0.1:8080 with production headers
npm test             # engine and file-format tests
npm run test:ui      # browser smoke test
npm run test:prod    # build + offline, update, storage and header checks
```

CI runs all of these. It also builds the Docker image, tests the nginx
configuration, and checks the running container's headers.
