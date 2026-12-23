// アドオンセンター（addons.mozilla.org / AMO）への提出（★2026-12-23 利用者の依頼「今後からそちらでアドオンセンターへの更新手続きも」→ API キー方式）
//
// 使い方:
//   node tools/amo.js check
//       … 鍵が通るか・AMO にあるこのアドオンの版（版数・公開の種類・状態）と addon/manifest.json の版数を見る。🔴 提出しない
//   node tools/amo.js submit --channel listed|unlisted --notes "更新内容"
//       … addon/ を一時フォルダへ写して web-ext sign で提出する。🔴 利用者が「④に進んでマージ」と答えた、アドオンを変えた版だけ
//
// 鍵: ~/.config/amo/credentials.env（環境変数 AMO_CREDENTIALS で変えられる）に
//     WEB_EXT_API_KEY=<JWT 発行者> / WEB_EXT_API_SECRET=<JWT 秘密鍵> の2行。利用者が置く（600）。
//     🔴 中身を表示しない・記録しない・コマンドラインに載せない（web-ext へは環境変数で渡す）。
// 道具: web-ext は ~/work/syanao-github-io-tools/node_modules（tests/real/setup.sh が入れる）。
// 🔴 web-ext は既存のアドオンへ版を足すとき、メタデータの上の段をそのままアドオンの説明へ上書きで送る（PUT addon/<id>/）。
//    渡すのは version.release_notes だけにする。
const fs = require('fs'), os = require('os'), path = require('path'), crypto = require('crypto');
const { spawn } = require('child_process');
const REPO = path.join(__dirname, '..');
const T = process.env.SYNC_TOOLS || path.join(os.homedir(), 'work/syanao-github-io-tools');
const CRED = process.env.AMO_CREDENTIALS || path.join(os.homedir(), '.config/amo/credentials.env');
const API = 'https://addons.mozilla.org/api/v5/';
const A = { _: [] };
process.argv.slice(2).forEach((x, i, a) => {
  if (x.startsWith('--')) A[x.slice(2)] = a[i + 1] && !a[i + 1].startsWith('--') ? a[i + 1] : true;
  else if (!(i > 0 && a[i - 1].startsWith('--') && A[a[i - 1].slice(2)] === x)) A._.push(x);
});

