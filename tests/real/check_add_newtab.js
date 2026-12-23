// ★v2.21.0: YouTube 側の ➕ を押したとき、同時視聴ツールが開いていなければ新しいタブを「後ろで」開き、
// 準備ができてから動画を送ることを、本物の Floorp ＋アドオン＋YouTube で確かめる。
// ツールを開いていない状態から始めるので、ツールの中で動く debug_suite.js では作れない。判定はこのスクリプトが行う。
// タブの一覧と選ばれているタブは、ブラウザ本体の側（chrome の文脈・gBrowser.tabs）から読む。
//
// 使い方: node tests/real/check_add_newtab.js [--local | --url <ツールのページ>] [--addon <dir>] [--out <dir>]
//   --local : 手元の index.html を 127.0.0.1 で配り、一度開いてアドオンに URL を覚えさせてから始める（公開する前の版）
//   --url   : そのページを一度開いて覚えさせる（壊した版の測定用）
//   どちらも無し: 公開版（アドオンの既定の URL）を開くはず
//   --addon : 読み込むアドオンのフォルダ（修正前・壊した版の測定用。既定はリポジトリの addon/）
// 🔴 関連動画の ID・題名は記録しない。投稿はしない。
const { start, tempProfile, firefox, REPO, T } = require('./floorp');
const fs = require('fs'), path = require('path');
const req = require('module').createRequire(path.join(T, 'package.json'));
const { By } = req('selenium-webdriver');
const A = {}; process.argv.slice(2).forEach((x, i, a) => { if (x.startsWith('--')) A[x.slice(2)] = a[i + 1] && !a[i + 1].startsWith('--') ? a[i + 1] : true; });
const OUT = path.resolve(A.out || path.join(T, 'out', 'add_newtab_' + new Date().toISOString().replace(/[:.]/g, '-'))); fs.mkdirSync(OUT, { recursive: true });
const VID = 'cy1VIGFMR-4';
const TOOL_URL_DEFAULT = 'https://syanao-coder.github.io/.github.io/';
const BTN = '.sync-watch-btn-group .sync-send-to-controller-btn';                     // 再生ページの ➕
const REL = '.sync-btn-group:not(.sync-watch-btn-group) .sync-send-to-controller-btn';  // 関連動画の ➕（最初の1つ）
const NAME = 'check_add_newtab ★➕ でツールが開いていなければ新しいタブを後ろで開き、準備ができてから送る';

