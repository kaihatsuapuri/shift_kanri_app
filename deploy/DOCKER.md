# Docker で公開する手順（すでに別のサービスを Docker で動かしている場合）

`https://komeda.kinesis-jp.com` でシフト管理を公開します。
DNS は **`komeda` の A レコード（サーバーの IP）を1つ追加するだけ**です（SRV レコードは不要）。

```
インターネット ─▶ 80/443番（リバースプロキシ）─┬─▶ kinesis-jp.com         → 既存のサービス
                                                 └─▶ komeda.kinesis-jp.com  → シフト管理（shift-kanri:3000）
```

1台のサーバーで複数のサイトを動かすときは、**80番・443番を受ける「リバースプロキシ」が1つだけ**あり、
それがアクセスされた名前（ホスト名）を見て振り分けます。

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
docker compose up -d --build
```

データは `shift_kanri_app/data/` に保存されます（コンテナを作り直しても消えません）。

---

## パターン1：Traefik を使っている

`docker-compose.yml` の `ports:` の2行を消し、下を `shift` サービスに追加します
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

ファイルの最後の `networks:` のコメント（`#`）も外し、`web` を Traefik が使っているネットワーク名にします。

## パターン2：nginx-proxy（＋ acme-companion）を使っている

`ports:` の2行を消し、`environment:` に次を追加して、nginx-proxy と同じネットワークに入れます。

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
4. シフト管理の `docker-compose.yml` で `ports:` の2行を消し、`networks:` のコメントを外す → `docker compose up -d`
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
cd shift_kanri_app && git pull && docker compose up -d --build
```

## バックアップ

動かしたままで安全にコピーします（`data/backup-日付.db` ができます）。

```bash
docker exec shift-kanri node -e "new (require('node:sqlite').DatabaseSync)('/app/data/shift.db').exec(\"VACUUM INTO '/app/data/backup-$(date +%Y%m%d).db'\")"
```

毎日自動で取る場合は `sudo crontab -e` に次の1行を追加します（パスは置いた場所に合わせる）。

```
15 3 * * * docker exec shift-kanri node -e "new (require('node:sqlite').DatabaseSync)('/app/data/shift.db').exec(\"VACUUM INTO '/app/data/backup-'+new Date().toISOString().slice(0,10)+'.db'\")"
```

## サブパス（kinesis-jp.com/komeda）で公開したい場合

`docker-compose.yml` の `BASE_PATH: /komeda` のコメントを外し、リバースプロキシで
`/komeda/*` だけをシフト管理（`shift-kanri:3000`）に転送してください（プレフィックスは残したままで大丈夫です）。
