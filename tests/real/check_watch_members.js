// ★v2.22.0: メン限の本番の道。メインアカウント（利用者の申し出・ログイン済みのプロファイル）で、
// 指定の動画を普通に「読み込む」→ 埋め込みが断る → 自動で視聴ページの枠へ切り替わる → ▶ で再生・止める・シーク、
// 読み直すと（覚えていて）最初から視聴ページの枠で開く、を本物の Floorp ＋アドオン＋YouTube で確かめる。
// メン限の動画は自動操作で選べず（アカウントごとに違う）、debug_suite.js の判定にできないので、判定はこのスクリプトが行う。
//
// 使い方: SYNC_PROFILE=<ログイン済みのプロファイル> node tests/real/check_watch_members.js --vid <動画ID> [--local | --url <ツールのページ>] [--addon <dir>] [--out <dir>]
//   --local : 手元の index.html を 127.0.0.1 で配る（公開する前の版）。既定は公開版
//   --addon : 読み込むアドオンのフォルダ（既定はリポジトリの addon/）
// 盾（強化型トラッキング防止）はツールのページだけオフにする（ログインを枠へ届けるため・利用者と同じ）。終わると戻す。
// 🔴 動画の ID・題名・チャンネル名・YouTube の説明の文は記録しない（「指定の動画」と書く）。画面はリポジトリの外（--out）に残す。
// 🔴 ログインが要るので、同時に1本まで。
const { start, firefox, REPO, T } = require('./floorp');
const fs = require('fs'), path = require('path');
const A = {}; process.argv.slice(2).forEach((x, i, a) => { if (x.startsWith('--')) A[x.slice(2)] = a[i + 1] && !a[i + 1].startsWith('--') ? a[i + 1] : true; });
const OUT = path.resolve(A.out || path.join(T, 'out', 'watch_members_' + new Date().toISOString().replace(/[:.]/g, '-'))); fs.mkdirSync(OUT, { recursive: true });
const VID = String(A.vid || '');
const NAME = 'check_watch_members ★メン限の動画が埋め込みで断られたら、自動で視聴ページの枠に切り替えて再生する（本番の道）';
if (!/^[A-Za-z0-9_-]{11}$/.test(VID)) { console.error('--vid <動画ID（11文字）> を渡してください'); process.exit(2); }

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
function serve() {   // run_real.js の --local と同じ（index.html と debug_suite.js だけ）
  return new Promise(ok => { const sv = require('http').createServer((q, a) => {
    const f = path.join(REPO, path.normalize(decodeURIComponent(q.url.split('?')[0])).replace(/\/$/, '/index.html'));
    if (!/^(index\.html|debug_suite\.js)$/.test(path.relative(REPO, f))) { a.writeHead(404); return a.end(); }
    a.writeHead(200, { 'Content-Type': f.endsWith('.js') ? 'text/javascript; charset=utf-8' : 'text/html; charset=utf-8', 'Cache-Control': 'no-store' }); a.end(fs.readFileSync(f));
  }); sv.unref(); sv.listen(0, '127.0.0.1', () => ok(`http://127.0.0.1:${sv.address().port}/`)); });
}

