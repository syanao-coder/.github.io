// スパイク M2（2026-12-30）: 同時視聴のページの枠の中で開いた YouTube の視聴ページだけ、プレーヤー以外を隠して枠いっぱいに広げる（調べる用・出荷していない）
(function () {
  if (window.top === window) return;   // 普通に開いた視聴ページには何もしない
  var css = [
    'html, body, ytd-app { overflow: hidden !important; background: #000 !important; }',
    '#masthead-container, #secondary, #below, #chat, ytd-live-chat-frame, tp-yt-app-drawer, ytd-mini-guide-renderer, #guide, ytd-popup-container, tp-yt-iron-overlay-backdrop { display: none !important; }',
    '#movie_player, #full-bleed-container, #player-full-bleed-container, #player-container-outer, #player-container-inner, #player-container, #ytd-player, ytd-player { position: fixed !important; inset: 0 !important; width: 100vw !important; height: 100vh !important; max-width: none !important; max-height: none !important; padding: 0 !important; margin: 0 !important; z-index: 2147483000 !important; }',
    '#movie_player .html5-video-container { position: absolute !important; inset: 0 !important; width: 100% !important; height: 100% !important; }',
    '#movie_player video.html5-main-video { position: absolute !important; inset: 0 !important; width: 100% !important; height: 100% !important; object-fit: contain !important; }'
  ].join('\n');
  var st = document.createElement('style'); st.textContent = css;
  (document.head || document.documentElement).appendChild(st);
  var n = 0, t = setInterval(function () { window.dispatchEvent(new Event('resize')); if (++n > 20) clearInterval(t); }, 500);
})();
