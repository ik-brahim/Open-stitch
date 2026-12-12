"""
Runs deploy/deploy.sh against stand-ins for docker, systemctl, cloudflared,
curl and the Cloudflare API, to check what it does to an existing tunnel:

  1. cloudflared as a systemd service with a config file (locally-managed)
  2. the same, as a dry run: nothing changes
  3. running it again: nothing to change
  4. rollback restores the original config
  5. cloudflared in Docker with a token (dashboard-managed, via the API),
     on a user-defined Docker network
  6. another site on the tunnel breaks after the change: automatic rollback
  7. the DNS name already points elsewhere: stops without --force-dns

    python3 tests/deploy_check.py
"""
import http.server, json, os, pathlib, shutil, subprocess, sys, tempfile, threading, base64

ROOT = pathlib.Path(__file__).resolve().parent.parent
SCRIPT = ROOT / 'deploy' / 'deploy.sh'
failures, passed = [], 0


def check(ok, label, detail=''):
    global passed
    if ok:
        passed += 1; print('  ok  ', label)
    else:
        failures.append(label); print('  FAIL', label, ('\n' + detail[-3000:]) if detail else '')


CONFIG = """tunnel: 6ff42ae2-765d-4adf-8112-31c55c1551ef
credentials-file: /etc/cloudflared/6ff42ae2-765d-4adf-8112-31c55c1551ef.json

ingress:
  # main site
  - hostname: unrealwire.com
    service: http://localhost:3000
  - hostname: api.unrealwire.com
    service: http://localhost:4000
  - service: http_status:404
"""

STUBS = {
    # $STUB_DIR/state holds files that the stubs read and write
    'systemctl': r'''#!/usr/bin/env bash
echo "systemctl $*" >> "$STUB_DIR/calls"
case "$1" in
  list-units) [[ -f "$STUB_DIR/state/systemd" ]] && echo "cloudflared.service loaded active running cloudflared" ;;
  cat) [[ -f "$STUB_DIR/state/systemd" ]] || exit 1
       echo "[Service]"; echo "ExecStart=/usr/bin/cloudflared --no-autoupdate --config $STUB_DIR/etc/config.yml tunnel run" ;;
  restart) touch "$STUB_DIR/state/restarted"; [[ -f "$STUB_DIR/state/break-on-restart" ]] && touch "$STUB_DIR/state/broken"; exit 0 ;;
  is-active) exit 0 ;;
esac
''',
    'docker': r'''#!/usr/bin/env bash
echo "docker $*" >> "$STUB_DIR/calls"
case "$1" in
  compose) [[ "$2" == version ]] && { echo "Docker Compose version v2.30.0"; exit 0; }
           cp "$STUB_DIR/../repo/deploy/.state/compose.yaml" "$STUB_DIR/state/compose.yaml" 2>/dev/null || true
           exit 0 ;;
  ps) if [[ " $* " == *" --filter "* ]]; then exit 0; fi
      [[ -f "$STUB_DIR/state/docker-tunnel" ]] && echo "tunnel-cf cloudflare/cloudflared:2025.11.1"; exit 0 ;;
  inspect)
    if [[ "$2" == tunnel-cf ]]; then
      case "$*" in
        *NetworkMode*) echo "proxy-net" ;;
        *Networks*) echo "proxy-net " ;;
        *Mounts*) ;;
        *) echo "[\"tunnel\",\"--no-autoupdate\",\"run\",\"--token\",\"$(cat "$STUB_DIR/state/token")\"] null null" ;;
      esac
    else echo healthy; fi ;;
  exec) echo '{"build": "6.1.0-test"}' ;;
  restart) touch "$STUB_DIR/state/restarted" ;;
  network) echo 172.17.0.1 ;;
esac
''',
    'cloudflared': r'''#!/usr/bin/env bash
echo "cloudflared $*" >> "$STUB_DIR/calls"
case "$*" in
  *"ingress validate"*) grep -q "http_status:404" "${3}" && echo OK || { echo "bad"; exit 1; } ;;
  *"route dns"*) echo "2026 INF Added CNAME $5 which will route to this tunnel" ;;
esac
''',
    'curl': r'''#!/usr/bin/env bash
echo "curl $*" >> "$STUB_DIR/calls"
url="${@: -1}"
case "$url" in
  */healthz) echo ok ;;
  https://stitch.unrealwire.com/version.json) echo '{"build": "6.1.0-test"}' ;;
  https://*/) if [[ "$url" == *api.unrealwire.com* && -f "$STUB_DIR/state/broken" ]]; then printf 530; else printf 200; fi ;;
  *) exit 7 ;;
esac
''',
    # runs the command as the same user, keeping the stand-ins on PATH
    'sudo': '#!/usr/bin/env bash\necho "sudo $*" >> "$STUB_DIR/calls"\nexec "$@"\n',
    'sleep': '#!/usr/bin/env bash\nexit 0\n',
    'ss': '#!/usr/bin/env bash\nexit 0\n',
}


