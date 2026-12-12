#!/usr/bin/env bash
#
# Open Stitch — deploy to a server that already runs a Cloudflare Tunnel.
#
# Runs only the app's web container (bound to 127.0.0.1) and adds the public
# hostname to the tunnel that is already there. Other hostnames on that
# tunnel are left alone and checked before and after the change.
#
#   ./deploy/deploy.sh                 deploy or update (asks before touching the tunnel)
#   ./deploy/deploy.sh --yes           no questions (for scripts)
#   ./deploy/deploy.sh --dry-run       show what would happen, change nothing
#   ./deploy/deploy.sh --status        what is running and where
#   ./deploy/deploy.sh --rollback      put the tunnel back as it was before the last deploy
#
# Options (or the same names as environment variables, or in deploy/deploy.env):
#   --hostname H     public address              (STITCH_HOSTNAME, default stitch.unrealwire.com)
#   --port P         local port for the app      (STITCH_PORT, default 8088)
#   --branch B       git branch to deploy        (STITCH_BRANCH, default main)
#   --no-pull        deploy the checked-out code as it is
#   --mode M         auto | config | api | manual (TUNNEL_MODE, default auto)
#   --config FILE    cloudflared config file     (TUNNEL_CONFIG; config mode)
#   --service NAME   systemd unit of cloudflared (TUNNEL_SERVICE; config mode)
#   --container C    cloudflared Docker container (TUNNEL_CONTAINER)
#   --force-dns      replace an existing DNS record for the hostname
#   --skip-public-check  don't wait for the public address to answer
#
# Dashboard-managed tunnels (run with a token) are changed through the
# Cloudflare API: set CF_API_TOKEN (Account › Cloudflare Tunnel › Edit and
# Zone › DNS › Edit), or put it in deploy/.cf-api-token. The account and tunnel
# are read from the token of the running cloudflared.
set -Eeuo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
STATE="$ROOT/deploy/.state"
PROJECT=open-stitch
[[ -f "$ROOT/deploy/deploy.env" ]] && set -a && . "$ROOT/deploy/deploy.env" && set +a

HOSTNAME_PUBLIC="${STITCH_HOSTNAME:-stitch.unrealwire.com}"
PORT="${STITCH_PORT:-8088}"
BRANCH="${STITCH_BRANCH:-main}"
MODE="${TUNNEL_MODE:-auto}"
CONFIG="${TUNNEL_CONFIG:-}"
SERVICE_UNIT="${TUNNEL_SERVICE:-}"
CONTAINER="${TUNNEL_CONTAINER:-}"
PULL=1 YES=0 DRY=0 ACTION=deploy FORCE_DNS=0 PUBLIC_CHECK=1
ARGS=("$@")

# ---------------------------------------------------------------- output

if [[ -t 1 ]]; then B=$'\e[1m' G=$'\e[32m' Y=$'\e[33m' R=$'\e[31m' N=$'\e[0m'; else B= G= Y= R= N=; fi
step() { printf '\n%s==> %s%s\n' "$B" "$*" "$N"; }
ok()   { printf '  %s✓%s %s\n' "$G" "$N" "$*"; }
warn() { printf '  %s!%s %s\n' "$Y" "$N" "$*" >&2; }
die()  { printf '\n%serror:%s %s\n' "$R" "$N" "$*" >&2; exit 1; }
run()  { if (( DRY )); then printf '  [dry-run] %s\n' "$*"; else "$@"; fi; }
ask()  {
  (( YES )) && return 0
  [[ -t 0 ]] || die "$1 — run with --yes to confirm without a prompt"
  local a; read -r -p "  $1 [y/N] " a; [[ "$a" == [yY]* ]]
}
trap 'die "failed at line $LINENO: $BASH_COMMAND"' ERR

while (( $# )); do
  case "$1" in
    --hostname) HOSTNAME_PUBLIC="$2"; shift ;;
    --port) PORT="$2"; shift ;;
    --branch) BRANCH="$2"; shift ;;
    --no-pull) PULL=0 ;;
    --mode) MODE="$2"; shift ;;
    --config) CONFIG="$2"; shift ;;
    --service) SERVICE_UNIT="$2"; shift ;;
    --container) CONTAINER="$2"; shift ;;
    --force-dns) FORCE_DNS=1 ;;
    --skip-public-check) PUBLIC_CHECK=0 ;;
    -y|--yes) YES=1 ;;
    --dry-run) DRY=1 ;;
    --status) ACTION=status ;;
    --rollback) ACTION=rollback ;;
    -h|--help) sed -n '2,33p' "$0" | sed 's/^# \{0,1\}//'; exit 0 ;;
    *) die "unknown option $1 (see --help)" ;;
  esac
  shift
