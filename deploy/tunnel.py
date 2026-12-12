#!/usr/bin/env python3
"""
Open Stitch — add a public hostname to a Cloudflare Tunnel that already exists.
Used by deploy/deploy.sh; standard library only.

Locally-managed tunnel (config.yml on the server):
  tunnel.py file-info   --config FILE
  tunnel.py file-add    --config FILE --hostname H --service URL [--dry-run]
      Inserts the rule before the catch-all rule, keeping every other line
      (and comment) as it is. Prints: added | updated | unchanged.

Dashboard-managed tunnel (run with a token), through the Cloudflare API:
  tunnel.py token-info  TOKEN                         → account and tunnel id
  tunnel.py api-info    --account A --tunnel T
  tunnel.py api-add     --account A --tunnel T --hostname H --service URL [--backup FILE] [--dry-run]
  tunnel.py api-restore --account A --tunnel T --backup FILE

DNS (either kind of tunnel):
  tunnel.py dns         --tunnel T --hostname H [--force] [--dry-run]
      Creates a proxied CNAME H → T.cfargotunnel.com if it is missing.

The API calls read the token from CF_API_TOKEN. It needs the permissions
Account › Cloudflare Tunnel › Edit and Zone › DNS › Edit.
"""
import argparse, base64, json, os, re, sys, urllib.error, urllib.request

API = os.environ.get('CF_API_BASE', 'https://api.cloudflare.com/client/v4')


def die(msg, code=2):
    print('error: ' + msg, file=sys.stderr)
    sys.exit(code)


# ---------------------------------------------------------------- config file

ITEM = re.compile(r'^(\s*)-\s+(.*)$')


def parse_ingress(lines):
    """Find the ingress list. Returns (start, end, items) where items are
    dicts {first, last, indent, hostname, service, service_line}."""
    start = None
    for i, ln in enumerate(lines):
        m = re.match(r'^(\s*)ingress\s*:\s*(#.*)?$', ln)
        if m and m.group(1) == '':
            start = i
            break
        if re.match(r'^ingress\s*:\s*\[', ln):
            die('ingress written as a [flow list] is not supported; please use the usual "- hostname:" list')
    if start is None:
        return None, None, []
    items, cur, item_indent = [], None, None
    end = len(lines)
    for i in range(start + 1, len(lines)):
        ln = lines[i]
        if not ln.strip() or ln.lstrip().startswith('#'):
            continue
        indent = len(ln) - len(ln.lstrip())
        m = ITEM.match(ln)
        if m and (item_indent is None or len(m.group(1)) == item_indent):
            item_indent = len(m.group(1))
            cur = {'first': i, 'last': i, 'indent': item_indent, 'hostname': None, 'service': None, 'service_line': None}
            items.append(cur)
            body = m.group(2)
        elif cur is not None and indent > item_indent:
            cur['last'] = i
            body = ln.strip()
        else:
            # back at the top level (or a less indented key): the list is over
            if item_indent is not None or indent == 0:
                end = i
                break
            continue
        km = re.match(r'^(hostname|service)\s*:\s*(["\']?)([^"\'#\s]+)\2', body)
        if km:
            cur[km.group(1)] = km.group(3)
            if km.group(1) == 'service':
                cur['service_line'] = i
    else:
        end = len(lines)
    if items:
        end = items[-1]['last'] + 1
    return start, end, items


def file_info(path):
    text = open(path).read()
    tunnel = re.search(r'^tunnel\s*:\s*["\']?([^"\'#\s]+)', text, re.M)
    lines = text.splitlines(True)
    _, _, items = parse_ingress(lines)
    return {
        'tunnel': tunnel.group(1) if tunnel else None,
        'hostnames': [{'hostname': it['hostname'], 'service': it['service']} for it in items if it['hostname']],
        'catch_all': bool(items and not items[-1]['hostname']),
    }


