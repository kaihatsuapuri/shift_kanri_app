#!/usr/bin/env bash
# シフト管理を Docker で起動し、すでにある Cloudflare Tunnel（例：ridelink-tunnel）から公開する
#
#   ./scripts/setup-docker.sh
#
# 聞かれたことに答えるだけで終わります（Enter だけなら [ ] の中の値）。
# 何度実行しても大丈夫です（更新したいときも同じコマンド）。
#
# 質問なしで動かしたいとき（すべて省略可）：
#   SHIFT_PORT=8081 SHIFT_HOSTNAME=komeda.kinesis-jp.com TUNNEL_CONTAINER=ridelink-tunnel CF_API_TOKEN=... ./scripts/setup-docker.sh
set -euo pipefail
cd "$(dirname "$0")/.."

ok() { printf '\033[32m✓\033[0m %s\n' "$*"; }
info() { printf '  %s\n' "$*"; }
warn() { printf '\033[33m!\033[0m %s\n' "$*"; }
die() {
  printf '\033[31m✗ %s\033[0m\n' "$*" >&2
  exit 1
}
ask() { # ask 変数名 質問 既定値
  local __v="${!1:-}"
  if [ -z "$__v" ]; then
    if [ -t 0 ]; then read -r -p "$2 [$3]: " __v || true; fi
    __v="${__v:-$3}"
  fi
  printf -v "$1" '%s' "$__v"
}

echo "=== シフト管理のセットアップ ==="

# ---- 0. Docker ----
command -v docker >/dev/null || die "docker が見つかりません"
docker info >/dev/null 2>&1 || die "Docker が動いていません（sudo を付けて実行するか、docker グループに入っているか確認してください）"
if docker compose version >/dev/null 2>&1; then
  DC=(docker compose)
elif command -v docker-compose >/dev/null; then
  DC=(docker-compose)
else
  die "docker compose が見つかりません"
fi
ok "Docker：$(docker version --format '{{.Server.Version}}')"

# ---- 1. 設定を決める ----
DEFAULT_PORT=$(sed -n 's/^SHIFT_PORT=//p' .env 2>/dev/null | head -1 || true)
ask SHIFT_PORT "サーバーの中で使う番号" "${DEFAULT_PORT:-8081}"
[[ "$SHIFT_PORT" =~ ^[0-9]+$ ]] || die "番号が正しくありません：$SHIFT_PORT"
ask SHIFT_HOSTNAME "公開する名前" "komeda.kinesis-jp.com"

# 番号がほかのものに使われていないか（自分のコンテナなら OK）
if (exec 3<>"/dev/tcp/127.0.0.1/$SHIFT_PORT") 2>/dev/null; then
  if ! docker ps --format '{{.Names}} {{.Ports}}' | grep -q "^shift-kanri .*:$SHIFT_PORT->"; then
    die "$SHIFT_PORT 番はほかのサービスが使っています。別の番号を指定してください（例：SHIFT_PORT=8082 ./scripts/setup-docker.sh）"
  fi
fi

# ---- 2. 既存のトンネルを探す ----
if [ -z "${TUNNEL_CONTAINER:-}" ]; then
  mapfile -t found < <(docker ps -a --format '{{.Names}}\t{{.Image}}' | awk -F'\t' '$2 ~ /cloudflared/ && $1 != "shift-kanri-tunnel" {print $1}')
  if [ "${#found[@]}" -eq 0 ]; then
    die "既存の Cloudflare Tunnel のコンテナが見つかりません（新しいトンネルを使う場合は deploy/DOCKER.md の「おすすめ」の手順へ）"
  elif [ "${#found[@]}" -eq 1 ]; then
    TUNNEL_CONTAINER="${found[0]}"
  else
    echo "Cloudflare Tunnel のコンテナが複数あります：${found[*]}"
    ask TUNNEL_CONTAINER "どれを使いますか" "${found[0]}"
  fi
fi
docker inspect "$TUNNEL_CONTAINER" >/dev/null 2>&1 || die "コンテナ $TUNNEL_CONTAINER が見つかりません"
ok "既存のトンネル：$TUNNEL_CONTAINER"

NETS=$(docker inspect -f '{{range $k, $v := .NetworkSettings.Networks}}{{$k}} {{end}}' "$TUNNEL_CONTAINER" | xargs)
HOSTMODE=$(docker inspect -f '{{.HostConfig.NetworkMode}}' "$TUNNEL_CONTAINER")
if [ "$HOSTMODE" = "host" ]; then
  SERVICE="http://localhost:$SHIFT_PORT"
  rm -f docker-compose.override.yml
  ok "トンネルはサーバーのネットワークで動いています → 行き先は $SERVICE"
else
  NET="${NETS%% *}"
  [ -n "$NET" ] || die "$TUNNEL_CONTAINER のネットワークがわかりません"
  SERVICE="http://shift-kanri:3000"
  cat >docker-compose.override.yml <<EOF
# scripts/setup-docker.sh が自動で作ったファイル（既存のトンネル $TUNNEL_CONTAINER と同じネットワークに入る）
services:
  shift:
    networks:
      - default
      - existing-tunnel

networks:
  existing-tunnel:
    external: true
    name: $NET
EOF
  ok "トンネルと同じネットワーク（$NET）に入る設定を作りました → 行き先は $SERVICE"
fi