done

[[ "$HOSTNAME_PUBLIC" =~ ^[a-z0-9]([a-z0-9-]*[a-z0-9])?(\.[a-z0-9]([a-z0-9-]*[a-z0-9])?)+$ ]] || die "not a valid hostname: $HOSTNAME_PUBLIC"
[[ "$PORT" =~ ^[0-9]+$ ]] && (( PORT > 0 && PORT < 65536 )) || die "not a valid port: $PORT"
[[ "$MODE" =~ ^(auto|config|api|manual)$ ]] || die "--mode must be auto, config, api or manual"

# DEPLOY_SUDO overrides the choice (tests set it; "" means never use sudo)
SUDO="${DEPLOY_SUDO-}"
if [[ -z "${DEPLOY_SUDO+x}" ]] && (( EUID != 0 )) && command -v sudo >/dev/null; then SUDO="sudo"; fi
TUNNEL_PY=(python3 "$ROOT/deploy/tunnel.py")
COMPOSE=(docker compose -p "$PROJECT" -f "$STATE/compose.yaml")

need() { command -v "$1" >/dev/null || die "$1 is not installed"; }

# ---------------------------------------------------------------- find the tunnel

# Sets: KIND (systemd|docker), MODE (config|api), CONFIG, SERVICE_UNIT,
# CONTAINER, TOKEN, ACCOUNT, TUNNEL, SERVICE_URL, NETWORK
KIND="" TOKEN="" ACCOUNT="" TUNNEL="" SERVICE_URL="" NETWORK="" BIND=127.0.0.1

find_token() { grep -oE 'eyJ[A-Za-z0-9_+/=-]{40,}' | head -n1 || true; }

detect_systemd() {
  command -v systemctl >/dev/null || return 1
  local unit="$SERVICE_UNIT"
  if [[ -z "$unit" ]]; then
    unit="$(systemctl list-units --type=service --all --no-legend 2>/dev/null | awk '{print $1}' | grep -E '^cloudflared.*\.service$' | head -n1 || true)"
  fi
  [[ -n "$unit" ]] || return 1
  systemctl cat "$unit" >/dev/null 2>&1 || return 1
  local unitText; unitText="$($SUDO systemctl cat "$unit" 2>/dev/null || systemctl cat "$unit")"
  KIND=systemd SERVICE_UNIT="$unit"
  TOKEN="$(printf '%s' "$unitText" | find_token)"
  if [[ -z "$TOKEN" ]]; then
    # an EnvironmentFile may hold TUNNEL_TOKEN
    local envf
    for envf in $(printf '%s' "$unitText" | sed -n 's/^EnvironmentFile=-\{0,1\}//p'); do
      [[ -r "$envf" ]] && TOKEN="$(find_token < "$envf")" || TOKEN="$($SUDO cat "$envf" 2>/dev/null | find_token)"
      [[ -n "$TOKEN" ]] && break
    done
  fi
  if [[ -z "$CONFIG" && -z "$TOKEN" ]]; then
    CONFIG="$(printf '%s' "$unitText" | grep -oE -- '--config[= ]+[^ ]+' | head -n1 | sed -E 's/--config[= ]+//' || true)"
    if [[ -z "$CONFIG" ]]; then
      local c; for c in /etc/cloudflared/config.yml /etc/cloudflared/config.yaml /root/.cloudflared/config.yml "$HOME/.cloudflared/config.yml"; do
        if $SUDO test -f "$c" 2>/dev/null; then CONFIG="$c"; break; fi
      done
    fi
  fi
  return 0
}