const lines = [], results = [], pcs = [];
function log(s) { lines.push(s); console.log(s); }
function expect(name, actual, expected) {
  const ok = String(actual) === String(expected); results.push(ok);
  log('  ' + (ok ? '[⚪]' : '[❌]') + ' ' + name + ' … 実測=' + actual + ' / 期待=' + expected); return ok;
}
function pc(name, ok, val) { pcs.push(!!ok); log('  [PC ' + (ok ? '⚪' : '❌') + '] ' + name + ' … ' + (ok ? (val === undefined ? 'ok' : val) : 'false')); return !!ok; }
function note(name, v) { log('  [観測] ' + name + ' … ' + v); }
const sleep = ms => new Promise(r => setTimeout(r, ms));
async function until(fn, ms, iv = 200) {
  const t0 = Date.now(); let v = null;
  while (Date.now() - t0 < ms) { try { v = await fn(); } catch (e) { v = null; } if (v) return { ok: true, v, ms: Date.now() - t0 }; await sleep(iv); }
  return { ok: false, v, ms: Date.now() - t0 };
}
function hostPath(u) { try { const x = new URL(u); return x.origin + x.pathname; } catch (e) { return String(u); } }
function kind(u) { return /^https:\/\/www\.youtube\.com\//.test(u) ? 'YouTube' : (/^about:/.test(u) ? u : hostPath(u)); }

function serve() {   // run_real.js の --local と同じ（index.html と debug_suite.js だけ）
  return new Promise(ok => { const sv = require('http').createServer((q, a) => {
    const f = path.join(REPO, path.normalize(decodeURIComponent(q.url.split('?')[0])).replace(/\/$/, '/index.html'));
    if (!/^(index\.html|debug_suite\.js)$/.test(path.relative(REPO, f))) { a.writeHead(404); return a.end(); }
    a.writeHead(200, { 'Content-Type': f.endsWith('.js') ? 'text/javascript; charset=utf-8' : 'text/html; charset=utf-8', 'Cache-Control': 'no-store' }); a.end(fs.readFileSync(f));
  }); sv.unref(); sv.listen(0, '127.0.0.1', () => ok(`http://127.0.0.1:${sv.address().port}/`)); });
}

(async () => {
  let toolUrl = A.url || null;
  if (A.local) toolUrl = await serve();
  const s = await start({ profile: tempProfile(), addon: A.addon ? path.resolve(A.addon) : path.join(REPO, 'addon') });
  const d = s.d; const { Context } = firefox;
  async function chromeEval(code) { await d.setContext(Context.CHROME); try { return await d.executeScript(code); } finally { await d.setContext(Context.CONTENT); } }
  const tabs = () => chromeEval('return gBrowser.tabs.map(t => ({ url: t.linkedBrowser.currentURI.spec, selected: t.selected }))');
  const inPage = code => d.executeScript('return window.eval(arguments[0])', code);
  const label = sel => d.executeScript('var b = document.querySelector(arguments[0]); return b ? b.innerText : ""', sel);
  const answered = t => /^[✓⚠✗]/.test(t || '');
  const ytHandle = await d.getWindowHandle();
  log('=== ' + NAME + ' 開始 ===');
  log('  [条件] アドオン = ' + (A.addon ? path.resolve(A.addon) : 'リポジトリの addon/') + ' / ツール = ' + (toolUrl ? toolUrl + '（一度開いて覚えさせる）' : '公開版（既定）'));
  try {
    const ver = await d.executeScript('return 1').then(() => chromeEval('return Services.appinfo.name + " " + Services.appinfo.version'));
    note('ブラウザ', ver);
    // 0. ツールの URL を覚えさせる
    let expectUrl = TOOL_URL_DEFAULT;
    if (toolUrl) {
      await d.get(toolUrl);
      const r = await until(() => inPage("document.documentElement.dataset.syncControllerReady === '1' && addonVersion"), 20000);
      pc('ツールを一度開き、合図が出てアドオンが名乗った（アドオンが URL を覚える）', r.ok, r.ok ? ('アドオン v' + r.v + ' / ' + r.ms + 'ms') : undefined);
      expectUrl = hostPath(toolUrl);
      await sleep(800);
    }
    // 1. YouTube の再生ページ（同じタブ。ツールのタブは無くなる）
    await d.get('https://www.youtube.com/watch?v=' + VID);
    const b = await until(async () => (await d.findElements(By.css(BTN))).length > 0, 30000, 500);
    pc('YouTube の再生ページに ➕ がある', b.ok, b.ok ? (b.ms + 'ms') : undefined);
    const t0 = await tabs();
    pc('始める前のタブは YouTube の1枚だけ', t0.length === 1 && kind(t0[0].url) === 'YouTube', t0.map(x => kind(x.url)).join(', '));
    if (!b.ok) throw new Error('➕ が無い');

    // 2. ➕（ツールが無い）
    const T0 = Date.now();
    await d.executeScript('document.querySelector(arguments[0]).click()', BTN);
    const r1 = await until(async () => /ツール起動中/.test(await label(BTN)), 2000, 50);
    expect('➕ → 2秒以内にボタンが「⏳ ツール起動中」', r1.ok ? '出た' : ('出ない（' + await label(BTN) + '）'), '出た');
    try { fs.writeFileSync(path.join(OUT, 'opening_watch.png'), await d.takeScreenshot(), 'base64'); } catch (e) { }   // 開いている最中のボタン（字が収まるか）
    const r2 = await until(async () => { const t = await tabs(); return t.length >= 2 ? t : null; }, 10000);
    expect('10秒以内に新しいタブが開く（1枚）', r2.ok ? (r2.v.length - 1) + '枚' : '開かない', '1枚');
    if (r2.ok) {
      const sel = r2.v.find(x => x.selected);
      expect('🔴 選ばれているタブは YouTube のまま（後ろで開いた）', sel ? kind(sel.url) : '(無し)', 'YouTube');
      const r2b = await until(async () => { const x = (await tabs()).find(y => kind(y.url) !== 'YouTube' && !/^about:/.test(y.url)); return x ? x.url : null; }, 10000);
      expect('新しいタブの URL がツールの URL', r2b.ok ? hostPath(r2b.v) : '(読めない)', expectUrl);
    }
    const r3 = await until(async () => { const t = await label(BTN); return answered(t) ? t : null; }, 15000, 100);
    note('➕ からツールの答えまで', r3.ok ? ((Date.now() - T0) + 'ms') : '15秒で答えなし');
    expect('🔴 15秒以内にボタンが「✓ 枠1へ送信」（合図を待って送った）', r3.ok ? r3.v : ('答えなし（' + await label(BTN) + '）'), '✓ 枠1へ送信');
    if (!r3.ok) {   // 合図が来ないツール（古い版）でも、アドオンの逃げ道（25秒）で届くかを記録する（判定には数えない）
      const r3b = await until(async () => { const t = await label(BTN); return answered(t) ? t : null; }, 30000, 200);
      note('15秒で答えが無かったあと（アドオンの 25秒の逃げ道）', r3b.ok ? (r3b.v + '（➕ から ' + (Date.now() - T0) + 'ms）') : '40秒を過ぎても答えなし');
    }
    note('選ばれているタブ（答えのあと）', (await tabs()).map(x => kind(x.url) + (x.selected ? '（選択）' : '')).join(', '));
    const toolHandle = (await d.getAllWindowHandles()).find(h => h !== ytHandle);
    if (toolHandle) {
      await d.switchTo().window(toolHandle);   // 🔴 これでツールのタブが選ばれる。後ろで開いたかの判定はこの前に済ませた
      const keys = await until(() => inPage("JSON.stringify(activeCardIds.map(function (c) { return cardVideoKeys[c] || null; }))"), 5000);
      expect('ツールのタブの枠1に ' + VID, keys.ok ? JSON.parse(keys.v)[0] : '(読めない)', VID);
      note('ツールのタブの版数（本体 / アドオン）', await inPage("APP_VERSION + ' / ' + addonVersion"));
      await d.switchTo().window(ytHandle);
    } else expect('ツールのタブの枠1に ' + VID, '(タブが無い)', VID);

    // 3. ツールが開いているときの ➕（今までの経路・同じ動画）
    await until(async () => (await label(BTN)) === '➕ 送信', 8000);
    await d.executeScript('document.querySelector(arguments[0]).click()', BTN);
    const r4 = await until(async () => { const t = await label(BTN); return answered(t) ? t : null; }, 10000, 100);
    expect('ツールが開いているときの ➕ → 「⚠ 枠1に追加済み」（今までの経路）', r4.ok ? r4.v : ('答えなし（' + await label(BTN) + '）'), '⚠ 枠1に追加済み');
    expect('  タブは増えない', (await tabs()).length, 2);

    // 4. ツールのタブを閉じ（保存URLは消す）、再生ページと関連動画の ➕ を続けて押す
    if (toolHandle) {
      await d.switchTo().window(toolHandle);
      await d.executeScript("Object.keys(localStorage).filter(function (k) { return /^sync_url_/.test(k); }).forEach(function (k) { localStorage.removeItem(k); })");
      await d.close();
      await d.switchTo().window(ytHandle);
    }
    await until(async () => (await tabs()).length === 1, 5000);
    await until(async () => (await label(BTN)) === '➕ 送信', 8000);
    const rel = await until(async () => (await d.findElements(By.css(REL))).length > 0, 20000, 500);
    pc('関連動画の ➕ がある', rel.ok);
    pc('ツールのタブを閉じて YouTube の1枚に戻った', (await tabs()).length === 1);
    if (rel.ok) {
      await d.executeScript('document.querySelector(arguments[0]).click(); document.querySelector(arguments[1]).click();', BTN, REL);
      await until(async () => /ツール起動中/.test(await label(REL)), 2000, 50);
      try {
        await d.executeScript('document.querySelector(arguments[0]).scrollIntoView({ block: "center" })', REL);
        fs.writeFileSync(path.join(OUT, 'opening_related.png'), await d.takeScreenshot(), 'base64');
      } catch (e) { }
      const r5 = await until(async () => { const a = await label(BTN), c = await label(REL); return (answered(a) && answered(c)) ? [a, c] : null; }, 20000, 100);
      const t5 = await tabs();
      expect('🔴 閉じたあと2つ続けて ➕ → 新しいタブは1枚', (t5.length - 1) + '枚', '1枚');
      expect('  どちらもツールが答える（再生ページ・関連動画の順）', r5.ok ? r5.v.join(' / ') : ('答えなし（' + await label(BTN) + ' / ' + await label(REL) + '）'), '✓ 枠1へ送信 / ✓ 枠2へ送信');
      const sel5 = t5.find(x => x.selected);
      expect('  選ばれているタブは YouTube のまま', sel5 ? kind(sel5.url) : '(無し)', 'YouTube');
    }
  } catch (e) {
    log('  [中断] ' + e.message);
  } finally {
    try { await d.switchTo().window(ytHandle); fs.writeFileSync(path.join(OUT, 'check_add_newtab.png'), await d.takeScreenshot(), 'base64'); } catch (e) { }
    const nOk = results.filter(Boolean).length, pOk = pcs.filter(Boolean).length;
    const verdict = (pOk < pcs.length) ? '判定不能（positive control が不成立）' : (nOk === results.length && results.length ? '合格' : '不合格');
    log('--- ' + NAME + ' : ' + verdict + '（判定 ' + nOk + '/' + results.length + ' / PC ' + pOk + '/' + pcs.length + '） ---');
    fs.writeFileSync(path.join(OUT, 'check_add_newtab.log'), lines.join('\n') + '\n');
    fs.writeFileSync(path.join(OUT, 'check_add_newtab.md'), '```\n' + lines.join('\n') + '\n```\n');
    await s.stop();
    process.exit(verdict === '合格' ? 0 : 2);
  }
})();
