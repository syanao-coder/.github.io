/* ============================================================
   content_yt_watch.js  ★v2.22.0（アドオン 2.20.0）

   同時視聴のページの枠の中に入れた YouTube の視聴ページ（www.youtube.com/watch）を、
   埋め込みのプレーヤーの代わりとして動かす。
   メン限の動画は、YouTube のサーバーが埋め込みでは「再生不可」と返すようになった
   （2026-12-30 スパイク M1）。視聴ページなら再生できる（スパイク M2）。

   🔴 枠の中で、親がこのツールのときだけ動く。普通に開いた視聴ページは何も変えない。
   🔴 視聴ページの X-Frame-Options は rules_frame.json が外す（このツールが枠として開くときだけ）。
   🔴 再生の操作は、ページのプレーヤー（#movie_player）の関数で行う（埋め込みの IFrame API と同じ呼び方）。
   🔴 A が再生を指示していない間は、ページが自分で始めた再生を止める（指示が来る前は埋め込みの「頭出し」と同じ 5 を報告する）。
      本体は1枠だけ走らせない（ほかの枠と揃えて再生するツール）。利用者が枠の中を直接押したときは任せる。
   🔴 ライブでない動画は終わりの手前で止める。終わると視聴ページが次の動画へ進み、同期が外れる。
   🔴 枠の中の視聴ページには、YouTube のサービスワーカーを登録させない。登録されると、それ以後この枠の場所で開く
      YouTube のページ（埋め込みも視聴ページも）の読み込みをサービスワーカーが受け持ち、読み込みの出どころが youtube.com になって、
      rules_frame.json の条件（出どころがこのツール）に当たらなくなる → 2枚目からの視聴ページが表示を断られた（2026-12-30 手元の版）。
      サービスワーカーが無いときの YouTube（サービスワーカーを切ったブラウザと同じ）として動く。
   音量メーター・高音を抑える・点呼・「その他の動画」は content_yt_embed.js が受け持つ（同じ枠で動く）。
   ============================================================ */