detect_docker() {
  local c="$CONTAINER"
  if [[ -z "$c" ]]; then
    c="$(docker ps --format '{{.Names}} {{.Image}}' 2>/dev/null | awk '$2 ~ /cloudflared/ {print $1}' | grep -v "^${PROJECT}-" | head -n1 || true)"
  fi
  [[ -n "$c" ]] || return 1
  KIND=docker CONTAINER="$c"
  local info; info="$(docker inspect "$c" --format '{{json .Config.Cmd}} {{json .Config.Env}} {{json .Args}}')"
  TOKEN="$(printf '%s' "$info" | find_token)"
  local netmode; netmode="$(docker inspect "$c" --format '{{.HostConfig.NetworkMode}}')"
  if [[ "$netmode" == host ]]; then NETWORK=host
  else NETWORK="$(docker inspect "$c" --format '{{range $k, $v := .NetworkSettings.Networks}}{{$k}} {{end}}' | awk '{print $1}')"; fi
  if [[ -z "$TOKEN" && -z "$CONFIG" ]]; then
    # config file mounted into the container: map it back to the host path
    local cpath; cpath="$(printf '%s' "$info" | grep -oE -- '--config[=" ,]+[^" ,\]]+' | head -n1 | sed -E 's/--config[=" ,]+//' || true)"
    cpath="${cpath:-/etc/cloudflared/config.yml}"
    CONFIG="$(docker inspect "$c" --format '{{range .Mounts}}{{.Source}}|{{.Destination}}{{"\n"}}{{end}}' | while IFS='|' read -r src dst; do
      [[ -z "$dst" ]] && continue
      case "$cpath" in "$dst") echo "$src";; "$dst"/*) echo "$src${cpath#"$dst"}";; esac
    done | head -n1)"
  fi
  return 0
}

detect_tunnel() {
  if [[ -n "$CONTAINER" ]]; then detect_docker || die "no cloudflared container named $CONTAINER"
  elif [[ -n "$SERVICE_UNIT" ]]; then detect_systemd || die "no systemd unit $SERVICE_UNIT"
  else detect_systemd || detect_docker || true
  fi
  if [[ "$MODE" == auto ]]; then
    if [[ -n "$TOKEN" ]]; then MODE=api
    elif [[ -n "$CONFIG" ]]; then MODE=config
    else MODE=manual
    fi
  fi
  case "$MODE" in
    api)
      [[ -n "$TOKEN" ]] || die "dashboard-managed mode needs the token of the running cloudflared, and none was found"
      local ti; ti="$("${TUNNEL_PY[@]}" token-info "$TOKEN")"
      ACCOUNT="$(python3 -c 'import json,sys; print(json.load(sys.stdin)["account"])' <<<"$ti")"
      TUNNEL="$(python3 -c 'import json,sys; print(json.load(sys.stdin)["tunnel"])' <<<"$ti")"
      ;;
    config)
      [[ -n "$CONFIG" ]] || die "no cloudflared config file found; pass --config /path/to/config.yml"
      $SUDO test -f "$CONFIG" || die "$CONFIG does not exist"
      TUNNEL="$($SUDO cat "$CONFIG" | sed -nE 's/^tunnel:[[:space:]]*["'\'']?([^"'\'' #]+).*/\1/p' | head -n1)"
      ;;
  esac
  # how cloudflared reaches the app
  BIND=127.0.0.1
  if [[ "$KIND" == docker && "$NETWORK" == bridge ]]; then
    # the default bridge has no container names: publish on its gateway instead
    BIND="$(docker network inspect bridge -f '{{(index .IPAM.Config 0).Gateway}}' 2>/dev/null || echo 172.17.0.1)"
    SERVICE_URL="http://${BIND}:${PORT}"
    NETWORK=""
  elif [[ "$KIND" == docker && "$NETWORK" != host && -n "$NETWORK" ]]; then
    SERVICE_URL="http://${PROJECT}-web:8080"
  else
    SERVICE_URL="http://127.0.0.1:${PORT}"
    NETWORK=""
  fi
}

describe_tunnel() {
  case "$KIND" in
    systemd) ok "cloudflared runs as the systemd service ${SERVICE_UNIT}" ;;
    docker) ok "cloudflared runs in the Docker container ${CONTAINER}${NETWORK:+ (network $NETWORK)}" ;;
    *) warn "no running cloudflared found on this machine" ;;
  esac
  case "$MODE" in
    api) ok "dashboard-managed tunnel ${TUNNEL} (changed through the Cloudflare API)" ;;
    config) ok "locally-managed tunnel ${TUNNEL:-?}, config ${CONFIG}" ;;
    manual) warn "the tunnel will not be changed automatically (manual mode)" ;;
  esac
  ok "the tunnel will send ${HOSTNAME_PUBLIC} to ${SERVICE_URL}"
}

