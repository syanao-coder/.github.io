// 本物の Floorp ＋アドオンを、利用者の画面とは別の仮想画面（Xvfb）と仮想の音声出力の上で動かす共通部品。
// T = 道具の置き場所（リポジトリの外。setup.sh が作る）。環境変数 SYNC_TOOLS で変えられる
const { spawn } = require('child_process');
const fs = require('fs'), os = require('os'), path = require('path');
const T = process.env.SYNC_TOOLS || path.join(os.homedir(), 'work/syanao-github-io-tools');
const REPO = path.join(__dirname, '..', '..');
const req = require('module').createRequire(path.join(T, 'package.json'));
const { Builder } = req('selenium-webdriver');
const firefox = req('selenium-webdriver/firefox');
// ひな形（AdGuard 入り）を複製した一時プロファイル。終わったら消す
function tempProfile() {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'syncreal-'));
  process.on('exit', () => fs.rmSync(tmp, { recursive: true, force: true }));
  fs.cpSync(path.join(T, 'profile-base'), tmp, { recursive: true });
  return tmp;
}
async function startX(w, h) {
  // -displayfd: 空いている番号を Xvfb 自身に選ばせる（利用者の :1 とぶつからない）
  const p = spawn(path.join(T, 'xvfb/usr/bin/Xvfb'), ['-displayfd', '3', '-screen', '0', `${w}x${h}x24`, '-nolisten', 'tcp'], { stdio: ['ignore', 'ignore', 'pipe', 'pipe'] });
  let err = ''; p.stderr.on('data', d => err += d);
  const n = await new Promise((ok, ng) => { let s = ''; p.stdio[3].on('data', d => { s += d; if (s.includes('\n')) ok(s.trim()); }); p.on('exit', c => ng(new Error('Xvfb 終了 ' + c + ' ' + err))); });
  return { display: ':' + n, stop: () => p.kill() };
}
async function startPulse() {   // 音声の出力先が無いと AudioContext が running にならず、音量メーターを測れない
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'syncpulse-'));
  const p = spawn(path.join(__dirname, 'pulse.sh'), [T, dir], { stdio: 'ignore' });
  for (let i = 0; i < 50 && !fs.existsSync(path.join(dir, 'native')); i++) await new Promise(r => setTimeout(r, 100));
  if (!fs.existsSync(path.join(dir, 'native'))) { p.kill(); fs.rmSync(dir, { recursive: true, force: true }); throw new Error('仮想の音声出力が立たない'); }
  return { server: 'unix:' + path.join(dir, 'native'), stop: () => { p.kill(); fs.rmSync(dir, { recursive: true, force: true }); } };
}
// 既定の大きさは、ページの表示領域が 1424×939（利用者の Floorp での過去の実測と同じ）になる値
async function start({ profile, addon = path.join(REPO, 'addon'), w = 1466, h = 1024 } = {}) {
  fs.mkdirSync(profile, { recursive: true, mode: 0o700 });
  const x = await startX(w, h); let pa; try { pa = await startPulse(); } catch (e) { x.stop(); throw e; }
  const o = new firefox.Options().setBinary(path.join(T, 'floorp/floorp/floorp'));
  o.addArguments('-profile', profile, '--width=' + w, '--height=' + h);
  o.setPreference('media.autoplay.default', 0);          // 音ありの自動再生を許す（人の操作の代わり）
  o.setPreference('browser.shell.checkDefaultBrowser', false);
  o.setPreference('app.update.enabled', false);
  o.setPreference('browser.startup.homepage_override.mstone', 'ignore');   // 更新のお知らせのタブを開かない
  const env = { ...process.env, DISPLAY: x.display, MOZ_ENABLE_WAYLAND: '0', PULSE_SERVER: pa.server,
    LD_LIBRARY_PATH: path.join(T, 'av/usr/lib/x86_64-linux-gnu') };  // H.264（libavcodec）。無いとライブが「エラーコード: 5」で再生できない
  // --allow-system-access: 盾（強化型トラッキング防止）の状態をブラウザ自身から読むために要る
  const svc = new firefox.ServiceBuilder(path.join(T, 'gecko/geckodriver')).setEnvironment(env).addArguments('--allow-system-access');
  o.setAlertBehavior('ignore');                           // ダイアログは run_real.js が内容を見て答える
  let d;
  try { d = await new Builder().forBrowser('firefox').setFirefoxOptions(o).setFirefoxService(svc).build(); }
  catch (e) { x.stop(); pa.stop(); throw e; }
  if (addon) await d.installAddon(addon, true);           // about:debugging の一時読み込みと同じ
  return { d, stop: async () => { try { await d.quit(); } finally { x.stop(); pa.stop(); } } };
}
module.exports = { start, tempProfile, firefox, REPO, T };