# ---- 3. .env ----
# 同じトークンで2つ目のトンネルを動かさないよう、トンネル関係の行は外す
if [ -f .env ]; then
  cp .env .env.bak
  grep -vE '^(SHIFT_PORT|COMPOSE_PROFILES|TUNNEL_TOKEN)=' .env.bak >.env || true
else
  : >.env
fi
echo "SHIFT_PORT=$SHIFT_PORT" >>.env
chmod 600 .env
ok ".env を更新しました（SHIFT_PORT=$SHIFT_PORT）"

# ---- 4. ビルドして起動 ----
echo "ビルドしています（初回は数分かかります）..."
"${DC[@]}" build
"${DC[@]}" up -d --remove-orphans
printf '起動を待っています'
for _ in $(seq 1 60); do
  st=$(docker inspect -f '{{.State.Health.Status}}' shift-kanri 2>/dev/null || echo starting)
  [ "$st" = "healthy" ] && break
  printf '.'
  sleep 2
done
echo
[ "$st" = "healthy" ] || {
  "${DC[@]}" logs --tail 30 shift
  die "シフト管理が起動しませんでした（上のログを確認してください）"
}
ok "シフト管理が起動しました（サーバーの中からは http://127.0.0.1:$SHIFT_PORT）"

# ---- 5. トンネルから届くか確認 ----
if [ "$HOSTMODE" = "host" ]; then
  CHECK_NET=host
else
  CHECK_NET="$NET"
fi
if docker run --rm --network "$CHECK_NET" --entrypoint node shift-kanri:latest -e \
  "fetch(process.argv[1]+'/api/status').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))" "$SERVICE" >/dev/null 2>&1; then
  ok "トンネルのネットワークから $SERVICE に届きました"
else
  die "トンネルのネットワークから $SERVICE に届きませんでした"
fi

# ---- 6. Cloudflare の設定 ----
TUNNEL_TOKEN=$(docker inspect -f '{{range .Config.Env}}{{println .}}{{end}}' "$TUNNEL_CONTAINER" | sed -n 's/^TUNNEL_TOKEN=//p' | head -1)
if [ -z "$TUNNEL_TOKEN" ]; then
  TUNNEL_TOKEN=$(docker inspect -f '{{range .Args}}{{println .}}{{end}}' "$TUNNEL_CONTAINER" | awk 'p{print;exit} $0=="--token"{p=1}')
fi

manual() {
  echo
  echo "--- Cloudflare の画面で設定してください ---"
  info "Zero Trust → Networks → Tunnels → $TUNNEL_CONTAINER が使っているトンネル →「公開アプリケーションを追加」（Public Hostname）"
  info "  サブドメイン : ${SHIFT_HOSTNAME%%.*}"
  info "  ドメイン     : ${SHIFT_HOSTNAME#*.}"
  info "  パス         : （空のまま）"
  info "  サービス URL : $SERVICE"
  info "  （古い画面で種類と URL が別の欄の場合は、種類 ${SERVICE%%://*} ／ URL ${SERVICE#*://}）"
}

if [ -z "${CF_API_TOKEN:-}" ] && [ -t 0 ]; then
  echo
  echo "Cloudflare の設定（Public Hostname と DNS）も自動でしますか？"
  echo "  する場合は API トークンを貼ってください（権限：Account › Cloudflare Tunnel › Edit と Zone › DNS › Edit）"
  echo "  しない場合は Enter だけ押してください（設定する内容を表示します）"
  read -r -s -p "API トークン: " CF_API_TOKEN || true
  echo
  CF_API_TOKEN=$(printf '%s' "$CF_API_TOKEN" | tr -d '\r\n\t "'"'"'')
fi

if [ -n "${CF_API_TOKEN:-}" ]; then
  [ -n "$TUNNEL_TOKEN" ] || {
    warn "$TUNNEL_CONTAINER のトークンが読み取れないため、自動設定できません"
    manual
    exit 0
  }
  export CF_API_TOKEN TUNNEL_TOKEN CF_HOSTNAME="$SHIFT_HOSTNAME" CF_SERVICE="$SERVICE"
  # トークンはコマンドラインに出さず、環境変数で渡す
  envs=(-e CF_API_TOKEN -e TUNNEL_TOKEN -e CF_HOSTNAME -e CF_SERVICE)
  if [ -n "${CF_API_BASE:-}" ]; then export CF_API_BASE; envs+=(-e CF_API_BASE); fi
  if docker run --rm --network host "${envs[@]}" --entrypoint node shift-kanri:latest scripts/cloudflare-route.mjs; then
    printf 'https://%s を確認しています' "$SHIFT_HOSTNAME"
    for _ in $(seq 1 "${PUBLIC_CHECK_TRIES:-30}"); do
      if curl -fsS -m 5 "https://$SHIFT_HOSTNAME/api/status" >/dev/null 2>&1; then
        echo
        ok "公開できました：https://$SHIFT_HOSTNAME"
        echo "  → すぐに開いて、店長アカウントを作ってください"
        exit 0
      fi
      printf '.'
      sleep 4
    done
    echo
    warn "まだ開けません。DNS の反映に数分かかることがあります。少し待ってから https://$SHIFT_HOSTNAME を開いてください"
  else
    manual
  fi
else
  manual
  echo
  echo "設定したら https://$SHIFT_HOSTNAME を開いて、すぐに店長アカウントを作ってください。"
fi