load_api_token() {
  if [[ -z "${CF_API_TOKEN:-}" && -r "$ROOT/deploy/.cf-api-token" ]]; then
    CF_API_TOKEN="$(tr -d ' \n\r' < "$ROOT/deploy/.cf-api-token")"
  fi
  if [[ -z "${CF_API_TOKEN:-}" ]]; then
    if (( YES )) || ! [[ -t 0 ]]; then die "set CF_API_TOKEN (Cloudflare Tunnel: Edit and DNS: Edit), or put it in deploy/.cf-api-token"; fi
    read -r -s -p "  Cloudflare API token (Tunnel: Edit, DNS: Edit): " CF_API_TOKEN; echo
  fi
  [[ -n "${CF_API_TOKEN:-}" ]] || die "no Cloudflare API token"
  export CF_API_TOKEN
}

# hostnames already on the tunnel, to check they still work afterwards
other_hostnames() {
  case "$MODE" in
    config) $SUDO cat "$CONFIG" > "$STATE/tmp-config.yml"; "${TUNNEL_PY[@]}" file-info --config "$STATE/tmp-config.yml"; rm -f "$STATE/tmp-config.yml" ;;
    api) "${TUNNEL_PY[@]}" api-info --account "$ACCOUNT" --tunnel "$TUNNEL" ;;
    *) echo '{"hostnames": []}' ;;
  esac | python3 -c 'import json,sys
h=sys.argv[1].lower()
for r in json.load(sys.stdin)["hostnames"]:
    n=(r.get("hostname") or "").lower()
    if n and n!=h and "*" not in n: print(n)' "$HOSTNAME_PUBLIC"
}

http_code() { curl -s -o /dev/null -w '%{http_code}' --max-time 10 "https://$1/" 2>/dev/null || true; }

snapshot_others() {
  : > "$STATE/others.before"
  local h; while read -r h; do [[ -n "$h" ]] && printf '%s %s\n' "$h" "$(http_code "$h")" >> "$STATE/others.before"; done < <(other_hostnames)
}

check_others() {
  local broken=0 h before now
  [[ -s "$STATE/others.before" ]] || return 0
  while read -r h before; do
    now="$(http_code "$h")"
    if [[ "$before" =~ ^[1-4] && ! "$now" =~ ^[1-4] ]]; then warn "$h answered $before before and $now now"; broken=1
    else ok "$h still answers ($now)"; fi
  done < "$STATE/others.before"
  return "$broken"
}

restart_tunnel() {
  case "$KIND" in
    systemd) run $SUDO systemctl restart "$SERVICE_UNIT"
             (( DRY )) || { sleep 3; $SUDO systemctl is-active --quiet "$SERVICE_UNIT" || die "$SERVICE_UNIT did not start again; run ./deploy/deploy.sh --rollback"; } ;;
    docker)  run docker restart "$CONTAINER" >/dev/null ;;
    *) warn "restart cloudflared yourself so it reads the new config" ;;
  esac
}

# ---------------------------------------------------------------- tunnel route

route_config() {
  local backup="$STATE/backup-config-$(date +%Y%m%d-%H%M%S).yml" work="$STATE/work-config.yml" res
  $SUDO cat "$CONFIG" > "$work"
  res="$("${TUNNEL_PY[@]}" file-add --config "$work" --hostname "$HOSTNAME_PUBLIC" --service "$SERVICE_URL")"
  if [[ "$res" == unchanged ]]; then ok "the tunnel already sends ${HOSTNAME_PUBLIC} to ${SERVICE_URL}"; rm -f "$work"; return 1; fi
  printf '  change to %s:\n' "$CONFIG"
  diff -u <($SUDO cat "$CONFIG") "$work" | sed -n '3,$p' | sed 's/^/    /' || true
  if command -v cloudflared >/dev/null; then
    cloudflared tunnel --config "$work" ingress validate >/dev/null 2>&1 \
      && ok "cloudflared accepts the new ingress rules" \
      || { cloudflared tunnel --config "$work" ingress validate || true; die "cloudflared rejects the new config; nothing was changed"; }
  fi
  (( DRY )) && { rm -f "$work"; return 0; }
  ask "Apply this change and restart cloudflared? (other hostnames on the tunnel drop for a few seconds)" || die "stopped; nothing was changed"
  $SUDO cp -p "$CONFIG" "$backup"
  $SUDO chown "$(id -u):$(id -g)" "$backup" 2>/dev/null || true
  printf 'config %s %s\n' "$CONFIG" "$backup" > "$STATE/last-tunnel-change"
  # write in place so the owner and permissions of the file stay the same
  $SUDO sh -c 'cat "$1" > "$2"' _ "$work" "$CONFIG"
  rm -f "$work"
  ok "added ${HOSTNAME_PUBLIC} (backup: ${backup#"$ROOT/"})"
  restart_tunnel
  return 0
}

