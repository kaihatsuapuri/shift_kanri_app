# komeda.kinesis-jp.com（または kinesis-jp.com/komeda）で公開する手順

インターネットからシフト管理を開けるようにする手順です。公開のしかたは2通りあります。

| | URL | おすすめ度 | 使うファイル |
| --- | --- | --- | --- |
| **A. サブドメイン** | `https://komeda.kinesis-jp.com` | ◎ 簡単・他のサイトと混ざらない | `deploy/Caddyfile` |
| **B. サブパス** | `https://kinesis-jp.com/komeda` | ○ kinesis-jp.com と同じサーバーで動かす場合 | `deploy/Caddyfile.subpath`（nginx なら `deploy/nginx-subpath.conf`）＋ `BASE_PATH=/komeda` |

> **B を選ぶ場合の注意**：`kinesis-jp.com` 本体のサイトが別の場所（レンタルサーバーや Wix・WordPress のサービスなど）にある場合、`/komeda` だけをこのサーバーに回すことは基本的にできません。その場合は **A（サブドメイン）** にしてください。
自分で管理するサーバー（社内サーバーや VPS）1台で動かします。外部のクラウドサービスは使いません。

```
スマホ・PC ──HTTPS──▶ Caddy（443番）──▶ シフト管理アプリ（127.0.0.1:3000）──▶ data/shift.db
```

- **Caddy**：HTTPS の証明書を自動で取得・更新する Web サーバー
- **アプリ**：サーバーの中からしか接続できない（直接 3000 番には外から入れない）

## 0. 用意するもの

- Linux サーバー 1台（Ubuntu 22.04 / 24.04 を想定）
  - インターネットから見えるグローバル IP アドレス
  - 80番・443番ポートが外から届くこと（社内に置く場合はルーターのポート転送が必要）
- `kinesis-jp.com` の DNS を設定できる権限

## 1. DNS を設定する

`kinesis-jp.com` を管理している DNS（お名前.com、Cloudflare、ムームードメイン など）で設定します。

**A. サブドメインの場合**：次のレコードを追加します。

| 種類 | 名前 | 値 |
| --- | --- | --- |
| A | `komeda` | サーバーのグローバル IP アドレス |

```bash
nslookup komeda.kinesis-jp.com
```

**B. サブパスの場合**：`kinesis-jp.com` 自体がこのサーバーを向いている必要があります（`nslookup kinesis-jp.com` でサーバーの IP が返ること）。

反映されたかは、上のコマンドでサーバーの IP が返ってくれば OK です。

> Cloudflare を使っている場合は、最初はプロキシ（オレンジの雲）を **オフ（DNS only）** にしてください。Caddy が証明書を取れなくなることがあります。

## 2. サーバーに必要なものを入れる

```bash
sudo apt update && sudo apt install -y git curl debian-keyring debian-archive-keyring apt-transport-https
```

Node.js 22（LTS）を入れます。

```bash
curl -fsSL https://deb.nodesource.com/setup_22.x | sudo -E bash - && sudo apt install -y nodejs
```

Caddy を入れます。

```bash
curl -1sLf 'https://dl.cloudsmith.io/public/caddy/stable/gpg.key' | sudo gpg --dearmor -o /usr/share/keyrings/caddy-stable-archive-keyring.gpg
```

```bash
curl -1sLf 'https://dl.cloudsmith.io/public/caddy/stable/debian.deb.txt' | sudo tee /etc/apt/sources.list.d/caddy-stable.list
```

```bash
sudo apt update && sudo apt install -y caddy
```

`node -v` で `v22.13` 以上と出ることを確認してください。

## 3. アプリを置く

アプリ専用のユーザーを作り、`/opt/shift_kanri_app` に置きます。

```bash
sudo useradd --system --home /opt/shift_kanri_app --shell /usr/sbin/nologin shift
```