class FakeCloudflare(http.server.BaseHTTPRequestHandler):
    db = {}

    def log_message(self, *a):
        pass

    def reply(self, result, code=200, success=True, errors=None):
        body = json.dumps({'success': success, 'errors': errors or [], 'result': result}).encode()
        self.send_response(code); self.send_header('Content-Type', 'application/json'); self.end_headers(); self.wfile.write(body)

    def body(self):
        n = int(self.headers.get('Content-Length') or 0)
        return json.loads(self.rfile.read(n) or b'{}')

    def do_GET(self):
        db = FakeCloudflare.db
        if self.headers.get('Authorization') != 'Bearer test-api-token':
            return self.reply(None, 403, False, [{'code': 10000, 'message': 'Authentication error'}])
        if '/configurations' in self.path:
            return self.reply({'config': db['config'], 'source': 'cloudflare', 'version': 3})
        if self.path.startswith('/zones?name='):
            name = self.path.split('=', 1)[1]
            return self.reply([{'id': 'zone1', 'name': name}] if name == 'unrealwire.com' else [])
        if '/dns_records?name=' in self.path:
            name = self.path.split('=', 1)[1]
            return self.reply([r for r in db['dns'] if r['name'] == name])
        self.reply(None, 404, False, [{'code': 7003, 'message': 'no route'}])

    def do_PUT(self):
        FakeCloudflare.db['config'] = self.body()['config']
        FakeCloudflare.db['puts'] += 1
        self.reply({})

    def do_POST(self):
        r = self.body(); r['id'] = 'rec%d' % len(FakeCloudflare.db['dns'])
        FakeCloudflare.db['dns'].append(r)
        self.reply(r)

    def do_DELETE(self):
        FakeCloudflare.db['dns'] = [r for r in FakeCloudflare.db['dns'] if not self.path.endswith(r['id'])]
        self.reply({})


def setup():
    tmp = pathlib.Path(tempfile.mkdtemp())
    repo = tmp / 'repo'
    shutil.copytree(ROOT, repo, ignore=shutil.ignore_patterns('.git', 'dist', 'node_modules', '.state'))
    stub = tmp / 'stub'
    (stub / 'state').mkdir(parents=True); (stub / 'etc').mkdir()
    for name, body in STUBS.items():
        p = stub / 'bin' / name
        p.parent.mkdir(exist_ok=True)
        p.write_text(body); p.chmod(0o755)
    (stub / 'etc' / 'config.yml').write_text(CONFIG)
    (stub / 'calls').write_text('')
    return tmp, repo, stub


def deploy(repo, stub, *args, env=None, stdin=None, pull=False):
    e = dict(os.environ, STUB_DIR=str(stub), PATH=f"{stub/'bin'}:{os.environ['PATH']}", HOME=str(stub))
    e.pop('CF_API_TOKEN', None)
    e['DEPLOY_SUDO'] = 'sudo'   # as a non-root user would run it, with the sudo stand-in
    e.update(env or {})
    r = subprocess.run(['bash', str(repo / 'deploy' / 'deploy.sh'), *([] if pull else ['--no-pull']), *args], env=e, cwd=repo,
                       capture_output=True, text=True, input=stdin, timeout=120)
    return r.returncode, r.stdout + r.stderr