(function () {
    'use strict';
    if (window.top === window) return;          // 枠に入っていないときは何もしない

    const ALLOWED_PARENT = [
        /^https:\/\/syanao-coder\.github\.io$/,
        /^http:\/\/localhost(:\d+)?$/,
        /^http:\/\/127\.0\.0\.1(:\d+)?$/
    ];
    let PARENT_ORIGIN = '';
    try { PARENT_ORIGIN = document.referrer ? new URL(document.referrer).origin : ''; } catch (e) { }
    if (!ALLOWED_PARENT.some(function (re) { return re.test(PARENT_ORIGIN); })) return;
    if (window.__syncWatchInstalled) return;
    window.__syncWatchInstalled = true;

    /* ---- ⓪ サービスワーカーを登録させない（ページのスクリプトより先に。document_start） ---- */
    let swBlocked = false;
    try {
        const NP = window.wrappedJSObject.Navigator.prototype;
        delete NP.serviceWorker;   // 'serviceWorker' in navigator が false になる（サービスワーカーを切ったブラウザと同じ）
        swBlocked = !('serviceWorker' in window.wrappedJSObject.navigator);
    } catch (e) { }

    const VIDEO_ID = (function () {
        try { const v = new URLSearchParams(location.search).get('v'); return /^[A-Za-z0-9_-]{11}$/.test(v || '') ? v : null; } catch (e) { return null; }
    })();
    const W = window.wrappedJSObject || window;   // ページの変数（Firefox の content script から見る）
    const END_GUARD_SEC = 0.35;                    // 終わりのこの秒数手前で止める
    const TICK_MS = 250;                           // 状態を見る間隔
    const IDLE_REPORT_MS = 1000;                   // 再生中でないときの報告の間隔

    function addonVersion() {
        try { return browser.runtime.getManifest().version; } catch (e) { return null; }
    }

    /* ---- ① プレーヤー以外を隠して枠いっぱいに広げる（スパイク M2 の CSS）。
       🔴 映像の入れ物（.html5-video-container）も広げる。広げないと再生していても映らなかった（高さ 0）。 */
    const CSS = [
        'html, body, ytd-app { overflow: hidden !important; background: #000 !important; }',
        '#masthead-container, #secondary, #below, #chat, ytd-live-chat-frame, tp-yt-app-drawer, ytd-mini-guide-renderer, #guide, ytd-popup-container, tp-yt-iron-overlay-backdrop { display: none !important; }',
        '#movie_player, #full-bleed-container, #player-full-bleed-container, #player-container-outer, #player-container-inner, #player-container, #ytd-player, ytd-player { position: fixed !important; inset: 0 !important; width: 100vw !important; height: 100vh !important; max-width: none !important; max-height: none !important; padding: 0 !important; margin: 0 !important; z-index: 2147483000 !important; }',
        '#movie_player .html5-video-container { position: absolute !important; inset: 0 !important; width: 100% !important; height: 100% !important; }',
        '#movie_player video.html5-main-video { position: absolute !important; inset: 0 !important; width: 100% !important; height: 100% !important; object-fit: contain !important; }'
    ].join('\n');
    (function injectCss() {
        const st = document.createElement('style');
        st.id = 'sync-watch-frame-style';
        st.textContent = CSS;
        (document.head || document.documentElement).appendChild(st);
        /* プレーヤーが自分の大きさを測り直すように、しばらく resize を送る */
        let n = 0;
        const t = setInterval(function () { window.dispatchEvent(new Event('resize')); if (++n > 20) clearInterval(t); }, 500);
    })();

    /* ---- ページのプレーヤー ---- */
    function playerEl() { return document.getElementById('movie_player'); }
    function player() {
        const el = playerEl();
        if (!el) return null;
        const w = el.wrappedJSObject || el;
        return (typeof w.getPlayerState === 'function') ? w : null;
    }
    /* 🔴 ページの関数へは引数をそのまま渡す。この側で作った配列を apply でページへ渡すと失敗し、
          状態がずっと -1・指示も届かなかった（2026-12-30 手元の版の測定）。引数は数か真偽だけ。 */
    function call(name, a, b) {
        const p = player();
        if (!p || typeof p[name] !== 'function') return undefined;
        try { return (b !== undefined) ? p[name](a, b) : (a !== undefined) ? p[name](a) : p[name](); } catch (e) { return undefined; }
    }
    function num(x, d) { const v = Number(x); return isFinite(v) ? v : d; }
    function isAd() { const el = playerEl(); return !!(el && el.classList && el.classList.contains('ad-showing')); }

    function playability() {
        const pick = function (r) {
            try {
                const p = r && r.playabilityStatus;
                if (p && p.status) return { status: String(p.status), reason: String(p.reason || '').slice(0, 200) };
            } catch (e) { }
            return null;
        };
        return pick(W.ytInitialPlayerResponse) || pick(call('getPlayerResponse'));
    }

    function videoData() {
        try {
            const x = call('getVideoData');
            if (x) return { title: String(x.title || ''), author: String(x.author || ''), isLive: !!x.isLive, id: String(x.video_id || '') };
        } catch (e) { }
        return null;
    }

    /* ---- ② A が再生を指示していない間は、ページが自分で始めた再生を止める ----
       🔴 「最初の指示まで」では足りない。視聴ページは読み込みのあと自分で再生を始めるので、
          A の位置合わせ（シーク・一時停止）が先に届くと、そのあとの自動再生を止められなかった（2026-12-30 手元の版）。
          A が最後に出した指示が「再生」のときだけ再生を許す。
       🔴 利用者が枠の中を直接押したときは任せる（埋め込みでも枠の再生ボタンは押せる）。 */
    let commanded = false;   // A から何か指示が来たか（来る前の一時停止は「頭出し」の 5 として報告する）
    let wantPlay = false;    // A が最後に出した指示が「再生」か
    let userTouched = false; // 利用者が枠の中を押した／キーを打った
    ['pointerdown', 'keydown'].forEach(function (ev) {
        window.addEventListener(ev, function (e) { if (e.isTrusted) userTouched = true; }, true);
    });
    document.addEventListener('playing', function () {
        if (!wantPlay && !userTouched && !isAd()) call('pauseVideo');
    }, true);

    /* ---- ③ A からの指示 ---- */
    const pending = [];
    function apply(d) {
        switch (d.cmd) {
            case 'play': wantPlay = true; call('playVideo'); break;
            case 'pause': wantPlay = false; call('pauseVideo'); break;
            case 'seek': call('seekTo', Math.max(0, num(d.value, 0)), true); break;
            case 'rate': call('setPlaybackRate', Math.max(0.25, Math.min(2, num(d.value, 1)))); break;
            case 'volume': call('setVolume', Math.max(0, Math.min(100, Math.round(num(d.value, 100))))); break;
            case 'mute': call('mute'); break;
            case 'unmute': call('unMute'); break;
        }
    }
    window.addEventListener('message', function (e) {
        if (e.source !== window.parent || e.origin !== PARENT_ORIGIN) return;
        const d = e.data;
        if (!d || typeof d !== 'object' || d.type !== 'SYNC_WATCH_CMD') return;
        commanded = true;
        if (d.cmd === 'play') wantPlay = true; else if (d.cmd === 'pause') wantPlay = false;
        if (player()) apply(d); else pending.push(d);   // プレーヤーができる前の指示は貯めておく
        report(true);
    });

    /* ---- ④ 状態の報告 ---- */
    function post(msg) { try { window.parent.postMessage(msg, PARENT_ORIGIN); } catch (e) { } }
    let lastSent = '', lastAt = 0;
    function snapshot() {
        const p = player();
        const pl = playability();
        const vd = videoData();
        const ad = isAd();
        let state = p ? num(call('getPlayerState'), -1) : -1;
        if (!commanded && state === 2) state = 5;   // 頭出しと同じ（まだ誰も再生を指示していない）
        if (ad) state = 3;                           // 広告の間は読み込み中として扱う
        const el = playerEl();
        let fill = false;
        if (el) { const r = el.getBoundingClientRect(); fill = r.width >= innerWidth * 0.95 && r.height >= innerHeight * 0.95; }
        return {
            type: 'SYNC_WATCH_STATE', embedHref: location.href, videoId: VIDEO_ID,
            state: state,
            t: p ? Math.max(0, num(call('getCurrentTime'), 0)) : 0,
            rate: p ? num(call('getPlaybackRate'), 1) : 1,
            vol: p ? num(call('getVolume'), 100) : 100,
            muted: p ? !!call('isMuted') : false,
            duration: p ? num(call('getDuration'), 0) : 0,
            live: vd ? vd.isLive : false,
            title: vd ? vd.title.slice(0, 300) : '', author: vd ? vd.author.slice(0, 200) : '',
            playability: pl ? pl.status : null, reason: pl ? pl.reason : '',
            ad: ad, fill: fill, ready: !!p, version: addonVersion(), swBlocked: swBlocked
        };
    }
    function report(force) {
        const s = snapshot();
        const key = [s.state, s.rate, s.vol, s.muted, s.playability, s.ad, s.fill, s.ready, s.title, s.author].join('|');
        const now = Date.now();
        if (force || s.state === 1 || key !== lastSent || now - lastAt >= IDLE_REPORT_MS) {
            lastSent = key; lastAt = now;
            post(s);
        }
        return s;
    }
    ['play', 'pause', 'seeked', 'ratechange', 'volumechange', 'waiting', 'playing', 'ended', 'loadeddata'].forEach(function (ev) {
        document.addEventListener(ev, function () { setTimeout(function () { report(true); }, 0); }, true);
    });

    setInterval(function () {
        if (pending.length && player()) { while (pending.length) apply(pending.shift()); }
        const s = report(false);
        /* ---- ⑤ 終わりの手前で止める（ライブでない動画だけ） ---- */
        if (s.state === 1 && !s.ad && !s.live && s.duration > 1 && s.t >= s.duration - END_GUARD_SEC) call('pauseVideo');
    }, TICK_MS);
})();
