// スパイク M1（2026-12-30）の計測コード: メン限の動画が枠（埋め込み）で見られない原因を調べた。記録 docs/reports/spike_members_m1.md
// 実際の埋め込みのプレーヤーが送る /youtubei/v1/player の問い合わせと答えを、ブラウザの側（chrome の文脈）で横から読む。
// 読むだけ。🔴 Cookie・認証ヘッダの値は出さない（有る無しだけ）。答えは playabilityStatus の形と短い文言だけ。
// 使い方: SYNC_PROFILE=<ログイン済みのプロファイル> node tests/real/spike_members_m1.js <動画ID> [<動画ID> …]（SHIELD=on で盾オン）
const path = require('path');
const { start, firefox, T } = require('./floorp.js');
const URL0 = 'https://syanao-coder.github.io/.github.io/';
const VIDS = process.argv.slice(2);
const SHIELD_OFF = process.env.SHIELD !== 'on';
(async () => {
  const s = await start({ profile: path.join(T, process.env.SYNC_PROFILE || 'profile') }); const d = s.d; const { Context } = firefox;
  const chrome = async (code, ...a) => { await d.setContext(Context.CHROME); try { return await d.executeScript(code, ...a); } finally { await d.setContext(Context.CONTENT); } };
  const inPage = code => d.executeScript('return window.eval(arguments[0])', code);
  try {
    await chrome(`
      if (window.__capObs) return;
      window.__cap = [];
      function TL(meta){ this.meta = meta; this.parts = []; }
      TL.prototype = {
        onStartRequest(r){ this.orig.onStartRequest(r); },
        onDataAvailable(r, stream, off, count){
          const bis = Cc["@mozilla.org/binaryinputstream;1"].createInstance(Ci.nsIBinaryInputStream); bis.setInputStream(stream);
          const bytes = bis.readBytes(count); this.parts.push(bytes);
          const ss = Cc["@mozilla.org/storagestream;1"].createInstance(Ci.nsIStorageStream); ss.init(8192, count);
          const os = Cc["@mozilla.org/binaryoutputstream;1"].createInstance(Ci.nsIBinaryOutputStream);
          os.setOutputStream(ss.getOutputStream(0)); os.writeBytes(bytes, count); os.close();
          this.orig.onDataAvailable(r, ss.newInputStream(0), off, count);
        },
        onStopRequest(r, st){ this.orig.onStopRequest(r, st); this.meta.body = this.parts.join(''); window.__cap.push(this.meta); },
        QueryInterface: ChromeUtils.generateQI(["nsIStreamListener", "nsIRequestObserver"])
      };
      window.__capObs = { observe(subj){
        try {
          const ch = subj.QueryInterface(Ci.nsIHttpChannel); const u = ch.URI.spec;
          if (/youtube(-nocookie)?\\.com\\//.test(u) && !/\\.(js|css|woff2?|png|jpg|webp|svg|ico)(\\?|$)/.test(u) && !/\\/(videoplayback|log_event|generate_204|ptracking|api\\/stats|pagead|s\\/player)/.test(u)) window.__urls = (window.__urls || []).concat([u.replace(/\\?.*$/, '')]);
          if (!/\\/youtubei\\/v1\\/player|\\/embed\\/[A-Za-z0-9_-]{11}(\\?|$)/.test(u)) return;
          const has = h => { try { return !!ch.getRequestHeader(h); } catch (e) { return false; } };
          let cookie = ''; try { cookie = ch.getRequestHeader('Cookie'); } catch (e) {}
          let reqBody = '';
          try { const up = subj.QueryInterface(Ci.nsIUploadChannel).uploadStream; if (up) { up.QueryInterface(Ci.nsISeekableStream).seek(0, 0);
            const sis = Cc["@mozilla.org/scriptableinputstream;1"].createInstance(Ci.nsIScriptableInputStream); sis.init(up); reqBody = sis.read(up.available()); up.QueryInterface(Ci.nsISeekableStream).seek(0, 0); } } catch (e) { reqBody = '読めない:' + e.message; }
          let enc = ''; try { enc = ch.getResponseHeader('Content-Encoding'); } catch (e) {}
          const meta = { url: u.replace(/key=[^&]+/, 'key=…'), status: ch.responseStatus, auth: has('Authorization'), sid3p: /(^|; )__Secure-3PSID=/.test(cookie), sid: /(^|; )SID=/.test(cookie), referer: (function(){ try { return ch.getRequestHeader('Referer'); } catch (e) { return ''; } })(), enc, reqBody };
          const tl = new TL(meta); tl.orig = subj.QueryInterface(Ci.nsITraceableChannel).setNewListener(tl);
        } catch (e) { window.__cap.push({ err: e.message }); }
      } };
      Services.obs.addObserver(window.__capObs, "http-on-examine-response");
    `);
    for (const vid of VIDS) {
      await d.get(URL0); await d.sleep(5000);
      await chrome('ContentBlockingAllowList[arguments[0] ? "add" : "remove"](gBrowser.selectedBrowser)', SHIELD_OFF);
      if (!(await inPage('!!document.querySelector("[id^=urlInput_]")'))) await inPage('Object.keys(localStorage).filter(function(k){return k.indexOf("sync_url_")===0}).forEach(function(k){localStorage.removeItem(k)});1');
      await d.navigate().refresh(); await d.sleep(5000);
      const sh = await chrome('return ContentBlockingAllowList.includes(gBrowser.selectedBrowser) ? "off" : "on"');
      await chrome('window.__cap.length = 0; window.__urls = []');
      const cid = await inPage('(document.querySelector("[id^=urlInput_]")||{}).id'); const card = cid.replace('urlInput_', '');
      await inPage(`document.getElementById('${cid}').value='https://www.youtube.com/watch?v=${vid}';loadSingleYT('${card}');1`);
      await d.sleep(15000);
      const st = await inPage(`(function(){try{return ytPlayers['${card}'].getPlayerState()}catch(e){return 'x'}})()`);
      const caps = await chrome('return window.__cap.map(function(m){return Object.assign({}, m)})');
      console.log('  見えた youtube の要求: ' + JSON.stringify([...new Set(await chrome('return window.__urls || []'))]));
      console.log(`=== 動画 ${vid === VIDS[0] ? '1（指定）' : vid} / 盾 ${sh} / 枠の状態 ${st} / 捕まえた問い合わせ ${caps.length} 件`);
      for (const m of caps) {
        if (m.err) { console.log('  ✗', m.err); continue; }
        let client = '?', ctxKeys = '', thirdParty = '', reqKeys = '';
        try { const b = JSON.parse(m.reqBody); client = b.context.client.clientName + ' ' + b.context.client.clientVersion; ctxKeys = Object.keys(b.context).join(','); reqKeys = Object.keys(b).join(',');
          thirdParty = b.context.thirdParty ? Object.keys(b.context.thirdParty).join(',') : 'なし'; } catch (e) { client = '本文を読めない'; }
        let ps = '?';
        if (/\/embed\//.test(m.url)) {   // 埋め込みのページ: 中の embedded_player_response の previewPlayabilityStatus を読む
          let body = m.body || '';
          try { const zlib = require('zlib'); const raw = Buffer.from(body, 'latin1');
            body = (m.enc === 'br' ? zlib.brotliDecompressSync(raw) : m.enc === 'gzip' ? zlib.gunzipSync(raw) : raw).toString('utf8'); } catch (e) { console.log('  [展開できない] ' + e.message); } const i = body.indexOf('previewPlayabilityStatus');
          const win = i >= 0 ? body.slice(i, i + 1500).replace(/\\\\/g, '\\').replace(/\\"/g, '"') : '';
          const g = re => { const x = re.exec(win); return x ? x[1] : ''; };
          ps = JSON.stringify({ 埋め込みのページ: true, bytes: body.length, LOGGED_IN: (/"LOGGED_IN":(true|false)/.exec(body) || [])[1], preview: i >= 0, status: g(/"status":"([A-Z_]+)"/), reason: g(/"reason":"([^"]{0,80})/), simpleText: g(/"simpleText":"([^"]{0,100})/), playableInEmbed: g(/"playableInEmbed":(true|false)/) });
          const probeWords = ['<!DOCTYPE', 'ytcfg', 'LOGGED_IN', 'embedded_player_response', 'playabilityStatus', 'PlayabilityStatus', 'LOGIN_REQUIRED', 'UNPLAYABLE', 'CONTENT_CHECK_REQUIRED', '\\u3054\\u89a7', 'ご覧いただけません', 'errorScreen', 'members', 'sponsor'];
          console.log('  [ページの中] 符号化 ' + (m.enc || 'なし') + ' / 先頭が文字 ' + /^[\x09\x0a\x0d\x20-\x7e]/.test(body.slice(0, 1)) + ' / ' + probeWords.map(w => w + ':' + (body.split(w).length - 1)).join(' '));
          for (const w of ['previewPlayabilityStatus', 'playabilityStatus', 'PlayabilityStatus']) { const k = body.indexOf(w); if (k >= 0) { console.log('  [' + w + ' の周り] ' + body.slice(k, k + 260).replace(/\\u0022/g, '"').replace(/\\"/g, '"').replace(/\\\\/g, '')); break; } }
          console.log(`  - 埋め込みのページ HTTP ${m.status} / Cookie: __Secure-3PSID ${m.sid3p}・SID ${m.sid} / Referer ${m.referer ? new URL(m.referer).origin : 'なし'}`);
          console.log(`    答え: ${ps}`); continue;
        }
        try { const j = JSON.parse(m.body); const p = j.playabilityStatus || {};
          const e = p.errorScreen && (p.errorScreen.playerErrorMessageRenderer || p.errorScreen.playerLegacyDesktopYpcOfferRenderer);
          const txt = x => x ? (x.simpleText || (x.runs || []).map(r => r.text).join('')).slice(0, 100) : '';
          ps = JSON.stringify({ status: p.status, reason: (p.reason || '').slice(0, 80), subreason: e ? txt(e.subreason) : '', errorScreen: p.errorScreen ? Object.keys(p.errorScreen) : [], streaming: !!j.streamingData, playableInEmbed: p.playableInEmbed });
        } catch (e) { ps = '答えを JSON として読めない（符号化 ' + m.enc + '・' + (m.body || '').length + ' バイト）'; }
        console.log(`  - HTTP ${m.status} / client ${client} / 文脈 ${ctxKeys} / thirdParty ${thirdParty} / 要求の項目 ${reqKeys} / 認証ヘッダ ${m.auth} / Cookie: __Secure-3PSID ${m.sid3p}・SID ${m.sid} / Referer ${m.referer ? new URL(m.referer).origin : 'なし'}`);
        console.log(`    答え: ${ps}`);
      }
      await d.get('about:blank'); await d.sleep(500);
    }
  } finally {
    try { await d.get(URL0); await d.sleep(2500); await chrome('ContentBlockingAllowList.remove(gBrowser.selectedBrowser)'); } catch (e) { }
    await s.stop();
  }
})().catch(e => { console.error('✗', e.message); process.exit(2); });
