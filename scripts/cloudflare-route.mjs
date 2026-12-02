// 既存の Cloudflare Tunnel に「公開する名前 → 行き先」を1つ追加し、DNS も作る
// 既存の行き先（ridelink など）は変更しない。DNS が別の用途ですでにある場合は上書きしない。
//
// 必要な環境変数：
//   CF_API_TOKEN  Cloudflare の API トークン（権限：Account › Cloudflare Tunnel › Edit、Zone › DNS › Edit）
//   TUNNEL_TOKEN  既存のトンネルのトークン（どのトンネルかを知るためだけに使う）
//   CF_HOSTNAME   公開する名前（例 komeda.kinesis-jp.com）
//   CF_SERVICE    行き先（例 http://shift-kanri:3000）
//   CF_API_BASE   （テスト用）API の URL

const API = (process.env.CF_API_BASE || 'https://api.cloudflare.com/client/v4').replace(/\/$/, '')

export function decodeTunnelToken(token) {
  try {
    const j = JSON.parse(Buffer.from(token.trim(), 'base64').toString('utf8'))
    if (j.a && j.t) return { accountId: j.a, tunnelId: j.t }
  } catch {
    // 下で扱う
  }
  throw new Error('トンネルのトークンを読み取れませんでした')
}

/** ingress（行き先の一覧）に1件追加した新しい一覧を返す。変更不要なら null */
export function mergeIngress(ingress, hostname, service) {
  const list = Array.isArray(ingress) ? [...ingress] : []
  const i = list.findIndex((r) => r.hostname === hostname)
  if (i >= 0) {
    if (list[i].service === service) return null
    list[i] = { ...list[i], service }
    return list
  }
  // 最後の「どれにも当てはまらない場合」の行（hostname なし）より前に入れる
  const catchAll = list.findIndex((r) => !r.hostname && !r.path)
  const rule = { hostname, service }
  if (catchAll >= 0) list.splice(catchAll, 0, rule)
  else list.push(rule, { service: 'http_status:404' })
  return list
}

/**
 * 貼り付けた API トークンを整える（改行・スペース・引用符・「Bearer 」を取り除く）
 * 形がおかしいときは、何を貼ったのかを推測して日本語で説明する
 */
