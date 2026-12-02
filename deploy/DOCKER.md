# Docker で公開する手順（すでに別のサービスを Docker で動かしている場合）

`https://komeda.kinesis-jp.com` でシフト管理を公開します。
DNS は **`komeda` の A レコード（サーバーの IP）を1つ追加するだけ**です（SRV レコードは不要）。

```
インターネット ─▶ 80/443番（リバースプロキシ）─┬─▶ kinesis-jp.com         → 既存のサービス
                                                 └─▶ komeda.kinesis-jp.com  → シフト管理（shift-kanri:3000）
```

1台のサーバーで複数のサイトを動かすときは、**80番・443番を受ける「リバースプロキシ」が1つだけ**あり、
それがアクセスされた名前（ホスト名）を見て振り分けます。

## いちばん簡単：すでに Cloudflare Tunnel を使っているサーバー（自動セットアップ）

別のアプリ（例：ridelink）用の Cloudflare Tunnel コンテナがすでに動いているなら、次のコマンドだけで終わります。

```bash
git clone https://github.com/kaihatsuapuri/shift_kanri_app.git && cd shift_kanri_app
```

```bash
./scripts/setup-docker.sh
```

番号（例：8081）と公開する名前（例：komeda.kinesis-jp.com）を聞かれるので、Enter か入力で答えます。スクリプトが自動で：

1. 既存のトンネルコンテナを見つけて、同じネットワークに入る設定を作る（既存のアプリ側は変更しない）
2. `.env` を作る（同じトークンで2つ目のトンネルが動かないようにする）
3. ビルドして起動し、正常に動くまで待つ
4. トンネルからシフト管理に届くか確認する
5. **Cloudflare の API トークン**を貼ると、Public Hostname と DNS も自動で設定（貼らなければ、画面で設定する内容を表示）

**API トークンの作り方**（自動設定する場合だけ）：Cloudflare の画面右上のアイコン →「My Profile」→「API Tokens」→「Create Token」→「Create Custom Token」で、次の2つの権限を付けて作ります。

| 種類 | 権限 |
| --- | --- |
| Account › Cloudflare Tunnel | Edit |
| Zone › DNS | Edit（対象ゾーン：kinesis-jp.com） |

自動設定は、既存の行き先（ridelink など）はそのまま残して1つ追加するだけです。
`komeda` の DNS レコードがすでに別の内容である場合は、上書きせずに何も変更しないで止まります。
更新するときも、同じコマンドをもう一度実行すれば大丈夫です。

---

## おすすめ：Cloudflare Tunnel で公開する（ポートを開けない・今の設定に触らない）

ドメインを Cloudflare で管理しているなら、この方法がいちばん簡単です。
サーバーの 80/443 番や既存の Caddy などには一切触らず、好きな番号（例：8081）のまま
`https://komeda.kinesis-jp.com` で公開できます。HTTPS の証明書も Cloudflare が用意します。

> Cloudflare の DNS（オレンジの雲）だけでは 8081 番には転送できません（使える番号が決まっているため）。Tunnel を使えば番号の制限はありません。

**1. Cloudflare でトンネルを作る**

1. Cloudflare の管理画面 →「Zero Trust」→「Networks」→「Tunnels」→「Create a tunnel」
2. 種類は「Cloudflared」、名前は `komeda` など
3. 表示されたインストール用コマンドの中の **長いトークン**（`eyJ...` で始まる文字列）をコピー（※コマンドは実行しなくてOK）
4. 「公開アプリケーションを追加」（Public Hostname）
   - サブドメイン：`komeda`　ドメイン：`kinesis-jp.com`　パス：空のまま
   - サービス URL：`http://shift-kanri:3000`

（DNS の `komeda` レコードは Cloudflare が自動で作ります。自分で A レコードを作っていたら消してください）

**2. サーバーで設定ファイルを作る**

```bash
git clone https://github.com/kaihatsuapuri/shift_kanri_app.git && cd shift_kanri_app
```

```bash
cp .env.example .env
```

```bash
nano .env
```

`.env` を次のようにします（トークンは手順1でコピーしたもの）。

```
SHIFT_PORT=8081
COMPOSE_PROFILES=tunnel
TUNNEL_TOKEN=eyJ...（コピーしたトークン）
```

**3. 起動する**

```bash
docker compose build
```

```bash
docker compose up -d
```

```bash
docker compose ps
```

`shift-kanri` と `shift-kanri-tunnel` の2つが `Up` になれば完了です。
Cloudflare の Tunnels 画面でも「HEALTHY」になります。https://komeda.kinesis-jp.com を開いて、**すぐに店長アカウントを作成**してください。

サーバーの中からは `http://127.0.0.1:8081` でも開けます（インターネットからは 8081 番に直接は入れません）。

### すでに別のアプリで Cloudflare Tunnel を使っている場合（トンネルを共用）

**同じトークンで2つ目のトンネルを動かさないでください**（アクセスが2つに振り分けられ、ときどき 502 エラーになります）。
既存のトンネルに行き先を1つ追加します。既存のアプリ側のファイルは変更しません。

1. `.env` は `SHIFT_PORT=8081` だけにする（`COMPOSE_PROFILES` と `TUNNEL_TOKEN` は書かない）
2. 既存のトンネルコンテナ（例：`ridelink-tunnel`）のネットワーク名を調べる

```bash
docker inspect ridelink-tunnel --format '{{range $k, $v := .NetworkSettings.Networks}}{{$k}} {{end}}'
```

- `host` と出た場合 → 手順3〜4は不要。Cloudflare のサービス URL は `http://localhost:8081`
- それ以外（例：`ridelink_default`）→ 手順3へ

