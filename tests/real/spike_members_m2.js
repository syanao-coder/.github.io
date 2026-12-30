// スパイク M2（2026-12-30）の計測コード。記録 docs/reports/spike_members_m2.md
// スパイク M2: ツールの枠の中に YouTube の視聴ページを丸ごと入れたとき、メン限が再生できるか・操作できるか・重さ・見た目
// 調べる用のアドオンの写し（X-Frame-Options を外す・プレーヤーだけを出す）で動かす。🔴 Cookie の値・本文・チャンネル名は出さない。
// 使い方: SYNC_PROFILE=<ログイン済みのプロファイル> node tests/real/spike_members_m2.js <動画ID> [<動画ID> …]
//   addon/ を一時フォルダへ写し、tests/real/spike_m2_addon/ の2本と manifest の差分（declarativeNetRequest・content script）を足して読み込む。
//   🔴 出荷用の addon/ は変えない。画面は一時フォルダの out/ に残す（メン限の画面なのでリポジトリに入れない）。
const path = require('path'), fs = require('fs'), os = require('os');
const { start, firefox, T, REPO } = require('./floorp.js');
function buildAddon() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'spike-m2-')); const a = path.join(dir, 'addon');
  fs.cpSync(path.join(REPO, 'addon'), a, { recursive: true });
  for (const f of ['rules_frame.json', 'content_yt_watchframe.js']) fs.copyFileSync(path.join(__dirname, 'spike_m2_addon', f), path.join(a, f));
  const m = JSON.parse(fs.readFileSync(path.join(a, 'manifest.json'), 'utf8'));
  m.version = '2.19.900'; m.permissions.push('declarativeNetRequest');
  m.declarative_net_request = { rule_resources: [{ id: 'frame', enabled: true, path: 'rules_frame.json' }] };
  m.content_scripts.push({ matches: ['https://www.youtube.com/watch*'], js: ['content_yt_watchframe.js'], all_frames: true, run_at: 'document_start' });
  fs.writeFileSync(path.join(a, 'manifest.json'), JSON.stringify(m, null, 2)); return { dir, a };
}
const URL0 = 'https://syanao-coder.github.io/.github.io/';
const BUILT = process.env.ADDON ? null : buildAddon();
const ADDON = process.env.ADDON || BUILT.a;
const OUT = process.env.OUT || path.join(BUILT ? BUILT.dir : os.tmpdir(), 'out'); fs.mkdirSync(OUT, { recursive: true });
const VIDS = process.argv.slice(2);
(async () => {
  const s = await start({ profile: path.join(T, process.env.SYNC_PROFILE || 'profile'), addon: ADDON }); const d = s.d; const { Context } = firefox;
  const By = require(path.join(T, 'node_modules/selenium-webdriver')).By;
  const chrome = async (code, ...a) => { await d.setContext(Context.CHROME); try { return await d.executeScript(code, ...a); } finally { await d.setContext(Context.CONTENT); } };
  const mem = async () => { await d.setContext(Context.CHROME); try { return await d.executeAsyncScript('var done=arguments[0];ChromeUtils.requestProcInfo().then(function(p){var t=p.memory||0;(p.children||[]).forEach(function(c){t+=c.memory||0});done(Math.round(t/1048576))}).catch(function(e){done(-1)})'); } finally { await d.setContext(Context.CONTENT); } };
  const inPage = code => d.executeScript('return window.eval(arguments[0])', code);
  try {
    console.log('アドオン:', BUILT ? '調べる用の写し（' + ADDON + '）' : ADDON);
    await d.get(URL0); await d.sleep(5000);
    await chrome('ContentBlockingAllowList.add(gBrowser.selectedBrowser)');
    for (const vid of VIDS) {
      const label = vid === VIDS[0] ? '動画1（指定）' : vid;
      await d.get(URL0); await d.sleep(4000);
      await inPage('Object.keys(localStorage).filter(function(k){return k.indexOf("sync_url_")===0}).forEach(function(k){localStorage.removeItem(k)});1');
      await d.navigate().refresh(); await d.sleep(5000);
      const sh = await chrome('return ContentBlockingAllowList.includes(gBrowser.selectedBrowser) ? "off" : "on"');
      const m0 = await mem();
      const cid = await inPage('(document.querySelector("[id^=urlInput_]")||{}).id'); const card = cid.replace('urlInput_', '');
      await inPage(`document.getElementById('${cid}').value='https://www.youtube.com/watch?v=${vid}';loadSingleYT('${card}');1`);
      await d.sleep(12000);
      const embSt = await inPage(`(function(){try{return ytPlayers['${card}'].getPlayerState()}catch(e){return 'x'}})()`);
      const m1 = await mem();
      // 埋め込みを捨てて、同じ場所に視聴ページの iframe を入れる
      await inPage(`(function(){try{ytPlayers['${card}'].destroy()}catch(e){} delete ytPlayers['${card}'];
        var c=document.getElementById('playerContainer_${card}');
        c.innerHTML='<iframe id="spikeWatch" src="https://www.youtube.com/watch?v=${vid}" style="width:100%;height:100%;border:0;display:block" allow="autoplay; fullscreen; encrypted-media; picture-in-picture"></iframe>';
        return 1})()`);
      await d.sleep(16000);
      const m2 = await mem();
      const topUrl = await d.getCurrentUrl();
      const box = await inPage(`(function(){var f=document.getElementById('spikeWatch');if(!f)return null;var r=f.getBoundingClientRect();return Math.round(r.width)+'x'+Math.round(r.height)})()`);
      let inner = null;
      try {
        await d.switchTo().frame(await d.findElement(By.id('spikeWatch')));
        const read = () => d.executeScript(`var w=window.wrappedJSObject||window;var r=w.ytInitialPlayerResponse;var p=r&&r.playabilityStatus;
          var v=document.querySelector('video.html5-main-video')||document.querySelector('video');var mp=document.querySelector('#movie_player');mp=mp&&(mp.wrappedJSObject||mp);
          var vr=v?v.getBoundingClientRect():null;var pr=mp?mp.getBoundingClientRect():null;
          return {host: location.host + location.pathname, loggedIn:(w.ytcfg&&w.ytcfg.get)?w.ytcfg.get('LOGGED_IN'):'?', status:p?p.status:'?', reason:p?(p.reason||'').slice(0,60):'',
            video:!!v, paused:v?v.paused:null, t:v?Math.round(v.currentTime*10)/10:null, rate:v?v.playbackRate:null, ready:v?v.readyState:null,
            state:(mp&&mp.getPlayerState)?mp.getPlayerState():'?', ad:!!document.querySelector('.ad-showing'),
            videoBox:vr?Math.round(vr.width)+'x'+Math.round(vr.height):'', playerBox:pr?Math.round(pr.width)+'x'+Math.round(pr.height)+'@'+Math.round(pr.left)+','+Math.round(pr.top):'',
            view: innerWidth+'x'+innerHeight}`);
        const a = await read(); await d.sleep(3000); const b = await read();
        // 操作: 止める → 20秒へ → 再生 → 1.5倍
        await d.executeScript(`var v=document.querySelector('video.html5-main-video')||document.querySelector('video'); v.pause(); v.currentTime=20;`);
        await d.sleep(1500); const c1 = await read();
        await d.executeScript(`var v=document.querySelector('video.html5-main-video')||document.querySelector('video'); v.playbackRate=1.5; v.play();`);
        await d.sleep(3000); const c2 = await read();
        inner = { a, b, c1, c2 };
      } catch (e) { inner = { err: e.message }; }
      await d.switchTo().defaultContent();
      const png = path.join(OUT, (vid === VIDS[0] ? 'members' : vid) + '_tool.png');
      fs.writeFileSync(png, await d.takeScreenshot(), 'base64');
      console.log(`=== ${label} / 盾 ${sh} / 埋め込みのときの状態 ${embSt} / ページの URL がツールのまま ${topUrl.startsWith(URL0)} / 枠の大きさ ${box}`);
      console.log(`  メモリ（全プロセス）: 動画なし ${m0}MB → 埋め込み ${m1}MB → 視聴ページ ${m2}MB`);
      if (inner.err) console.log('  ✗ 枠の中を読めない:', inner.err);
      else for (const [k, n] of [['a', '入れて16秒'], ['b', 'その3秒後'], ['c1', '止めて20秒へ'], ['c2', '1.5倍で再生して3秒']]) console.log(`  [${n}] ${JSON.stringify(inner[k])}`);
      console.log('  画面:', png);
    }
  } finally {
    try { await d.get(URL0); await d.sleep(2500); await chrome('ContentBlockingAllowList.remove(gBrowser.selectedBrowser)'); } catch (e) { }
    await s.stop();
  }
})().catch(e => { console.error('✗', e.message); process.exit(2); });