def file_add(path, hostname, service, dry_run=False):
    text = open(path).read()
    lines = text.splitlines(True)
    if lines and not lines[-1].endswith('\n'):
        lines[-1] += '\n'
    start, end, items = parse_ingress(lines)
    if start is None:
        die(f'{path} has no "ingress:" list. Is this the config of a locally-managed tunnel?')
    for it in items:
        if it['hostname'] and it['hostname'].lower() == hostname.lower():
            if it['service'] == service:
                return 'unchanged'
            if it['service_line'] is None:
                die(f'the rule for {hostname} has no service line')
            ln = lines[it['service_line']]
            lines[it['service_line']] = re.sub(r'(service\s*:\s*)(["\']?)[^"\'#\s]+\2', lambda m: m.group(1) + service, ln, count=1)
            if not dry_run:
                open(path, 'w').write(''.join(lines))
            return 'updated'
    if not items:
        die(f'the ingress list in {path} is empty')
    catch = next((it for it in items if not it['hostname']), None)
    ind = ' ' * items[0]['indent']
    block = [f'{ind}- hostname: {hostname}\n', f'{ind}  service: {service}\n']
    at = catch['first'] if catch else end
    # keep a comment that sits right above the catch-all with it
    while catch and at > start + 1 and lines[at - 1].lstrip().startswith('#'):
        at -= 1
    lines[at:at] = block
    if not dry_run:
        open(path, 'w').write(''.join(lines))
    return 'added'


# ---------------------------------------------------------------- API

def api(method, path, body=None):
    tok = os.environ.get('CF_API_TOKEN')
    if not tok:
        die('CF_API_TOKEN is not set')
    req = urllib.request.Request(API + path, method=method,
                                 data=json.dumps(body).encode() if body is not None else None,
                                 headers={'Authorization': 'Bearer ' + tok, 'Content-Type': 'application/json'})
    try:
        with urllib.request.urlopen(req, timeout=30) as r:
            data = json.loads(r.read() or b'{}')
    except urllib.error.HTTPError as e:
        try:
            data = json.loads(e.read() or b'{}')
        except ValueError:
            data = {}
        errs = '; '.join(f"{x.get('code')}: {x.get('message')}" for x in data.get('errors', [])) or str(e)
        if e.code in (401, 403):
            errs += ' (check that the API token has Cloudflare Tunnel: Edit and DNS: Edit)'
        die(f'Cloudflare API {method} {path} failed: {errs}')
    except urllib.error.URLError as e:
        die(f'cannot reach the Cloudflare API: {e.reason}')
    if not data.get('success', True):
        die(f"Cloudflare API {method} {path}: {data.get('errors')}")
    return data.get('result')


def token_info(token):
    t = token.strip()
    try:
        d = json.loads(base64.b64decode(t + '=' * (-len(t) % 4)))
        return {'account': d['a'], 'tunnel': d['t']}
    except Exception:
        die('that does not look like a cloudflared tunnel token')


def api_config(account, tunnel):
    r = api('GET', f'/accounts/{account}/cfd_tunnel/{tunnel}/configurations') or {}
    if r.get('source') == 'local':
        die('this tunnel is managed with a local config file, not the dashboard; use --mode config')
    return (r.get('config') or {})


def api_add(account, tunnel, hostname, service, backup=None, dry_run=False):
    cfg = api_config(account, tunnel)
    if backup and not dry_run:
        os.makedirs(os.path.dirname(backup) or '.', exist_ok=True)
        json.dump(cfg, open(backup, 'w'), indent=2)
    ingress = list(cfg.get('ingress') or [])
    for rule in ingress:
        if (rule.get('hostname') or '').lower() == hostname.lower():
            if rule.get('service') == service:
                return 'unchanged'
            rule['service'] = service
            status = 'updated'
            break
    else:
        new = {'hostname': hostname, 'service': service, 'originRequest': {}}
        idx = next((i for i, r in enumerate(ingress) if not r.get('hostname') and not r.get('path')), len(ingress))
        ingress.insert(idx, new)
        if not any(not r.get('hostname') and not r.get('path') for r in ingress):
            ingress.append({'service': 'http_status:404'})
        status = 'added'
    cfg['ingress'] = ingress
    if not dry_run:
        api('PUT', f'/accounts/{account}/cfd_tunnel/{tunnel}/configurations', {'config': cfg})
    return status