(async () => {
  const toolUrl = A.local ? await serve() : (A.url || 'https://syanao-coder.github.io/.github.io/');
  const s = await start({ profile: path.join(T, process.env.SYNC_PROFILE || 'profile'), addon: A.addon ? path.resolve(A.addon) : path.join(REPO, 'addon') });
  const d = s.d; const { Context } = firefox;
  const chrome = async (code, ...a) => { await d.setContext(Context.CHROME); try { return await d.executeScript(code, ...a); } finally { await d.setContext(Context.CONTENT); } };
  const inPage = code => d.executeScript('return window.eval(arguments[0])', code);
  const shot = async name => { try { fs.writeFileSync(path.join(OUT, name + '.png'), Buffer.from(await d.takeScreenshot(), 'base64')); } catch (e) { } };
  let shieldChanged = false;
  log('=== ' + NAME + ' 開始 ===');
  log('ツール: ' + (A.local ? '手元の版（127.0.0.1）' : toolUrl) + ' / プロファイル: ' + (process.env.SYNC_PROFILE || 'profile') + ' / 出力: ' + OUT);
  try {
    await d.get(toolUrl); await sleep(5000);
    await chrome('ContentBlockingAllowList.add(gBrowser.selectedBrowser)'); shieldChanged = true;
    // 前の枠と「視聴ページで再生できた動画」を消してから始める（埋め込みから自動で切り替わる道を通すため）
    await inPage('Object.keys(localStorage).filter(function(k){return k.indexOf("sync_url_")===0}).forEach(function(k){localStorage.removeItem(k)});localStorage.removeItem("sync_watch_ids");1');
    await d.navigate().refresh(); await sleep(6000);
    log('バッジ: ' + await d.executeScript("return document.getElementById('versionBadge').textContent"));
    const sh = await chrome('return ContentBlockingAllowList.includes(gBrowser.selectedBrowser) ? "off" : "on"');
    pc('盾がツールのページだけオフ（ログインを枠へ届ける）', sh === 'off', sh);
    const av = await inPage('typeof addonVersion==="undefined"?null:addonVersion');
    pc('アドオンが 2.20.0 以上', await inPage('typeof versionAtLeast==="function"&&!!addonVersion&&versionAtLeast(addonVersion,WATCH_ADDON_MIN)'), av);
    pc('このページの開き方で視聴ページに切り替えられる', await inPage('typeof canOpenWatchFrame==="function"&&canOpenWatchFrame()'));
    if (pcs.some(x => !x)) throw new Error('前提が成り立たない');
    const card = await inPage('activeCardIds[0]');

    // ① 普通に読み込む → 自動で視聴ページへ
    await inPage(`document.getElementById('urlInput_${card}').value='https://www.youtube.com/watch?v=${VID}';document.querySelector('#${card} .placeholder-actions button.primary').click();1`);
    const t0 = Date.now();
    const w1 = await until(() => inPage(`(function(){var p=ytPlayers['${card}'];return (p&&p.isWatchFrame&&playerReadyDone['${card}'])?1:null})()`), 45000);
    expect('🔴 埋め込みが断り、自動で視聴ページの枠に切り替わって準備ができた（45秒以内）', w1.ok ? 'ok' : await inPage(`(function(){var p=ytPlayers['${card}'];if(!p)return 'プレーヤー無し';if(!p.isWatchFrame)return '埋め込みのまま（状態 '+p.getPlayerState()+' / onError '+playerErrorCode['${card}']+'）';return '視聴ページ・準備まだ（報告 '+p.watch.reports+' 回 / '+p.watch.playability+'）'})()`), 'ok');
    if (!w1.ok) { await shot('1_switch_fail'); throw new Error('切り替わらない'); }
    note('読み込むから準備まで', (Date.now() - t0) + 'ms / 切り替えの記録 ' + await inPage('JSON.stringify(watchSwitchLog.map(function(x){return x.why}))'));
    expect('切り替えのきっかけは埋め込みの onError 150 か 101', await inPage('(function(){var x=watchSwitchLog[watchSwitchLog.length-1];return x&&(x.code===150||x.code===101)?"ok":JSON.stringify(x&&x.code)})()'), 'ok');
    const W = () => inPage(`(function(){var p=ytPlayers['${card}'];return JSON.stringify({s:p.getPlayerState(),t:Math.round(p.getCurrentTime()*100)/100,pl:p.watch.playability,fill:p.watch.fill,sw:p.watch.swBlocked,rate:p.watch.rate,ad:p.watch.ad})})()`).then(JSON.parse);
    let w = await W();
    expect('視聴ページの playabilityStatus が OK（メンバーとして見られる）', w.pl, 'OK');
    expect('題名の頭に「[視聴ページ] 」', await inPage(`document.getElementById('title_${card}').innerText.indexOf(WATCH_TITLE_PREFIX)===0`), true);
    expect('プレーヤーが枠いっぱい', w.fill, true);
    expect('枠の中の視聴ページにサービスワーカーを登録させていない', w.sw, true);
    await sleep(3000); w = await W();
    expect('🔴 ▶ を押す前は再生しない', (w.s !== 1 && w.t < 1) ? '再生しない' : ('状態 ' + w.s + ' / ' + w.t + '秒'), '再生しない');

    // ② ▶・⏸・シーク
    await inPage("document.getElementById('playPauseBtn').click();1");
    const w2 = await until(async () => { const x = await W(); return (x.s === 1 && x.t > 1 && !x.ad) ? x : null; }, 40000);   // 広告があれば終わるまで待つ
    expect('🔴 ▶ で再生する（状態 1・位置が進む）', w2.ok ? 'ok' : JSON.stringify(await W()), 'ok');
    if (w2.ok) {
      const a = (await W()).t; await sleep(3000); const b = (await W()).t;
      expect('3秒で 2〜4秒進む', (b - a >= 2 && b - a <= 4) ? 'ok' : ((Math.round((b - a) * 100) / 100) + '秒'), 'ok');
      await shot('2_playing');
      await inPage("document.getElementById('playPauseBtn').click();1");
      const w3 = await until(async () => (await W()).s === 2 ? 1 : null, 5000, 100);
      expect('⏸ で止まる（状態 2）', w3.ok ? 2 : (await W()).s, 2);
      await inPage('seekAllTo(20);1'); await sleep(2500);
      const t20 = (await W()).t;
      expect('全枠のシーク 20秒が届く（±1.5秒）', Math.abs(t20 - 20) <= 1.5 ? 'ok' : (t20 + '秒'), 'ok');
    }

    // ③ 読み直すと、覚えていて最初から視聴ページの枠
    await d.navigate().refresh(); await sleep(3000);
    const w4 = await until(() => inPage(`(function(){var p=ytPlayers['${card}'];return (p&&playerReadyDone['${card}'])?(p.isWatchFrame?'watch':'embed'):null})()`), 40000);
    expect('🔴 ページを読み直すと、埋め込みを試さず視聴ページの枠で開く', w4.ok ? w4.v : '準備ができない', 'watch');
    expect('  切り替えは起きていない（覚えている）', await inPage('watchSwitchLog.length'), 0);
    if (w4.ok && w4.v === 'watch') {
      await inPage("document.getElementById('playPauseBtn').click();1");
      const w5 = await until(async () => { const x = await W(); return (x.s === 1 && x.t > 1 && !x.ad) ? 1 : null; }, 40000);
      expect('▶ で再生する（状態 1）', w5.ok ? 'ok' : JSON.stringify(await W()), 'ok');
      await shot('3_reloaded');
      await inPage("if(isPlayingRequest)document.getElementById('playPauseBtn').click();1");
    }
  } catch (e) {
    log('  [中断] ' + e.message);
  } finally {
    if (shieldChanged) await chrome('ContentBlockingAllowList.remove(gBrowser.selectedBrowser)').catch(() => { });
    await s.stop();
  }
  const verdict = pcs.some(x => !x) ? '判定不能（positive control が不成立）' : (results.length && results.every(Boolean) ? '合格' : '不合格');
  log('--- ' + NAME + ' : ' + verdict + '（判定 ' + results.filter(Boolean).length + '/' + results.length + ' / PC ' + pcs.filter(Boolean).length + '/' + pcs.length + '） ---');
  fs.writeFileSync(path.join(OUT, 'check_watch_members.log'), lines.join('\n') + '\n');
  process.exit(verdict === '合格' ? 0 : 2);
})().catch(e => { console.error('✗', e.message); process.exit(2); });