def main():
    print('locally-managed tunnel (systemd + config.yml)')
    tmp, repo, stub = setup()
    (stub / 'state' / 'systemd').touch()
    cfg = stub / 'etc' / 'config.yml'

    code, out = deploy(repo, stub, '--dry-run')
    check(code == 0 and cfg.read_text() == CONFIG and not (stub / 'state' / 'restarted').exists(), 'dry run changes nothing', out)
    check('+  - hostname: stitch.unrealwire.com' in out.replace('    +', '+'), 'dry run shows the change', out)

    code, out = deploy(repo, stub, '--yes')
    new = cfg.read_text()
    check(code == 0, 'deploy succeeds', out)
    check('- hostname: stitch.unrealwire.com\n    service: http://127.0.0.1:8088\n  - service: http_status:404' in new, 'rule added before the catch-all', new)
    check(new.replace('  - hostname: stitch.unrealwire.com\n    service: http://127.0.0.1:8088\n', '') == CONFIG, 'every other line is kept')
    check((stub / 'state' / 'restarted').exists(), 'cloudflared restarted')
    calls = (stub / 'calls').read_text()
    check('cloudflared tunnel route dns 6ff42ae2-765d-4adf-8112-31c55c1551ef stitch.unrealwire.com' in calls, 'DNS routed with cloudflared')
    check('up -d --build --remove-orphans web' in calls and 'profile' not in calls, 'only the web container is started (no second tunnel)')
    ov = (repo / 'deploy' / '.state' / 'compose.yaml').read_text()
    check('"127.0.0.1:8088:8080"' in ov, 'app published on 127.0.0.1 only', ov)
    check('network_mode: bridge' in ov and '\nnetworks:' not in ov, "creates no Docker network (uses Docker's default bridge)", ov)
    check('-f ' + str(repo / 'deploy' / '.state' / 'compose.yaml') in calls and 'compose.yaml -f' not in calls, "uses its own compose file, not the project's", calls)
    check('api.unrealwire.com still answers' in out, 'other hostnames checked after the change', out)
    check('sudo systemctl restart cloudflared.service' in calls, 'restart goes through sudo when not root')
    check('serves build 6.1.0-test' in out, 'public check finds the new build', out)

    (stub / 'state' / 'restarted').unlink()
    code, out = deploy(repo, stub, '--yes')
    check(code == 0 and 'already sends stitch.unrealwire.com' in out and not (stub / 'state' / 'restarted').exists(), 'second run: nothing to change, no restart', out)

    code, out = deploy(repo, stub, '--rollback', '--yes')
    check(code == 0 and cfg.read_text() == CONFIG, 'rollback restores the original config', out)

    print('update from git, then run the new script')
    origin = tmp / 'origin.git'
    git = lambda *a, cwd=repo: subprocess.run(['git', *a], cwd=cwd, check=True, capture_output=True, text=True).stdout
    git('init', '-q', '-b', 'main'); git('add', '-A')
    git('-c', 'user.email=t@t', '-c', 'user.name=t', 'commit', '-qm', 'base')
    git('clone', '-q', '--bare', str(repo), str(origin), cwd=tmp)
    git('remote', 'add', 'origin', str(origin))
    work = tmp / 'work'
    git('clone', '-q', str(origin), str(work), cwd=tmp)
    script = work / 'deploy' / 'deploy.sh'
    script.write_text(script.read_text().replace('step "Existing tunnel"\ndetect_tunnel', 'step "Existing tunnel"\necho "NEW SCRIPT RUNNING"\ndetect_tunnel'))
    git('-c', 'user.email=t@t', '-c', 'user.name=t', 'commit', '-qam', 'new deploy script', cwd=work)
    git('push', '-q', 'origin', 'main', cwd=work)
    code, out = deploy(repo, stub, '--yes', pull=True)
    check(code == 0 and 'NEW SCRIPT RUNNING' in out and out.count('==> Code') == 1, 'pulls the new code and runs its deploy script once', out)
    check(git('log', '-1', '--format=%s') .strip() == 'new deploy script', 'checkout is on the new commit')
    deploy(repo, stub, '--rollback', '--yes')

    print('another site breaks after the change')
    (stub / 'state' / 'break-on-restart').touch()
    code, out = deploy(repo, stub, '--yes')
    check(code != 0 and cfg.read_text() == CONFIG and 'rolled back' in out, 'automatic rollback when a site stops answering', out)
    shutil.rmtree(tmp)

    print('dashboard-managed tunnel (Docker + token, Cloudflare API)')
    tmp, repo, stub = setup()
    (stub / 'state' / 'docker-tunnel').touch()
    tunnel_id = '9a1b2c3d-1111-2222-3333-444455556666'
    token = base64.b64encode(json.dumps({'a': 'acct123', 't': tunnel_id, 's': 'c2VjcmV0'}).encode()).decode()
    (stub / 'state' / 'token').write_text(token)
    FakeCloudflare.db = {'config': {'ingress': [{'hostname': 'api.unrealwire.com', 'service': 'http://api:4000'},
                                                {'service': 'http_status:404'}]}, 'dns': [], 'puts': 0}
    srv = http.server.ThreadingHTTPServer(('127.0.0.1', 0), FakeCloudflare)
    threading.Thread(target=srv.serve_forever, daemon=True).start()
    api_env = {'CF_API_BASE': f'http://127.0.0.1:{srv.server_port}', 'CF_API_TOKEN': 'test-api-token'}

    code, out = deploy(repo, stub, '--dry-run', env=api_env)
    check(code == 0 and FakeCloudflare.db['puts'] == 0 and not FakeCloudflare.db['dns'], 'API dry run changes nothing', out)

    code, out = deploy(repo, stub, '--yes', env=api_env)
    ing = FakeCloudflare.db['config']['ingress']
    check(code == 0, 'API deploy succeeds', out)
    check([r.get('hostname') for r in ing] == ['api.unrealwire.com', 'stitch.unrealwire.com', None], 'hostname added before the catch-all', json.dumps(ing))
    check(ing[1]['service'] == 'http://open-stitch-web:8080', 'cloudflared reaches the app over its Docker network', json.dumps(ing))
    ov = (repo / 'deploy' / '.state' / 'compose.yaml').read_text()
    check('name: proxy-net' in ov and 'external: true' in ov and 'ports' not in ov, 'app joins the tunnel network, publishes no port', ov)
    dns = FakeCloudflare.db['dns']
    check(len(dns) == 1 and dns[0]['content'] == f'{tunnel_id}.cfargotunnel.com' and dns[0]['proxied'], 'proxied CNAME created', json.dumps(dns))
    check(not (stub / 'state' / 'restarted').exists(), 'no restart needed for a dashboard-managed tunnel')
    check(token not in out and 'test-api-token' not in out, 'tokens never printed')

    code, out = deploy(repo, stub, '--rollback', '--yes', env=api_env)
    check(code == 0 and [r.get('hostname') for r in FakeCloudflare.db['config']['ingress']] == ['api.unrealwire.com', None], 'API rollback restores the public hostnames', out)

    print('DNS name already used')
    FakeCloudflare.db['dns'] = [{'id': 'old', 'type': 'A', 'name': 'stitch.unrealwire.com', 'content': '203.0.113.7', 'proxied': True}]
    code, out = deploy(repo, stub, '--yes', env=api_env)
    check(code != 0 and 'force-dns' in out and FakeCloudflare.db['dns'][0]['id'] == 'old', 'stops instead of replacing an existing record', out)
    code, out = deploy(repo, stub, '--yes', '--force-dns', env=api_env)
    check(code == 0 and len(FakeCloudflare.db['dns']) == 1 and FakeCloudflare.db['dns'][0]['type'] == 'CNAME', '--force-dns replaces it', out)

    print('no API token')
    code, out = deploy(repo, stub, '--yes', env={'CF_API_BASE': api_env['CF_API_BASE']})
    check(code != 0 and 'CF_API_TOKEN' in out, 'asks for the API token', out)
    srv.shutdown()
    shutil.rmtree(tmp)

    print(f'\n{passed} checks passed' + (f', {len(failures)} failed' if failures else ''))
    sys.exit(1 if failures else 0)


main()
