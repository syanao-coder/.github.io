// 本物の Floorp＋アドオン＋YouTube で debug_suite の判定を流す。
// 使い方: node tests/real/run_real.js --ids D-W1,D-W3 [--all] [--play <動画ID> [--at <秒>]] [--live <動画ID>] [--tabpolicy close] [--history] [--local | --url <ページ>] [--login | --profile <dir>] [--shield off] [--addon <dir>] [--trace] [--out <dir>] [--limit <1本の秒数>]
// 🔴 投稿する判定は無い（鉄則 #54）。ライブの ID は配信中のものを都度渡す。
const { start, tempProfile, firefox, REPO, T } = require('./floorp'); const fs = require('fs'), path = require('path');
const A = {}; process.argv.slice(2).forEach((x, i, a) => { if (x.startsWith('--')) A[x.slice(2)] = a[i + 1] && !a[i + 1].startsWith('--') ? a[i + 1] : true; });
let URL0 = A.url || 'https://syanao-coder.github.io/.github.io/?debug=1';
const OUT = path.resolve(A.out || path.join(T, 'out', new Date().toISOString().replace(/[:.]/g, '-'))); fs.mkdirSync(OUT, { recursive: true });
const LIMIT = Number(A.limit || 240) * 1000;
// --local: 公開する前の手元の index.html / debug_suite.js を 127.0.0.1 で配って測る（https が前提の D-P・メンバー限定は測れない）
function serve() {
  return new Promise(ok => { const sv = require('http').createServer((q, a) => {
    const f = path.join(REPO, path.normalize(decodeURIComponent(q.url.split('?')[0])).replace(/\/$/, '/index.html'));
    if (!/^(index\.html|debug_suite\.js)$/.test(path.relative(REPO, f))) { a.writeHead(404); return a.end(); }
    a.writeHead(200, { 'Content-Type': f.endsWith('.js') ? 'text/javascript; charset=utf-8' : 'text/html; charset=utf-8', 'Cache-Control': 'no-store' }); a.end(fs.readFileSync(f));
  }); sv.unref(); sv.listen(0, '127.0.0.1', () => ok(`http://127.0.0.1:${sv.address().port}/?debug=1`)); });
}
(async () => {
  if (A.local) URL0 = await serve();
  // 既定は毎回まっさらな一時プロファイル（終わったら消す）。--login のときだけログイン済みの ./profile を使う（同時に1本まで）
  // --addon <dir>: 別のアドオンを読み込む（positive control で修正前の版や壊した版を測る。既定は addon/）
  const s = await start({ profile: A.login ? path.join(T, 'profile') : A.profile ? path.resolve(A.profile) : tempProfile(), ...(A.addon ? { addon: path.resolve(A.addon) } : {}) }); const d = s.d; let bad = 0;
  const { Context } = firefox;
  const inPage = code => d.executeScript('return window.eval(arguments[0])', code);
  async function shield() {       // サイト単位でオフなら off、そうでなければ on
    await d.setContext(Context.CHROME);
    try { return await d.executeScript('return ContentBlockingAllowList.includes(gBrowser.selectedBrowser) ? "off" : "on"'); } finally { await d.setContext(Context.CONTENT); }
  }
  // --shield off: このページだけ盾をオフにする（盾のアイコンから「保護を無効にする」を選ぶのと同じ）。終わったら戻す
  async function setShield(off) {
    await d.setContext(Context.CHROME);
    try { await d.executeScript('ContentBlockingAllowList[arguments[0] ? "add" : "remove"](gBrowser.selectedBrowser)', off); } finally { await d.setContext(Context.CONTENT); }
  }
  let SHIELD = 'on';
  async function dialogs() {      // 開いていれば答える
    let al; try { al = await d.switchTo().alert(); } catch (e) { return false; }
    const t = await al.getText();
    if (/強化型トラッキング防止/.test(t)) { await al.sendKeys(SHIELD); console.log('  [ダイアログ] 盾 =', SHIELD); }
    else if (/動画ID（11文字）/.test(t)) { if (A.live) await al.sendKeys(A.live); console.log('  [ダイアログ] ライブ =', A.live || '(なし)'); }
    else console.log('  [ダイアログ]', t.split('\n')[0]);
    await al.accept(); return true;
  }
  const log = async () => { try { return await d.executeScript("const l=document.getElementById('debugLog');return l?(l.value||l.textContent):''"); } catch (e) { await dialogs(); return ''; } };
  const press = async label => { try { await d.executeScript("const b=[...document.querySelectorAll('#debugMenu button')].find(x=>x.textContent.trim()===arguments[0]||(arguments[1]&&x.textContent.trim().startsWith(arguments[0])));if(!b)throw new Error('ボタンが無い: '+arguments[0]);b.click()", label, label.startsWith('🎯')); } catch (e) { if (!(await dialogs())) throw e; } };
  // --trace: 各 YouTube 枠の「状態/位置」の移り変わりを出す（-1 未開始・1 再生中・2 一時停止・3 読み込み中）
  let last = ''; const trace = () => inPage("Object.keys(ytPlayers).map(function(i){try{return i+'='+ytPlayers[i].getPlayerState()+'/'+Math.round(ytPlayers[i].getCurrentTime())}catch(e){return i+'=?'}}).join(' ')").catch(() => '');
  async function until(re, ms) { const t0 = Date.now(); while (Date.now() - t0 < ms) { await dialogs(); if (A.trace) { const x = await trace(); if (x !== last) console.log(`  [推移 ${Math.round((Date.now() - t0) / 100) / 10}秒]`, last = x); } const l = await log(); if (re.test(l)) return l; await d.sleep(500); } return null; }
  async function report(name) {
    await d.executeScript("window.eval('navigator.clipboard.writeText=function(t){window.__md=t;return Promise.resolve()}');");
    await press('📋 報告書用にコピー'); await d.sleep(300); await dialogs();
    const md = await inPage('window.__md||""'); fs.writeFileSync(path.join(OUT, name + '.md'), md);
  }
  try {
    await d.get(URL0); await d.sleep(5500);
    if (A.shield === 'off') { await setShield(true); await d.navigate().refresh(); await d.sleep(5500); }
    SHIELD = await shield();
    console.log('バッジ:', await d.executeScript("return document.getElementById('versionBadge').textContent"), '/ 盾:', SHIELD, '/ 出力:', OUT);
    if (A.history) {    // 「最近使った動画」が入った状態（普段使いと同じ）。空だと枠の中身が低く、D-Y8 の PC の余裕が 4px しか無い
      await inPage(`(function(){var ids=['zuuZyNH0F1Y','d3bgw8r84mA','VD8GJ4IYvQY','J-TXiDsIdv0','cy1VIGFMR-4','NshKf1Pw9nA','q176a2krHbg','3rOrpwf4OMo'];
        localStorage.setItem('sync_video_history',JSON.stringify(ids.map(function(v,i){return{title:'履歴の見本 '+(i+1),url:'https://www.youtube.com/watch?v='+v,thumbnail:'https://img.youtube.com/vi/'+v+'/mqdefault.jpg',isLocal:false,timestamp:Date.now()-i*60000}})))})()`);
      await d.navigate().refresh(); await d.sleep(5500);
    }
    if (A.tabpolicy) console.log('取得用タブの設定:', await inPage(`(function(){var e=document.getElementById('chatTabPolicy');e.value='${A.tabpolicy}';e.dispatchEvent(new Event('change',{bubbles:true}));return e.value})()`));
    if (A.play) {
      await inPage(`(async function(){var c=activeCardIds[0];if(!document.getElementById('urlInput_'+c))await clearCard(c);document.getElementById('urlInput_'+c).value='https://www.youtube.com/watch?v=${A.play}';loadSingleYT(c,true);})()`);
      let st; for (let i = 0; i < 300; i++) { await d.sleep(500); st = await inPage("(function(){try{var p=ytPlayers[activeCardIds[0]];var s=p.getPlayerState();if(s===5||s===2)p.playVideo();else if(s===-1&&p.getCurrentTime()===0)p.playVideo();return s+' / '+Math.round(p.getCurrentTime()*10)/10+'秒'}catch(e){return String(e.message)}})()"); if (/^1 \/ ([1-9])/.test(st)) break; }
      if (A.at) { await inPage(`ytPlayers[activeCardIds[0]].seekTo(${Number(A.at)},true);0`); for (let i = 0; i < 60; i++) { await d.sleep(500); st = await inPage("(function(){var p=ytPlayers[activeCardIds[0]];return p.getPlayerState()+' / '+Math.round(p.getCurrentTime())+'秒'})()"); if (st.startsWith('1 /') && parseInt(st.slice(4)) > Number(A.at)) break; } }
      console.log('再生の準備（状態1=再生中 / 位置）:', st);
    }
    const jobs = A.all ? [['▶ すべて実行', /=== すべて実行: 完了 ===/, 'all', 1800000]] : A.focus ? [['🎯 この版の回帰', /=== 🎯 この版の回帰 完了 ===/, 'focus', 1500000]] : String(A.ids).split(',').map(i => ['▶ ' + i, new RegExp('^--- ' + i + ' .*$', 'm'), i, LIMIT]);
    for (const [label, re, name, ms] of jobs) {
      const t0 = Date.now(); await press(label); const l = await until(re, ms);
      const txt = l || await log(); fs.writeFileSync(path.join(OUT, name + '.log'), txt);
      const sec = Math.round((Date.now() - t0) / 100) / 10;
      if (!l) { bad++; console.log(`[時間切れ] ${name} ${sec}秒`); console.log(txt.split('\n').slice(-4).join('\n')); fs.writeFileSync(path.join(OUT, name + '.png'), await d.takeScreenshot(), 'base64'); continue; }
      const ends = txt.split('\n').filter(x => /^--- D-/.test(x)); const ng = txt.split('\n').filter(x => /❌/.test(x));
      if (ends.some(x => !/合格（/.test(x) || /不合格/.test(x))) bad++;
      console.log(ends.join('\n') + `  [${sec}秒]`); if (ng.length) console.log(ng.join('\n'));
      await report(name).catch(e => console.log('  報告の保存に失敗:', e.message)); fs.writeFileSync(path.join(OUT, name + '.png'), await d.takeScreenshot(), 'base64');
    }
  } finally { if (A.shield === 'off') await setShield(false).catch(() => {}); await s.stop(); }
  process.exit(bad ? 2 : 0);
})().catch(e => { console.error(e); process.exit(1); });