function die(msg) { console.error('✗ ' + msg); process.exit(2); }
function manifest() { return JSON.parse(fs.readFileSync(path.join(REPO, 'addon/manifest.json'), 'utf8')); }
function readCreds() {
  if (!fs.existsSync(CRED)) die('鍵のファイルがありません: ' + CRED + '（利用者が置く）');
  const st = fs.statSync(CRED);
  if (st.mode & 0o077) console.warn('⚠ 鍵のファイルがほかの利用者からも読める設定です（chmod 600 をおすすめします）');
  const env = {};
  fs.readFileSync(CRED, 'utf8').split(/\r?\n/).forEach(l => { const m = /^\s*([A-Z_]+)\s*=\s*(.*?)\s*$/.exec(l); if (m) env[m[1]] = m[2]; });
  if (!env.WEB_EXT_API_KEY || !env.WEB_EXT_API_SECRET) die('鍵のファイルに WEB_EXT_API_KEY と WEB_EXT_API_SECRET の両方が要ります（中身は表示しません）');
  return { key: env.WEB_EXT_API_KEY, secret: env.WEB_EXT_API_SECRET };
}
function b64url(b) { return Buffer.from(b).toString('base64').replace(/=+$/, '').replace(/\+/g, '-').replace(/\//g, '_'); }
function jwt(c) {   // AMO の API 認証（HS256・有効 60秒）
  const now = Math.floor(Date.now() / 1000);
  const h = b64url(JSON.stringify({ alg: 'HS256', typ: 'JWT' }));
  const p = b64url(JSON.stringify({ iss: c.key, jti: crypto.randomBytes(16).toString('hex'), iat: now, exp: now + 60 }));
  return h + '.' + p + '.' + b64url(crypto.createHmac('sha256', c.secret).update(h + '.' + p).digest());
}
async function api(c, p) {
  const r = await fetch(API + p, { headers: { Authorization: 'JWT ' + jwt(c), Accept: 'application/json' } });
  let j = null; try { j = await r.json(); } catch (e) { }
  return { status: r.status, json: j };
}
function cmpVer(a, b) {   // 'x.y.z' の比較
  const x = String(a).split('.').map(Number), y = String(b).split('.').map(Number);
  for (let i = 0; i < Math.max(x.length, y.length); i++) { const d = (x[i] || 0) - (y[i] || 0); if (d) return d; }
  return 0;
}
function why(status) {
  return status === 401 ? '鍵が通りません（発行者と秘密鍵の取り違え・取り消し・この PC の時刻のずれ）'
    : status === 403 ? 'この鍵のアカウントでは見られません（このアドオンの作者ではない）'
    : status === 404 ? 'AMO にこのアドオン ID がありません（まだ提出していない・別のアカウント）'
    : 'HTTP ' + status;
}

/* 鍵が通るか・AMO の版を見る。戻り値は提出の前の確かめにも使う。 */
async function check(c, quiet) {
  const m = manifest(), guid = m.browser_specific_settings.gecko.id;
  const a = await api(c, 'addons/addon/' + encodeURIComponent(guid) + '/');
  if (!quiet) console.log('アドオン ID: ' + guid + ' / 手元の manifest.json: ' + m.version);
  if (a.status !== 200) { if (!quiet) console.log('✗ アドオンの情報: ' + why(a.status)); return { ok: false, status: a.status, local: m.version }; }
  const v = await api(c, 'addons/addon/' + encodeURIComponent(guid) + '/versions/?filter=all_with_unlisted&page_size=10');
  const list = (v.status === 200 && v.json && v.json.results) ? v.json.results : [];
  const info = {
    ok: true, status: 200, local: m.version, guid,
    addonStatus: a.json.status, defaultLocale: a.json.default_locale,
    listed: a.json.current_version ? a.json.current_version.version : null,
    versions: list.map(x => ({ version: x.version, channel: x.channel, file: x.file ? x.file.status : null }))
  };
  info.newest = info.versions.reduce((n, x) => (!n || cmpVer(x.version, n) > 0) ? x.version : n, null);
  if (!quiet) {
    console.log('⚪ 鍵は通りました。');
    console.log('アドオンの状態: ' + info.addonStatus + ' / 既定の言語: ' + info.defaultLocale + ' / 公開中の版（listed）: ' + (info.listed || 'なし'));
    console.log('AMO にある版（新しい順・最大10）:' + (v.status === 200 ? '' : ' ' + why(v.status)));
    info.versions.forEach(x => console.log('  ' + x.version + ' / ' + x.channel + ' / ' + x.file));
    console.log('手元の ' + m.version + ' は ' + (!info.newest ? 'AMO に版が無い' : cmpVer(m.version, info.newest) > 0 ? 'AMO の最新（' + info.newest + '）より新しい → 提出できる' : 'AMO の最新（' + info.newest + '）以下 → 提出できない（版数を上げる）'));
  }
  return info;
}

async function submit(c) {
  const channel = A.channel;
  if (channel !== 'listed' && channel !== 'unlisted') die('--channel listed か --channel unlisted を指定してください');
  const notes = typeof A.notes === 'string' ? A.notes.trim() : '';
  if (!notes) die('--notes "更新内容" を指定してください');
  const info = await check(c, true);
  if (!info.ok) die('提出の前の確かめ: ' + why(info.status));
  if (info.newest && cmpVer(info.local, info.newest) <= 0) die('手元の ' + info.local + ' は AMO の最新（' + info.newest + '）以下です。版数を上げてください');
  const webext = path.join(T, 'node_modules/.bin/web-ext');
  if (!fs.existsSync(webext)) die('web-ext がありません（tests/real/setup.sh で入れる）: ' + webext);
  // 🔴 web-ext は提出元のフォルダに .web-extension-id / .amo-upload-uuid を書く。addon/ を汚さないよう一時フォルダへ写す
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'amo-'));
  const src = path.join(tmp, 'addon');
  fs.cpSync(path.join(REPO, 'addon'), src, { recursive: true });
  const meta = path.join(tmp, 'meta.json');
  fs.writeFileSync(meta, JSON.stringify({ version: { release_notes: { [info.defaultLocale || 'ja']: notes } } }));
  const out = path.join(T, 'amo-artifacts');
  fs.mkdirSync(out, { recursive: true });
  const args = ['sign', '--source-dir', src, '--artifacts-dir', out, '--channel', channel, '--amo-metadata', meta];
  if (channel === 'listed') args.push('--approval-timeout', '0');   // 公開は審査を待たない（審査の状態は check で見る）
  console.log('提出します: ' + info.local + ' / ' + channel + ' / 更新内容の言語 ' + (info.defaultLocale || 'ja'));
  const code = await new Promise(ok => {
    const p = spawn(webext, args, { stdio: 'inherit', env: { ...process.env, WEB_EXT_API_KEY: c.key, WEB_EXT_API_SECRET: c.secret } });
    p.on('exit', ok);
  });
  fs.rmSync(tmp, { recursive: true, force: true });
  if (code !== 0) die('web-ext sign が失敗しました（終了コード ' + code + '）');
  console.log('⚪ 提出しました。いまの AMO の版:');
  await check(c, false);
  // 署名済みファイルの場所（利用者はこのリンクを AMO にログインした Floorp で開いて入れる）
  const v = await api(c, 'addons/addon/' + encodeURIComponent(info.guid) + '/versions/v' + info.local + '/');
  if (v.status === 200 && v.json) console.log('この版: ' + v.json.version + ' / ' + v.json.channel + ' / 署名 ' + (v.json.file ? v.json.file.status : '?') + ' / ファイル ' + (v.json.file ? v.json.file.url : '?'));
  else console.log('この版の情報: ' + why(v.status));
}

(async () => {
  const cmd = A._[0];
  if (cmd !== 'check' && cmd !== 'submit') die('使い方: node tools/amo.js check | submit --channel listed|unlisted --notes "更新内容"');
  const c = readCreds();
  if (cmd === 'check') { const r = await check(c, false); process.exit(r.ok ? 0 : 2); }
  await submit(c);
})().catch(e => die(e.message));