route_api() {
  local backup="$STATE/backup-api-$(date +%Y%m%d-%H%M%S).json" res
  res="$("${TUNNEL_PY[@]}" api-add --account "$ACCOUNT" --tunnel "$TUNNEL" --hostname "$HOSTNAME_PUBLIC" --service "$SERVICE_URL" --dry-run)"
  if [[ "$res" == unchanged ]]; then ok "the tunnel already sends ${HOSTNAME_PUBLIC} to ${SERVICE_URL}"; return 1; fi
  (( DRY )) && { printf '  [dry-run] would %s the rule %s → %s\n' "${res%ed}" "$HOSTNAME_PUBLIC" "$SERVICE_URL"; return 0; }
  ask "Add ${HOSTNAME_PUBLIC} → ${SERVICE_URL} to the tunnel's public hostnames?" || die "stopped; nothing was changed"
  res="$("${TUNNEL_PY[@]}" api-add --account "$ACCOUNT" --tunnel "$TUNNEL" --hostname "$HOSTNAME_PUBLIC" --service "$SERVICE_URL" --backup "$backup")"
  printf 'api %s %s %s\n' "$ACCOUNT" "$TUNNEL" "$backup" > "$STATE/last-tunnel-change"
  ok "${res} the public hostname (no restart needed; backup: ${backup#"$ROOT/"})"
  return 0
}

route_dns() {
  [[ -n "$TUNNEL" ]] || { warn "unknown tunnel id: create a proxied CNAME ${HOSTNAME_PUBLIC} → <tunnel-id>.cfargotunnel.com"; return; }
  local res args=(--tunnel "$TUNNEL" --hostname "$HOSTNAME_PUBLIC")
  (( FORCE_DNS )) && args+=(--force)
  if [[ "$MODE" == config && -z "${CF_API_TOKEN:-}" && ! -r "$ROOT/deploy/.cf-api-token" ]] && command -v cloudflared >/dev/null; then
    if (( DRY )); then printf '  [dry-run] cloudflared tunnel route dns %s %s\n' "$TUNNEL" "$HOSTNAME_PUBLIC"; return; fi
    local out
    if out="$($SUDO cloudflared tunnel route dns "$TUNNEL" "$HOSTNAME_PUBLIC" 2>&1)"; then ok "DNS: ${out##*INF }"
    elif grep -qi 'already exists' <<<"$out"; then
      warn "a DNS record for ${HOSTNAME_PUBLIC} already exists; make sure it is a proxied CNAME to ${TUNNEL}.cfargotunnel.com"
    else
      warn "could not create the DNS record: ${out##*ERR }"
      warn "create a proxied CNAME ${HOSTNAME_PUBLIC} → ${TUNNEL}.cfargotunnel.com in Cloudflare DNS (or set CF_API_TOKEN)"
    fi
    return
  fi
  load_api_token
  (( DRY )) && args+=(--dry-run)
  res="$("${TUNNEL_PY[@]}" dns "${args[@]}")"
  case "$res" in
    unchanged) ok "DNS: ${HOSTNAME_PUBLIC} already points at the tunnel" ;;
    would-*) printf '  [dry-run] DNS: would %s CNAME %s → %s.cfargotunnel.com\n' "${res#would-}" "$HOSTNAME_PUBLIC" "$TUNNEL" ;;
    *) ok "DNS: ${res} proxied CNAME ${HOSTNAME_PUBLIC} → ${TUNNEL}.cfargotunnel.com" ;;
  esac
}