```bash
sudo git clone https://github.com/kaihatsuapuri/shift_kanri_app.git /opt/shift_kanri_app
```

```bash
cd /opt/shift_kanri_app && sudo npm ci && sudo npm run build
```

```bash
sudo mkdir -p /opt/shift_kanri_app/data /opt/shift_kanri_app/backup && sudo chown -R shift:shift /opt/shift_kanri_app/data /opt/shift_kanri_app/backup
```

## 4. アプリを常時起動にする

```bash
sudo cp /opt/shift_kanri_app/deploy/shift-kanri.service /etc/systemd/system/
```

```bash
sudo systemctl daemon-reload && sudo systemctl enable --now shift-kanri
```

動いているか確認します（`active (running)` と出れば OK）。

```bash
sudo systemctl status shift-kanri
```

## 5. HTTPS で公開する（Caddy）

**A. サブドメイン（komeda.kinesis-jp.com）の場合**

```bash
sudo cp /opt/shift_kanri_app/deploy/Caddyfile /etc/caddy/Caddyfile
```

```bash
sudo systemctl reload caddy
```

1〜2分で証明書が取得されます。ブラウザで https://komeda.kinesis-jp.com を開いてください。

**B. サブパス（kinesis-jp.com/komeda）の場合**

1. アプリにサブパスを教えます。`/etc/systemd/system/shift-kanri.service` の `#Environment=BASE_PATH=/komeda` の先頭の `#` を消して保存し、再起動します。

```bash
sudo nano /etc/systemd/system/shift-kanri.service
```

```bash
sudo systemctl daemon-reload && sudo systemctl restart shift-kanri
```

2. Caddy の設定を入れます。**kinesis-jp.com で他のサイトも動かしている場合は、上書きせず**、`deploy/Caddyfile.subpath` の中の `redir` と `handle /komeda/*` の部分だけを既存の設定に追加してください。nginx を使っている場合は `deploy/nginx-subpath.conf` を参考にしてください。

```bash
sudo cp /opt/shift_kanri_app/deploy/Caddyfile.subpath /etc/caddy/Caddyfile
```

```bash
sudo systemctl reload caddy
```

ブラウザで https://kinesis-jp.com/komeda/ を開いてください（`/komeda` で開いても `/komeda/` に移動します）。

## 6. すぐに店長アカウントを作る（重要）

最初にアクセスした人が「店長アカウント作成」をできてしまいます。
**公開したらすぐに**自分で開いて店長アカウントを作成してください。作成後はこの画面は出なくなります。

## 7. 毎日のバックアップ

```bash
sudo crontab -e
```

開いた画面の最後に次の1行を追加します（毎日 3:15 に `data/backup/` へ保存、30日分を保持）。

```
15 3 * * * /opt/shift_kanri_app/deploy/backup.sh
```

バックアップを別の場所（NAS や USB など）にもコピーしておくと安心です。

## ファイアウォール（ufw を使っている場合）

```bash
sudo ufw allow 22/tcp && sudo ufw allow 80/tcp && sudo ufw allow 443/tcp && sudo ufw enable
```

3000番は開けないでください（Caddy 経由だけで使います）。

## アプリを更新するとき

GitHub に新しい版が入ったら、サーバーで次を実行します。

```bash
cd /opt/shift_kanri_app && sudo git pull && sudo npm ci && sudo npm run build && sudo systemctl restart shift-kanri
```

## うまくいかないとき

| 症状 | 確認すること |
| --- | --- |
| サイトが開かない | `nslookup` でIPが合っているか / 80・443番が外から届くか |
| 証明書エラー | `sudo journalctl -u caddy -n 50` でエラーを確認。Cloudflare のプロキシはオフに |
| 502 Bad Gateway | アプリが止まっている：`sudo journalctl -u shift-kanri -n 50` |
| ログインしてもすぐ戻される | `https://` で開いているか（`SECURE_COOKIE=1` のため http では保存されない） |