3. シフト管理をそのネットワークにも入れる設定を作る

```bash
cp deploy/docker/compose.override.example.yml docker-compose.override.yml
```

```bash
nano docker-compose.override.yml
```

最後の `name: ridelink_default` を、手順2で出たネットワーク名に書き換えて保存。

4. 起動し直す

```bash
docker compose up -d --remove-orphans
```

5. Cloudflare の**既存のトンネル**に「公開アプリケーションを追加」：サブドメイン `komeda`、ドメイン `kinesis-jp.com`、サービス URL `http://shift-kanri:3000`

---

## Tunnel を使わない場合

## 0. いまの状態を確認する

```bash
docker ps --format 'table {{.Names}}\t{{.Image}}\t{{.Ports}}'
```

`0.0.0.0:443->` のように **443番を使っているコンテナ**を探して、下のどれに当てはまるか見てください。

| 443番を使っているコンテナ | パターン |
| --- | --- |
| `traefik` | パターン1 |
| `nginx-proxy` / `jwilder/nginx-proxy` / `nginx-proxy-manager` | パターン2 |
| `caddy` | パターン2' |
| 既存のサービス本体（アプリのコンテナが直接 443 を使っている） | パターン3 |
| どのコンテナも 80/443 を使っていない | パターン4 |

## 共通：シフト管理を起動する

```bash
git clone https://github.com/kaihatsuapuri/shift_kanri_app.git && cd shift_kanri_app
```

```bash
docker compose build
```

```bash
docker compose up -d
```

データは `shift_kanri_app/data/` に保存されます（コンテナを作り直しても消えません）。

---

## パターン1：Traefik を使っている

`docker-compose.yml` の `shift` サービスに下を追加します
（`web` と `websecure`、`letsencrypt` は今の Traefik の設定名に合わせてください）。

```yaml
    labels:
      - traefik.enable=true
      - traefik.http.routers.shift.rule=Host(`komeda.kinesis-jp.com`)
      - traefik.http.routers.shift.entrypoints=websecure
      - traefik.http.routers.shift.tls.certresolver=letsencrypt
      - traefik.http.services.shift.loadbalancer.server.port=3000
    networks:
      - web
```

さらに `docker-compose.yml` の最後に次を追加し、`web` を Traefik が使っているネットワーク名にします。

```yaml
networks:
  web:
    external: true
```

## パターン2：nginx-proxy（＋ acme-companion）を使っている

`environment:` に次を追加して、nginx-proxy と同じネットワークにつなぎます（`docker network connect <nginx-proxyのネットワーク名> shift-kanri`）。

```yaml
      VIRTUAL_HOST: komeda.kinesis-jp.com
      VIRTUAL_PORT: "3000"
      LETSENCRYPT_HOST: komeda.kinesis-jp.com
```

**Nginx Proxy Manager** の場合は、管理画面で「Proxy Host を追加」→ ドメイン `komeda.kinesis-jp.com`、
転送先 `shift-kanri`、ポート `3000`、SSL で「Request a new certificate」を選びます
（シフト管理を Proxy Manager と同じネットワークに入れておくこと）。

## パターン2'：Caddy コンテナを使っている

その Caddy の Caddyfile に次を追加して、シフト管理を同じネットワークに入れます。

```
komeda.kinesis-jp.com {
	encode gzip
	reverse_proxy shift-kanri:3000
}
```

## パターン3：既存のサービスが 80/443 を直接使っている

前に Caddy を置いて振り分けるようにします（`deploy/docker/` のファイルを使います）。

1. 共通のネットワークを作る

```bash
docker network create web
```

2. **既存のサービス**の compose ファイルで、`ports:` の `80` と `443` を消し、`networks: [web]` を追加して作り直す
   （既存サービスのコンテナ名とポートを控えておく）。
3. `deploy/docker/Caddyfile` の `existing-app:8080` を「既存のコンテナ名:ポート」に書き換える。
4. シフト管理を `web` ネットワークにつなぐ（`docker network connect web shift-kanri`）
5. Caddy を起動する（証明書は自動で取得されます）

```bash
cd deploy/docker && docker compose -f compose.caddy.yml up -d
```

> 手順2で既存のサービスを止める時間が少しあります。利用者の少ない時間に行ってください。

## パターン4：80/443 をどのコンテナも使っていない

シフト管理は `127.0.0.1:3000` で動いているので、サーバーに Caddy を入れて `deploy/README.md` の
「5. HTTPS で公開する」の A の手順をそのまま行ってください。

---

## 最初にすること

公開したら**すぐに** https://komeda.kinesis-jp.com を開いて、店長アカウントを作成してください。

## 更新

```bash
cd shift_kanri_app && git pull && docker compose build && docker compose up -d
```

Discord から動かす場合は、直下の `bot.config.json` を [deploy-bot](https://github.com/kaihatsuapuri/deploy-bot) が読みます（`/shift update`・`/shift backup`・`/shift logs` など）。

## バックアップ

動かしたままで安全にコピーします（`data/backup/shift-日付.db` ができ、30日より古いものは消えます）。

```bash
docker exec shift-kanri node scripts/backup.cjs
```

毎日自動で取る場合は `sudo crontab -e` に次の1行を追加します。

```
15 3 * * * docker exec shift-kanri node scripts/backup.cjs
```

## サブパス（kinesis-jp.com/komeda）で公開したい場合

`docker-compose.yml` の `BASE_PATH: /komeda` のコメントを外し、リバースプロキシで
`/komeda/*` だけをシフト管理（`shift-kanri:3000`）に転送してください（プレフィックスは残したままで大丈夫です）。