rollback() {
  [[ -f "$STATE/last-tunnel-change" ]] || die "no tunnel change to roll back"
  read -r kind a b c < "$STATE/last-tunnel-change"
  case "$kind" in
    config)
      ask "Restore $a from ${b#"$ROOT/"} and restart cloudflared?" || exit 1
      $SUDO sh -c 'cat "$1" > "$2"' _ "$b" "$a"
      detect_tunnel
      restart_tunnel ;;
    api)
      ask "Restore the tunnel's public hostnames from ${c#"$ROOT/"}?" || exit 1
      load_api_token
      "${TUNNEL_PY[@]}" api-restore --account "$a" --tunnel "$b" --backup "$c" >/dev/null ;;
  esac
  rm -f "$STATE/last-tunnel-change"
  ok "the tunnel is back as it was before the last deploy (the app container keeps running; stop it with: docker compose -p $PROJECT -f deploy/.state/compose.yaml down)"
}

# ---------------------------------------------------------------- app container

# A compose file of its own for the web container. It creates no Docker
# network: servers with many networks can run out of address pools
# ("all predefined address pools have been fully subnetted"). The app uses
# Docker's default bridge, or the network cloudflared is already on.
write_compose() {
  {
    echo "# written by deploy/deploy.sh — do not edit"
    echo "name: ${PROJECT}"
    echo "services:"
    echo "  web:"
    echo "    build:"
    echo "      context: \"${ROOT}\""
    echo "      args:"
    echo "        GIT_SHA: \"${GIT_SHA:-}\""
    echo "    image: ${PROJECT}:latest"
    echo "    container_name: ${PROJECT}-web"
    echo "    restart: unless-stopped"
    echo "    read_only: true"
    echo "    tmpfs: [/tmp]"
    echo "    cap_drop: [ALL]"
    echo "    security_opt: [\"no-new-privileges:true\"]"
    if [[ -n "$NETWORK" ]]; then
      echo "    networks: [tunnel]"
      echo "networks:"
      echo "  tunnel:"
      echo "    name: ${NETWORK}"
      echo "    external: true"
    else
      echo "    network_mode: bridge"
      echo "    ports:"
      echo "      - \"${BIND}:${PORT}:8080\""
    fi
  } > "$STATE/compose.yaml"
  rm -f "$STATE/compose.override.yaml"
}

port_free() {
  local owner
  owner="$(docker ps --filter "publish=${PORT}" --format '{{.Names}}' 2>/dev/null | head -n1 || true)"
  [[ -z "$owner" || "$owner" == "${PROJECT}-web" ]] || die "port ${PORT} is used by the container ${owner}; choose another with --port"
  if [[ -z "$owner" ]] && command -v ss >/dev/null && ss -ltnH "sport = :${PORT}" 2>/dev/null | grep -q .; then
    die "port ${PORT} is already in use on this machine; choose another with --port"
  fi
}

# Bring the checkout up to date, then run the new copy of this script, so a
# deploy always runs the deploy script of the code it deploys.
update_code() {
  step "Code"
  cd "$ROOT"
  [[ -z "$(git status --porcelain --untracked-files=no)" ]] || die "the checkout has local changes; commit or stash them, or use --no-pull"
  run git fetch --quiet origin "$BRANCH"
  run git checkout --quiet "$BRANCH"
  run git merge --ff-only --quiet "origin/$BRANCH"
  (( DRY )) && return 0
  exec env DEPLOY_UPDATED=1 bash "$ROOT/deploy/deploy.sh" "${ARGS[@]}" --no-pull
}

deploy_app() {
  step "App container"
  cd "$ROOT"
  GIT_SHA="$(git rev-parse --short HEAD 2>/dev/null || echo unknown)"
  export GIT_SHA
  ok "deploying $(git log -1 --format='%h %s' 2>/dev/null || echo "$GIT_SHA")"
  [[ -n "$NETWORK" ]] || port_free
  write_compose
  if (( DRY )); then
    printf '  [dry-run] %s up -d --build --remove-orphans web\n' "${COMPOSE[*]}"
    return
  fi
  "${COMPOSE[@]}" up -d --build --remove-orphans web
  local i status=""
  for i in $(seq 1 30); do
    status="$(docker inspect -f '{{.State.Health.Status}}' "${PROJECT}-web" 2>/dev/null || true)"
    [[ "$status" == healthy ]] && break
    sleep 2
  done
  [[ "$status" == healthy ]] || { docker logs --tail 30 "${PROJECT}-web" || true; die "the app container is not healthy"; }
  BUILD="$(docker exec "${PROJECT}-web" cat /usr/share/nginx/html/version.json | python3 -c 'import json,sys; print(json.load(sys.stdin)["build"])')"
  ok "running build ${BUILD} (healthy)"
  if [[ -z "$NETWORK" ]]; then
    curl -fs "http://${BIND}:${PORT}/healthz" >/dev/null && ok "answers on http://${BIND}:${PORT}" || die "nothing answers on ${BIND}:${PORT}"
  fi
}