export function cleanApiToken(raw) {
  const t = String(raw ?? '')
    .replace(/^\s*(authorization:\s*)?bearer\s+/i, '')
    .replace(/[\s"'`]/g, '')
  if (!t) throw new Error('API トークンが空です')
  if (/^eyJ/.test(t))
    throw new Error(
      '貼られたのは「トンネルのトークン」（eyJ... で始まるもの）のようです。ここには「API トークン」（My Profile → API Tokens で作るもの）を貼ってください',
    )
  if (/^[0-9a-f]{37}$/i.test(t))
    throw new Error('貼られたのは「Global API Key」のようです。権限を絞った「API トークン」（My Profile → API Tokens → Create Token）を作って貼ってください')
  if (!/^[A-Za-z0-9_-]{30,}$/.test(t))
    throw new Error(`API トークンの形が正しくありません（${t.length}文字・使えない文字を含む）。コピーし直してください`)
  return t
}

const explain = (e) => {
  const codes = [e.code, ...(e.error_chain ?? []).map((c) => c.code)]
  if (codes.includes(6003) || codes.includes(6111)) return 'API トークンの形が正しくありません（コピーし直してください）'
  if (codes.includes(9109) || codes.includes(10000) || codes.includes(1000)) return 'API トークンが無効か、権限が足りません'
  return ''
}

async function cf(fetchImpl, method, path, token, body) {
  const res = await fetchImpl(API + path, {
    method,
    headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
    body: body === undefined ? undefined : JSON.stringify(body),
  })
  const j = await res.json().catch(() => ({}))
  if (!res.ok || j.success === false) {
    const msg =
      (j.errors ?? [])
        .map((e) => {
          const chain = (e.error_chain ?? []).map((c) => `${c.code}: ${c.message}`).join(', ')
          const hint = explain(e)
          return `${hint ? hint + ' — ' : ''}${e.code}: ${e.message}${chain ? `（${chain}）` : ''}`
        })
        .join(' / ') || `HTTP ${res.status}`
    const err = new Error(msg)
    err.status = res.status
    throw err
  }
  return j.result
}

export async function route({ apiToken: rawToken, tunnelToken, hostname, service, fetchImpl = fetch, log = console.log }) {
  const apiToken = cleanApiToken(rawToken)
  const { accountId, tunnelId } = decodeTunnelToken(tunnelToken)

  // 0. トークンが使えるか最初に確かめる
  try {
    await cf(fetchImpl, 'GET', '/user/tokens/verify', apiToken)
  } catch (e) {
    throw new Error(`API トークンを確認できませんでした：${e.message}`)
  }
  const base = `/accounts/${accountId}/cfd_tunnel/${tunnelId}/configurations`

  // 1. 先に DNS を確認する（読むだけ）。問題があれば何も変更せずに止める
  const target = `${tunnelId}.cfargotunnel.com`
  const labels = hostname.split('.')
  let zone = null
  for (let i = 1; i < labels.length - 1 && !zone; i++) {
    const name = labels.slice(i).join('.')
    let zones
    try {
      zones = await cf(fetchImpl, 'GET', `/zones?name=${encodeURIComponent(name)}`, apiToken)
    } catch (e) {
      if (e.status === 403 || e.status === 401)
        throw new Error(`API トークンの権限が足りません（Zone › DNS › Edit が必要）：${e.message}`)
      throw e
    }
    if (zones?.length) zone = zones[0]
  }
  if (!zone) throw new Error(`${hostname} のドメインが Cloudflare に見つかりません（API トークンの対象ゾーンも確認してください）`)
  const records = await cf(fetchImpl, 'GET', `/zones/${zone.id}/dns_records?name=${encodeURIComponent(hostname)}`, apiToken)
  const existing = records?.[0]
  if (existing && !(existing.type === 'CNAME' && existing.content === target)) {
    throw new Error(
      `${hostname} の DNS レコードがすでにあります（${existing.type} ${existing.content}）。別の用途で使っていないか確認し、不要なら Cloudflare の画面で消してから、もう一度実行してください（何も変更していません）`,
    )
  }

  // 2. トンネルの行き先
  let current
  try {
    current = await cf(fetchImpl, 'GET', base, apiToken)
  } catch (e) {
    if (e.status === 403 || e.status === 401)
      throw new Error(`API トークンの権限が足りません（Account › Cloudflare Tunnel › Edit が必要）：${e.message}`)
    throw e
  }
  if (current?.source && current.source !== 'cloudflare')
    throw new Error('このトンネルは設定ファイルで管理されているため、自動では変更できません（Cloudflare の画面で追加してください）')
  const config = current?.config ?? {}
  const next = mergeIngress(config.ingress, hostname, service)
  if (next) {
    await cf(fetchImpl, 'PUT', base, apiToken, { config: { ...config, ingress: next } })
    log(`✓ トンネルに追加しました：${hostname} → ${service}`)
  } else {
    log(`✓ トンネルには設定済みです：${hostname} → ${service}`)
  }

  // 3. DNS（CNAME → <トンネルID>.cfargotunnel.com）
  if (existing) {
    log(`✓ DNS は設定済みです：${hostname} → ${target}`)
  } else {
    await cf(fetchImpl, 'POST', `/zones/${zone.id}/dns_records`, apiToken, {
      type: 'CNAME',
      name: hostname,
      content: target,
      proxied: true,
      comment: 'shift_kanri_app (Cloudflare Tunnel)',
    })
    log(`✓ DNS を作りました：${hostname} → ${target}`)
  }
}

// 直接実行されたとき
if (import.meta.url === `file://${process.argv[1]}`) {
  const need = ['CF_API_TOKEN', 'TUNNEL_TOKEN', 'CF_HOSTNAME', 'CF_SERVICE'].filter((k) => !process.env[k])
  if (need.length) {
    console.error('足りない設定があります：' + need.join(', '))
    process.exit(2)
  }
  route({
    apiToken: process.env.CF_API_TOKEN,
    tunnelToken: process.env.TUNNEL_TOKEN,
    hostname: process.env.CF_HOSTNAME,
    service: process.env.CF_SERVICE,
  }).catch((e) => {
    console.error('✗ ' + e.message)
    process.exit(1)
  })
}