def api_restore(account, tunnel, backup):
    cfg = json.load(open(backup))
    api('PUT', f'/accounts/{account}/cfd_tunnel/{tunnel}/configurations', {'config': cfg})
    return 'restored'


def find_zone(hostname):
    parts = hostname.lower().split('.')
    for i in range(len(parts) - 1):
        name = '.'.join(parts[i:])
        res = api('GET', f'/zones?name={name}') or []
        if res:
            return res[0]['id'], name
    die(f'no Cloudflare zone found for {hostname} (is the API token allowed to see it?)')


def dns(tunnel, hostname, force=False, dry_run=False):
    target = f'{tunnel}.cfargotunnel.com'
    zone, _ = find_zone(hostname)
    recs = api('GET', f'/zones/{zone}/dns_records?name={hostname}') or []
    for r in recs:
        if r.get('type') == 'CNAME' and r.get('content', '').lower() == target.lower():
            if r.get('proxied'):
                return 'unchanged'
            if not dry_run:
                api('PATCH', f"/zones/{zone}/dns_records/{r['id']}", {'proxied': True})
            return 'updated'
    if recs and not force:
        kinds = ', '.join(f"{r.get('type')} → {r.get('content')}" for r in recs)
        die(f'{hostname} already has DNS records ({kinds}). Run again with --force-dns to point it at the tunnel.')
    if dry_run:
        return 'would-create' if not recs else 'would-replace'
    for r in recs:
        api('DELETE', f"/zones/{zone}/dns_records/{r['id']}")
    api('POST', f'/zones/{zone}/dns_records', {
        'type': 'CNAME', 'name': hostname, 'content': target, 'proxied': True, 'comment': 'Open Stitch (Cloudflare Tunnel)'})
    return 'created' if not recs else 'replaced'


# ---------------------------------------------------------------- CLI

def main():
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    sub = ap.add_subparsers(dest='cmd', required=True)
    s = sub.add_parser('file-info'); s.add_argument('--config', required=True)
    s = sub.add_parser('file-add'); s.add_argument('--config', required=True); s.add_argument('--hostname', required=True)
    s.add_argument('--service', required=True); s.add_argument('--dry-run', action='store_true')
    s = sub.add_parser('token-info'); s.add_argument('token')
    for name in ('api-info', 'api-add', 'api-restore'):
        s = sub.add_parser(name); s.add_argument('--account', required=True); s.add_argument('--tunnel', required=True)
        if name == 'api-add':
            s.add_argument('--hostname', required=True); s.add_argument('--service', required=True)
            s.add_argument('--backup'); s.add_argument('--dry-run', action='store_true')
        if name == 'api-restore':
            s.add_argument('--backup', required=True)
    s = sub.add_parser('dns'); s.add_argument('--tunnel', required=True); s.add_argument('--hostname', required=True)
    s.add_argument('--force', action='store_true'); s.add_argument('--dry-run', action='store_true')
    a = ap.parse_args()

    if a.cmd == 'file-info':
        print(json.dumps(file_info(a.config)))
    elif a.cmd == 'file-add':
        print(file_add(a.config, a.hostname, a.service, a.dry_run))
    elif a.cmd == 'token-info':
        print(json.dumps(token_info(a.token)))
    elif a.cmd == 'api-info':
        cfg = api_config(a.account, a.tunnel)
        print(json.dumps({'hostnames': [{'hostname': r.get('hostname'), 'service': r.get('service')}
                                        for r in cfg.get('ingress') or [] if r.get('hostname')]}))
    elif a.cmd == 'api-add':
        print(api_add(a.account, a.tunnel, a.hostname, a.service, a.backup, a.dry_run))
    elif a.cmd == 'api-restore':
        print(api_restore(a.account, a.tunnel, a.backup))
    elif a.cmd == 'dns':
        print(dns(a.tunnel, a.hostname, a.force, a.dry_run))


if __name__ == '__main__':
    main()