verify_public() {
  step "Public check: https://${HOSTNAME_PUBLIC}"
  (( DRY )) && { printf '  [dry-run] would wait for https://%s/version.json to report the new build\n' "$HOSTNAME_PUBLIC"; return; }
  local i got=""
  for i in $(seq 1 24); do
    got="$(curl -fs --max-time 10 "https://${HOSTNAME_PUBLIC}/version.json" 2>/dev/null | python3 -c 'import json,sys; print(json.load(sys.stdin)["build"])' 2>/dev/null || true)"
    [[ "$got" == "$BUILD" ]] && break
    sleep 5
  done
  if [[ "$got" == "$BUILD" ]]; then ok "https://${HOSTNAME_PUBLIC} serves build ${BUILD}"
  else warn "https://${HOSTNAME_PUBLIC} doesn't answer with the new build yet (got: ${got:-nothing}). DNS can take a few minutes; check again with --status."
  fi
}

status() {
  step "Open Stitch"
  docker ps --filter "name=^${PROJECT}-web$" --format '  {{.Names}}  {{.Status}}  {{.Ports}}' || true
  docker exec "${PROJECT}-web" cat /usr/share/nginx/html/version.json 2>/dev/null | sed 's/^/  /' || warn "the app container is not running"
  step "Tunnel"
  detect_tunnel
  describe_tunnel
  step "Public"
  local got; got="$(curl -fs --max-time 10 "https://${HOSTNAME_PUBLIC}/version.json" 2>/dev/null || true)"
  [[ -n "$got" ]] && printf '%s\n' "$got" | sed 's/^/  /' || warn "https://${HOSTNAME_PUBLIC} does not answer"
}

# ---------------------------------------------------------------- main

need docker; need git; need curl; need python3
docker compose version >/dev/null 2>&1 || die "Docker Compose v2 is needed (docker compose …)"
mkdir -p "$STATE"
chmod 700 "$STATE"

case "$ACTION" in
  status) status; exit 0 ;;
  rollback) rollback; exit 0 ;;
esac

(( DRY )) && printf '%sDry run: nothing will be changed.%s\n' "$Y" "$N"
(( PULL )) && [[ -z "${DEPLOY_UPDATED:-}" ]] && update_code
step "Existing tunnel"
detect_tunnel
describe_tunnel
[[ "$MODE" == api ]] && load_api_token

deploy_app

changed=0
case "$MODE" in
  config|api)
    step "Before: other sites on this tunnel"
    snapshot_others
    if [[ -s "$STATE/others.before" ]]; then sed 's/^/  /' "$STATE/others.before"; else ok "no other hostnames to check"; fi
    step "Tunnel route"
    if [[ "$MODE" == config ]]; then route_config && changed=1 || true; else route_api && changed=1 || true; fi
    step "DNS"
    route_dns
    if (( changed && !DRY )); then
      step "After: other sites on this tunnel"
      sleep 5
      if ! check_others; then
        if ask "Some sites stopped answering. Roll the tunnel back now?"; then YES=1 rollback; die "rolled back; the app container is still running locally"; fi
      fi
    fi
    ;;
  manual)
    step "Tunnel route (manual)"
    cat <<EOF
  Add this public hostname to your tunnel yourself:
    hostname: ${HOSTNAME_PUBLIC}
    service:  ${SERVICE_URL}
  - dashboard-managed tunnel: Zero Trust → Networks → Tunnels → (tunnel) → Public Hostname → Add
  - config file: add the two lines above the catch-all "- service: http_status:404" rule,
    then restart cloudflared
EOF
    ;;
esac

(( PUBLIC_CHECK )) && verify_public
printf '\n%sDone.%s Open Stitch: https://%s\n' "$G" "$N" "$HOSTNAME_PUBLIC"
