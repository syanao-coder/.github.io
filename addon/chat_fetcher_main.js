/* =====================================================================
   chat_fetcher_main.js  ―  v2.6.0 新規 / ★MAIN world 専用
   ★v2.6.4: 版数はハードコードしない。注入直前に background.js が置く
     window.__SYNC_CHAT_EXPECTED_VERSION を構築時に 1 回だけ読んで保持する。

   YouTube の InnerTube API を直接叩いてアーカイブチャットを取得する。
   yt-dlp / Python / Native Messaging は使わない。

   ■ なぜ MAIN world でなければならないか
   Firefox の content script（ISOLATED world）の fetch は「拡張機能の
   principal」で飛ぶ。youtube.com 上で動いていても Origin は
   moz-extension:// になり、InnerTube は HTTP 403 を返す。
   ページ世界（MAIN world）から投げると Origin が
   https://www.youtube.com になり 200 が返る。
     background      … 403
     content(ISOLATED) … 403（さらに ytcfg が見えない）
     MAIN world      … 200  ★これだけが通る

   ■ MAIN world には browser.* が無い
   結果は window.postMessage でしか外に出せない。
   同一タブの ISOLATED 側（content_yt_chat.js）が受けて中継する。

   ■ 長時間処理をここに置く理由
   MV3 のバックグラウンドは 30 秒アイドルで終了する。
   9 本の取得は数分かかるため、バックグラウンドに置くと必ず落ちる。
   タブはアイドル終了しないので、キューも取得ループもここに置く。

   ■ InnerTube への POST には認証ヘッダが要る（★v2.7.5）
   credentials:'include' だけでは足りない。InnerTube は Authorization
   ヘッダを見ており、無いと responseContext.loggedOut:true として扱う。
   v2.6.0 から v2.7.4 まで、この POST は終始ログアウト扱いだった。
   公開アーカイブは件数が変わらないため表に出なかったが、メンバー限定は
   2,465 バイトの「このライブ ストリームではチャットは無効です。」だけを返す。

   ■ ライブ配信（★v2.8.0）
   配信中は端点が get_live_chat になり、currentPlayerState を送らない。
   応答が返す timeoutMs（実測 10,000ms）の間隔でポーリングし続ける。
   終端が無いので「完走」という概念が成立しない。第3の状態 live:true を
   立てて A 側へ知らせる。complete:false を流用してはいけない
   （A 側が「途中で失敗した」と表示してしまう）。

   ⚠️ ライブでは意図的に sleep を挟む。背面タブのタイマーは 1000ms に
      クランプされるが、待ちたいのは 10,000ms なので実害が無い
      （クランプは下限であって上限ではない）。
      アーカイブ側の取得ループには従来どおりタイマーを入れない。

   ■ ループに setTimeout を混ぜないこと
   背面タブのタイマーは 1000ms にクランプされる。
   fetch の await だけで回している限り間引かれない（実測 16 分で
   最大チャンク間隔 1,055ms）。sleep() は再試行経路にしか無い。
   ===================================================================== */
(function () {
  'use strict';

  /* 多重注入されても 1 個目だけが生きる */
  if (window.__syncChatEngine) return;

  /* ★v2.6.4: 注入側（background.js）が直前に置いた版数を、構築時に 1 回だけ読む。
     ここで固定するのが要点。以後 __SYNC_CHAT_EXPECTED_VERSION が新しくなっても
     この値は変わらないので、両者の食い違い＝旧エンジンの生き残りになる。 */
  const ENGINE_VERSION = window.__SYNC_CHAT_EXPECTED_VERSION || '(unknown)';

  const TAG = '__syncChat';       // MAIN → ISOLATED
  const CMD = '__syncChatCmd';    // ISOLATED → MAIN

  /* --------------------------------------------------------------
     調整可能な定数

     ★段階 1-F 実測済み（2026-07-26 / 逐次・q176a2krHbg・400req）
       束ね  msg   所要   最大チャンク間隔
         1   400  77.4s     445ms
         5    83  54.0s     934ms
        10    43  48.7s   1,692ms
        20    23  43.2s   2,599ms  ← 採用（取得だけの床に到達）
        50    11  43.1s   5,466ms  （同着だが間隔が倍）
       100     7  45.2s  11,244ms  （逆に遅い。巨大メッセージの複製コスト）
     1メッセージあたりの中継コスト = 約91ms（1-E の約120ms と整合）
     初回到達は全条件 1,171〜1,708ms。HEAD_IMMEDIATE=3 が効いている。

     ⚠️ 並列3では回線が律速（22 req/秒）して中継コストが隠れる。
        この手の計測は必ず逐次で行うこと。
     -------------------------------------------------------------- */
  const CFG = {
    CONCURRENCY: 3,           // 同時に走らせる動画の本数（実測で 3〜4 が頭打ち）
    HEAD_IMMEDIATE: 3,        // 先頭 N リクエストぶんは束ねず即送信（初回到達 1.3 秒を守る）
    FLUSH_REQS: 20,           // 以降は N リクエストごとに束ねて送る ★段階1-F で確定（上表）
    /* ⚠️ FLUSH_INTERVAL_MS は「安全弁」であって束ねの条件ではない。
       FLUSH_REQS × 1リクエスト約110ms より必ず大きくすること。
       小さいと時間側が先に発火し、束ねがまったく効かなくなる。 */
    FLUSH_INTERVAL_MS: 15000, // 取得が異常に遅いときデータを取り残さないための保険
    FLUSH_MAX_COMMENTS: 6000, // 1メッセージが巨大になりすぎないための上限
    MAX_REQUESTS: 4000,      // 暴走止め（実測の最大は 1,595 回）
    NO_PROGRESS_LIMIT: 3,    // 位置が進まない応答がこれだけ続いたら打ち切り
    /* ★v2.8.0 ライブ専用。
       🔴 NO_PROGRESS_LIMIT はライブに適用してはいけない。
          誰も書き込まない 10 秒は actions 0 件が正常であり、
          3 回続いたら打ち切る既存の式では 30 秒で取得が死ぬ。
       🔴 束ねもライブには適用しない。FLUSH_REQS=20 のままだと
          10 秒 × 20 = 200 秒ぶん溜め込んでから送ることになり、
          「配信中のチャット」ではなくなる。 */
    LIVE_POLL_MIN_MS: 1000,   // timeoutMs が異常に小さい／無いときの下限
    LIVE_POLL_MAX_MS: 30000,  // 同上の上限（実測は 10,000）
    LIVE_POLL_DEFAULT_MS: 5000,
    /* ★v2.11.0 ライブの自動復帰。
       出口（continuation が返らない・応答の形が違う・回線エラー）に来たら、
       watch ページを取り直して「まだ配信中か」を確かめ、配信中なら continuation を取り直す。
       待ちは BASE から倍々（上限 MAX_WAIT）。正常な応答が1回来たら連続回数を0に戻す。
       連続 LIVE_RECOVER_MAX 回で諦める（5+10+20+40+60×4 ≒ 5分）。 */
    LIVE_RECOVER_BASE_MS: 5000,
    LIVE_RECOVER_MAX_WAIT_MS: 60000,
    LIVE_RECOVER_MAX: 8,
    /* ★v2.11.0 ライブの暴走止め。アーカイブの MAX_REQUESTS（4000回）は10秒間隔だと約11時間で
       打ち切りになり、長時間配信で「配信終了」に見えていた（11節の注記 出口③）。≒55時間。 */
    LIVE_MAX_REQUESTS: 20000,
    /* ★v2.11.0 再測（2026-10-08）: 実機で配信が終わったあとも continuation が返り続け、
       出口に一度も来ないまま「配信中」で止まらなかった（R4）。
       正常な応答が続いていても LIVE_CHECK_INTERVAL_MS ごとに watch を見て、配信中でなければ ENDED で終える。 */
    LIVE_CHECK_INTERVAL_MS: 120000,
    /* ★v2.11.0 再測: ライブの1回の要求（watch の取り直しを含む）の上限。
       応答が返らないまま固まると、心拍だけは出続けるので A側の見張りも働かず「配信中」のまま止まる。
       超えたら回線エラーと同じ扱い（再試行 → 出口 → 復帰）。 */
    LIVE_FETCH_TIMEOUT_MS: 20000,
    LIVE_WATCH_TIMEOUT_MS: 30000,
    /* ★v2.13.0 配信中の視聴者数。チャットの取得を待たせないよう await せずに投げる（同時に1本まで）。
       経路1 updated_metadata（YouTube の watch ページが更新に使う口）→ 失敗したら watch HTML の ytInitialData（予備）。 */
    LIVE_VIEWERS_INTERVAL_MS: 30000,
    LIVE_VIEWERS_TIMEOUT_MS: 10000,
    COMPLETE_TOLERANCE_MS: 60000, // 動画長との照合の許容差
    RETRY: 3,                // 1 リクエストあたりの再試行回数
    PING_INTERVAL_MS: 5000,   // A 側の watchdog を維持する心拍
    /* 取得ジョブが空になってから、この時間だけ待って「用済み」を通知する。
       0 なら通知しない（タブを保持し続ける）。
       値はA側の設定から background 経由で差し替えられる。
       ⚠️ 0 にせず数秒の猶予を置くこと。枠を1つずつ開くような使い方だと、
          次の要求が来る直前にタブが閉じられ、作り直しに毎回3秒かかる。 */
    IDLE_CLOSE_MS: 0
  };

  const jobs = new Map();   // requestId → job
  const queue = [];         // 待機中の job
  let running = 0;
  let pingTimer = null;
  let idleTimer = null;

  /* ==============================================================
     外向きの送信
     ============================================================== */
  function post(obj) {
    obj[TAG] = 1;
    try { window.postMessage(obj, location.origin); } catch (e) {}
  }

  /* ==============================================================
     JSON の切り出し（HTML 埋め込み用）
     正規表現の {.*?} は巨大なミニファイ JSON で破綻するため、
     文字列リテラルとエスケープを見ながら深さを数える。
     ============================================================== */
  function sliceBalancedJson(text, fromIndex) {
    const start = text.indexOf('{', fromIndex);
    if (start < 0) return null;
    let depth = 0, inStr = false, esc = false;
    for (let i = start; i < text.length; i++) {
      const c = text[i];
      if (inStr) {
        if (esc) esc = false;
        else if (c === '\\') esc = true;
        else if (c === '"') inStr = false;
        continue;
      }
      if (c === '"') inStr = true;
      else if (c === '{') depth++;
      else if (c === '}') { depth--; if (depth === 0) return text.slice(start, i + 1); }
    }
    return null;
  }

  /* ==============================================================
     INNERTUBE_API_KEY / INNERTUBE_CONTEXT の入手

     第一手段はページの ytcfg。取れなければ watch ページの HTML から
     切り出す。こうしておくと「注入先が完全な YouTube アプリで
     なくても動く」ため、将来もっと軽いページへ移せる。
     ============================================================== */
  function cfgFromPage() {
    try {
      if (typeof window.ytcfg !== 'undefined' && window.ytcfg && window.ytcfg.get) {
        const key = window.ytcfg.get('INNERTUBE_API_KEY');
        const ctx = window.ytcfg.get('INNERTUBE_CONTEXT');
        if (key && ctx) return { key: key, ctx: ctx, from: 'ytcfg' };
      }
    } catch (e) {}
    return null;
  }

  function cfgFromHtml(html) {
    const km = html.match(/"INNERTUBE_API_KEY"\s*:\s*"([^"]+)"/);
    const marker = '"INNERTUBE_CONTEXT"';
    const ci = html.indexOf(marker);
    if (!km || ci < 0) return null;
    const json = sliceBalancedJson(html, ci + marker.length);
    if (!json) return null;
    try { return { key: km[1], ctx: JSON.parse(json), from: 'html' }; }
    catch (e) { return null; }
  }

  /* ==============================================================
     watch ページの解析
     ★動画を再生する必要も、watch タブを開く必要もない。
       同一オリジンで HTML を fetch して切り出すだけでよい。
     ============================================================== */
  function findInitialData(html) {
    const marker = 'ytInitialData';
    let idx = html.indexOf(marker);
    while (idx >= 0) {
      const json = sliceBalancedJson(html, idx);
      if (json) {
        try {
          const d = JSON.parse(json);
          if (d && d.contents) return d;
        } catch (e) {}
      }
      idx = html.indexOf(marker, idx + marker.length);
    }
    return null;
  }

  /* ★v2.6.4: 取得できなかった理由を分けるために使う。
     findInitialData と同じ括弧の対応取りで ytInitialPlayerResponse を切り出す。
     取れなくても失敗にしない（判別できないだけなので CHAT_DISABLED へ落とす）。 */
  function findPlayerResponse(html) {
    const marker = 'ytInitialPlayerResponse';
    let idx = html.indexOf(marker);
    while (idx >= 0) {
      const json = sliceBalancedJson(html, idx);
      if (json) {
        try {
          const d = JSON.parse(json);
          if (d && (d.playabilityStatus || d.videoDetails)) return d;
        } catch (e) {}
      }
      idx = html.indexOf(marker, idx + marker.length);
    }
    return null;
  }

  /* ★v2.8.0: continuation の「入れ物」の名前を決め打ちしない。
     実測（段階0 / 2026-08-15）
       アーカイブ 次   : liveChatReplayContinuationData
       ライブ     初回 : reloadContinuationData（watch HTML 側）
       ライブ     次   : invalidationContinuationData（timeoutMs 10,000 を持つ）
     入れ物名で分岐すると、YouTube が名前を変えた時点で無言で止まる。
     「continuation という文字列を持つ子」を探す形にしておく。
     🔴 timeoutMs も同じ入れ物から拾う（別経路で取りに行かない）。 */
  function pickContinuationEntry(node) {
    if (!node || !Array.isArray(node.continuations)) return null;
    for (const c of node.continuations) {
      if (!c || typeof c !== 'object') continue;
      for (const k of Object.keys(c)) {
        const v = c[k];
        if (v && typeof v === 'object' && typeof v.continuation === 'string' && v.continuation) {
          return { box: k, token: v.continuation, timeoutMs: v.timeoutMs };
        }
      }
    }
    return null;
  }

  function pickReloadContinuation(lcr) {
    if (!lcr || !Array.isArray(lcr.continuations)) return null;
    for (const c of lcr.continuations) {
      if (!c || typeof c !== 'object') continue;
      for (const k of Object.keys(c)) {
        const v = c[k];
        if (v && typeof v === 'object' && typeof v.continuation === 'string' && v.continuation) {
          return v.continuation;
        }
      }
    }
    return null;
  }

  /* 🔴 ytInitialData から取れる continuation は「上位のチャットのリプレイ」
     （間引かれた表示）を指している。既定（すべて）では必ず全件側へ切り替えること。
     viewSelector は 1 回目の応答にしか入っていない。
     切替を忘れると件数が減るが「なんとなく少ない気がする」という
     最悪の形でしか気づけない。
     ★v2.10.0: 利用者が「上位のチャット」を選んだ枠では index 0 を使う。
       戻り値 { cont: 切り替え先（切り替え不要なら null）, view: 'top' | 'all' | 'unknown' }
       🔴 index 0 = 上位 / index 1 = すべて（実測 1-3節）。並びが変わったら view が 'unknown' になる。 */
  function pickChatView(lc, mode) {
    let items = null;
    try {
      items = lc.header.liveChatHeaderRenderer
                .viewSelector.sortFilterSubMenuRenderer.subMenuItems;
    } catch (e) { items = null; }
    if (!Array.isArray(items) || items.length < 2) return { cont: null, view: 'unknown' };
    const want = (mode === 'top') ? 0 : 1;
    const view = (want === 0) ? 'top' : 'all';
    if (items[want] && items[want].selected) return { cont: null, view: view };   // すでにその側
    /* ★v2.8.0: ここも入れ物名を決め打ちしない。
       ライブの subMenuItems[1] が reloadContinuationData とは限らないため
       （実測では「トップチャット / チャット」の 2 件が返る）。
       アーカイブでは従来と同じ値が返るので退行しない。 */
    const box = items[want] && items[want].continuation;
    if (!box || typeof box !== 'object') return { cont: null, view: 'unknown' };
    for (const k of Object.keys(box)) {
      const v = box[k];
      if (v && typeof v === 'object' && typeof v.continuation === 'string' && v.continuation) {
        return { cont: v.continuation, view: view };
      }
    }
    return { cont: null, view: 'unknown' };
  }

  /* ==============================================================
     整形（v2.5.x の出力フォーマットをそのまま踏襲）
       { t: 経過ms, n: 投稿者, m: 本文, p: スパチャ金額(任意) }
     ============================================================== */
  function textOf(node) {
    if (!node) return '';
    if (typeof node.simpleText === 'string') return node.simpleText;
    if (Array.isArray(node.runs)) {
      let s = '';
      for (const r of node.runs) if (typeof r.text === 'string') s += r.text;
      return s;
    }
    return '';
  }

  function pickLargestThumb(image) {
    if (!image || !Array.isArray(image.thumbnails) || !image.thumbnails.length) return null;
    let best = null;
    for (const t of image.thumbnails) {
      if (!t || !t.url) continue;
      if (!best || (t.width || 0) >= (best.width || 0)) best = t;
    }
    return best ? best.url : null;
  }

  /* message.runs は text と emoji が混在する。
       カスタム絵文字 … isCustomEmoji:true。shortcuts[0] を本文に入れ、
                        画像 URL を辞書へ登録する
       標準絵文字     … emojiId に Unicode 文字そのものが入っている。
                        そのまま本文へ（辞書不要） */
  function runsToText(msg, job, buf) {
    if (!msg) return '';
    if (!Array.isArray(msg.runs)) return textOf(msg);
    let s = '';
    for (const r of msg.runs) {
      if (typeof r.text === 'string') { s += r.text; continue; }
      const e = r.emoji;
      if (!e) continue;
      if (e.isCustomEmoji) {
        const sc = (e.shortcuts && e.shortcuts[0]) || e.emojiId || '';
        s += sc;
        if (sc && !job.emojiAll[sc]) {
          const url = pickLargestThumb(e.image);
          if (url) { job.emojiAll[sc] = url; buf.emoji[sc] = url; }
        }
      } else {
        s += (e.emojiId || (e.shortcuts && e.shortcuts[0]) || '');
      }
    }
    return s;
  }

  /* ==============================================================
     ★v2.8.0: 配信中かどうかの判定

     段階0 の実測（2026-08-15 / Floorp / IlamoLuHj8c ほか2本）
     | フィールド                          | LIVE | ARCHIVE | 通常動画 |
     | isLiveNow                           | true | false   | (なし)   |
     | videoDetails.isLive                 | true | (なし)  | (なし)   |
     | playabilityStatus.liveStreamability | あり | (なし)  | (なし)   |
     | videoDetails.isLiveContent          | true | true    | false    |
     | videoDetails.isLowLatencyLiveStream | true | true    | (なし)   |

     🔴 isLiveContent は「ライブ配信だったか」なので使えない（既知）。
     🔴 isLowLatencyLiveStream も ARCHIVE で true になる。名前に釣られないこと。
        判定に使えるのは上の 3 つだけである。

     🔴 順に見て、boolean が見つかった時点でそれを正とする。
        OR で束ねると誤検出（アーカイブをライブと誤る）が増える。
        誤検出はキャッシュ不保存・一括シーク除外という退行に直結するので、
        取りこぼす側（従来どおりアーカイブとして扱う）に倒す。
     ============================================================== */
  function detectLiveNow(pr) {
    const out = { live: false, by: 'none', seen: {} };
    if (!pr) return out;
    let lbd = null;
    try { lbd = pr.microformat.playerMicroformatRenderer.liveBroadcastDetails; } catch (e) { lbd = null; }
    const isLive = pr.videoDetails ? pr.videoDetails.isLive : undefined;
    const streamability = pr.playabilityStatus ? pr.playabilityStatus.liveStreamability : undefined;

    out.seen.isLiveNow = lbd ? lbd.isLiveNow : undefined;
    out.seen.isLive = isLive;
    out.seen.liveStreamability = streamability ? true : undefined;
    out.seen.hasEndTimestamp = lbd ? !!lbd.endTimestamp : undefined;

    if (lbd && typeof lbd.isLiveNow === 'boolean') { out.live = (lbd.isLiveNow === true); out.by = 'isLiveNow'; return out; }
    if (typeof isLive === 'boolean') { out.live = (isLive === true); out.by = 'videoDetails.isLive'; return out; }
    if (streamability) { out.live = true; out.by = 'liveStreamability'; return out; }
    return out;
  }

  /* ★v2.11.0: ライブの出口で watch ページを取り直す。
     戻り値 { ended:true, by } … 配信中ではなくなった（本当の終了）
            { ok:true, cont, cfg } … 配信中。取り直した continuation で続ける
            { ok:false, why } … 取り直せなかった（待って再試行する） */
  async function recoverLive(job) {
    const r0 = await fetchTimed('/watch?v=' + encodeURIComponent(job.videoId),
      { credentials: 'include' }, CFG.LIVE_WATCH_TIMEOUT_MS, 'text');
    if (!r0.res.ok) return { ok: false, why: 'HTTP ' + r0.res.status };
    const html = r0.body;
    const lv = detectLiveNow(findPlayerResponse(html));
    /* 🔴 再測: 判定の材料が無い（playerResponse が読めない・同意画面など）ときは「終了」にしない。
       終了は「配信中ではない」と書いてあるときだけ。 */
    if (lv.by === 'none') return { ok: false, why: 'NO_PLAYER_RESPONSE' };
    if (!lv.live) return { ended: true, by: lv.by };
    const initial = findInitialData(html);
    /* ★v2.13.0: 経路1（updated_metadata）が取れていないときの予備。2分ごとの確認で拾う。 */
    try {
      const v = viewersFromInitial(initial);
      if (v && !(job.viewersBy === 'updated_metadata' && Date.now() - job.viewersAt < CFG.LIVE_VIEWERS_INTERVAL_MS * 3)) setViewers(job, v, 'watch');
    } catch (e) { }
    let lcr = null;
    try {
      lcr = initial.contents.twoColumnWatchNextResults.conversationBar.liveChatRenderer;
    } catch (e) { lcr = null; }
    if (!lcr) return { ok: false, why: 'NO_LIVE_CHAT_RENDERER' };
    const cont = pickReloadContinuation(lcr);
    if (!cont) return { ok: false, why: 'NO_CONTINUATION' };
    return { ok: true, cont: cont, cfg: cfgFromPage() || cfgFromHtml(html) };
  }

  /* ★v2.13.0: 視聴者数。🔴 入れ物名を決め打ちしない。videoViewCountRenderer という子を深さ制限つきで探す。
     数は originalViewCount（数字の文字列）を優先し、無ければ viewCount の文字から数字だけを取る。 */
  function findViewCountRenderer(node, depth) {
    if (!node || typeof node !== 'object' || depth < 0) return null;
    if (node.videoViewCountRenderer) return node.videoViewCountRenderer;
    const ks = Array.isArray(node) ? node : Object.keys(node).map(function (k) { return node[k]; });
    for (let i = 0; i < ks.length; i++) {
      const r = findViewCountRenderer(ks[i], depth - 1);
      if (r) return r;
    }
    return null;
  }

  function pickViewers(node, depth) {
    const vr = findViewCountRenderer(node, depth);
    if (!vr) return null;
    const text = textOf(vr.viewCount) || textOf(vr.extraShortViewCount) || '';
    let n = null;
    if (vr.originalViewCount !== undefined && /^\d+$/.test(String(vr.originalViewCount))) n = parseInt(vr.originalViewCount, 10);
    if (n === null) {
      const digits = text.replace(/[^0-9]/g, '');
      if (digits) n = parseInt(digits, 10);
    }
    if (n === null) return null;
    return { n: n, text: String(text).slice(0, 60), isLive: vr.isLive };
  }

  function viewersFromInitial(initial) {
    let root = null;
    try { root = initial.contents.twoColumnWatchNextResults.results; } catch (e) { root = null; }
    return root ? pickViewers(root, 8) : null;
  }

  async function fetchViewers(cfg, videoId) {
    const url = '/youtubei/v1/updated_metadata?key=' + encodeURIComponent(cfg.key);
    const headers = { 'content-type': 'application/json' };
    const auth = await buildAuthHeaders();
    if (auth) for (const k of Object.keys(auth)) headers[k] = auth[k];
    const r = await fetchTimed(url, {
      method: 'POST', credentials: 'include', headers: headers,
      body: JSON.stringify({ context: cfg.ctx, videoId: videoId })
    }, CFG.LIVE_VIEWERS_TIMEOUT_MS, 'json');
    if (!r.res.ok) throw new Error('HTTP ' + r.res.status);
    const v = pickViewers(r.body && r.body.actions, 8);
    if (!v) throw new Error('NO_VIEW_COUNT');
    return v;
  }

  function setViewers(job, v, by) {
    job.viewers = v.n;
    job.viewersText = v.text;
    job.viewersAt = Date.now();
    job.viewersBy = by;
    job.viewersOk = (job.viewersOk || 0) + 1;
  }

  /* 🔴 await しない。チャットのポーリングを遅らせないため。 */
  function kickViewers(job, cfg) {
    if (job.viewersBusy || job.cancelled) return;
    const now = Date.now();
    if (job.viewersTriedAt && now - job.viewersTriedAt < CFG.LIVE_VIEWERS_INTERVAL_MS) return;
    job.viewersTriedAt = now;
    job.viewersBusy = true;
    fetchViewers(cfg, job.videoId).then(function (v) {
      setViewers(job, v, 'updated_metadata');
    }, function (e) {
      job.viewersFails = (job.viewersFails || 0) + 1;
      job.viewersError = String(e && e.message ? e.message : e).slice(0, 80);
    }).then(function () { job.viewersBusy = false; });
  }

  /* 配信開始の実時刻(ms)。ライブのコメント時刻をここからの経過に直すために使う。 */
  function liveStartMsOf(pr) {
    try {
      const ts = pr.microformat.playerMicroformatRenderer.liveBroadcastDetails.startTimestamp;
      const v = Date.parse(ts);
      return isFinite(v) ? v : 0;
    } catch (e) { return 0; }
  }

  function toComment(item, t, job, buf) {
    const r = item.liveChatTextMessageRenderer || item.liveChatPaidMessageRenderer;
    if (!r) return null;   // 案内文（liveChatViewerEngagementMessageRenderer）等は捨てる

    /* チャンク境界で同じアイテムが再送されることがあるため id で重複排除 */
    if (r.id) {
      if (job.seen.has(r.id)) return null;
      job.seen.add(r.id);
    }

    const c = { t: t, n: textOf(r.authorName), m: runsToText(r.message, job, buf) };
    const p = textOf(r.purchaseAmountText);
    if (p) c.p = p;   // 通貨記号を保つため数値化しない
    return c;
  }

  /* ==============================================================
     ★v2.7.5: 認証ヘッダ（SAPISIDHASH）の組み立て

     付けるもの
       Authorization  : SAPISIDHASH <unix秒>_<sha1hex>
       X-Origin       : https://www.youtube.com
       X-Goog-AuthUser: 0
     ハッシュの材料 : "<unix秒> <Cookieの値> https://www.youtube.com" を
                      SHA-1 して16進小文字。

     🔴 守ること
       1. リクエストごとに作り直す。時刻を含むので使い回すと期限切れになりうる
       2. Cookie が見つからなければヘッダを付けずに従来どおり投げる。
          非ログインでも公開アーカイブは同じ件数が返る。退行させない
       3. crypto.subtle が失敗してもヘッダ無しで続行する。
          取得タブは https://www.youtube.com なので安全なコンテキストを満たすが、
          例外で取得ごと落とさないこと
       4. 🔴 Cookie の値もハッシュも、ログにもメッセージにも絶対に載せない。
          外に出してよいのは「組み立てられたか」と「どの名前で見つかったか」だけ
       5. credentials:'include' は外さない（watch ページの playabilityStatus が狂う）
     ============================================================== */
  const AUTH_ORIGIN = 'https://www.youtube.com';
  const AUTH_COOKIE_NAMES = ['SAPISID', '__Secure-3PAPISID', '__Secure-1PAPISID'];

  /* 診断用の集計。★値は持たない。 */
  const authStat = { built: 0, skipped: 0, name: null, reason: null };

  /* 純関数。document.cookie の文字列を受け取り { name, value } か null を返す。 */
  function pickAuthCookie(jar) {
    const parts = String(jar || '').split(';');
    for (const name of AUTH_COOKIE_NAMES) {
      for (const p of parts) {
        const i = p.indexOf('=');
        if (i < 0) continue;
        if (p.slice(0, i).trim() !== name) continue;
        const v = p.slice(i + 1).trim();
        if (v) return { name: name, value: v };
      }
    }
    return null;
  }

  async function sha1Hex(text) {
    const digest = await crypto.subtle.digest('SHA-1', new TextEncoder().encode(text));
    const view = new Uint8Array(digest);
    let s = '';
    for (let i = 0; i < view.length; i++) {
      const h = view[i].toString(16);
      s += (h.length === 1 ? '0' + h : h);
    }
    return s;
  }

  /* 例外を投げない。null を返したらヘッダ無しで投げる（従来の経路）。 */
  async function buildAuthHeaders() {
    let hit = null;
    try { hit = pickAuthCookie(document.cookie); } catch (e) { hit = null; }
    if (!hit) {
      authStat.skipped++; authStat.reason = 'no-cookie';
      return null;
    }
    try {
      const sec = Math.floor(Date.now() / 1000);
      const hash = await sha1Hex(sec + ' ' + hit.value + ' ' + AUTH_ORIGIN);
      authStat.built++; authStat.name = hit.name; authStat.reason = null;
      return {
        'Authorization': 'SAPISIDHASH ' + sec + '_' + hash,
        'X-Origin': AUTH_ORIGIN,
        'X-Goog-AuthUser': '0'
      };
    } catch (e) {
      /* 安全でないコンテキスト等。ここで落とさず、ヘッダ無しで続行させる。 */
      authStat.skipped++; authStat.reason = 'subtle-failed';
      return null;
    }
  }

  /* ==============================================================
     InnerTube への 1 リクエスト
     ============================================================== */
  function sleep(ms) { return new Promise(function (r) { setTimeout(r, ms); }); }

  /* ★v2.11.0 再測: 本文の読み出しまで含めて ms で打ち切る fetch。
     戻り値 { res, body }（res.ok でなければ body は null）。打ち切ったら 'TIMEOUT …' を投げる。
     🔴 ライブ経路だけで使う。アーカイブの取得は変えない。 */
  async function fetchTimed(url, opts, ms, read) {
    const ac = (typeof AbortController === 'function') ? new AbortController() : null;
    const timer = ac ? setTimeout(function () { ac.abort(); }, ms) : null;
    try {
      const o = Object.assign({}, opts);
      if (ac) o.signal = ac.signal;
      const res = await fetch(url, o);
      if (!res.ok) return { res: res, body: null };
      const body = (read === 'json') ? await res.json() : await res.text();
      return { res: res, body: body };
    } catch (e) {
      if (ac && ac.signal.aborted) throw new Error('TIMEOUT ' + ms + 'ms');
      throw e;
    } finally {
      if (timer) clearTimeout(timer);
    }
  }

  /* ★v2.8.0: isLive のときだけ端点と body を変える。
     🔴 認証ヘッダの作り方（v2.7.5 / SAPISIDHASH）には手を入れない。
        ライブでも同じヘッダが要る（メンバー限定配信のため）。
     🔴 ライブでは currentPlayerState を送らない。再生位置という概念が無い。 */
  async function postChat(cfg, continuation, offsetMs, isLive) {
    const url = '/youtubei/v1/live_chat/'
      + (isLive ? 'get_live_chat' : 'get_live_chat_replay')
      + '?key=' + encodeURIComponent(cfg.key);
    const payload = { context: cfg.ctx, continuation: continuation };
    if (!isLive) payload.currentPlayerState = { playerOffsetMs: String(offsetMs) };
    const body = JSON.stringify(payload);

    /* ★v2.7.5: 認証ヘッダはリクエストごとに作り直す。
       組み立てられなければ従来どおりヘッダ無しで投げる（非ログインを退行させない）。
       ⚠️ URL・body・再試行のロジックは v2.7.4 のまま。ここではヘッダだけを足している。 */
    const headers = { 'content-type': 'application/json' };
    const auth = await buildAuthHeaders();
    if (auth) for (const k of Object.keys(auth)) headers[k] = auth[k];

    let lastErr = null;
    for (let attempt = 0; attempt < CFG.RETRY; attempt++) {
      try {
        const opts = {
          method: 'POST',
          credentials: 'include',
          headers: headers,
          body: body
        };
        if (isLive) {
          /* ★v2.11.0 再測: ライブだけ打ち切りを付ける（TIMEOUT は再試行の対象） */
          const r = await fetchTimed(url, opts, CFG.LIVE_FETCH_TIMEOUT_MS, 'json');
          if (r.res.ok) return r.body;
          if (r.res.status === 429 || r.res.status >= 500) {
            lastErr = new Error('HTTP ' + r.res.status);
            await sleep(400 * (attempt + 1));
            continue;
          }
          throw new Error('HTTP ' + r.res.status);
        }
        const res = await fetch(url, opts);
        if (res.ok) return await res.json();
        if (res.status === 429 || res.status >= 500) {
          lastErr = new Error('HTTP ' + res.status);
          /* ⚠️ ここの sleep は再試行経路にしかない。
             背面タブでは 1000ms にクランプされるが実害はない。
             正常系のループには絶対にタイマーを混ぜないこと。 */
          await sleep(400 * (attempt + 1));
          continue;
        }
        throw new Error('HTTP ' + res.status);
      } catch (e) {
        lastErr = e;
        if (attempt === CFG.RETRY - 1) break;
        await sleep(400 * (attempt + 1));
      }
    }
    throw lastErr || new Error('InnerTube への要求に失敗しました');
  }

  /* ==============================================================
     1 本ぶんの取得
     ============================================================== */
  async function runJob(job) {
    const t0 = performance.now();

    /* ---- ① watch ページ HTML（動画を再生する必要はない） ---- */
    const res = await fetch('/watch?v=' + encodeURIComponent(job.videoId), { credentials: 'include' });
    if (!res.ok) throw new Error('watch ページを取得できませんでした (HTTP ' + res.status + ')');
    const html = await res.text();
    if (job.cancelled) return;

    let cfg = cfgFromPage() || cfgFromHtml(html);
    if (!cfg) throw new Error('INNERTUBE_API_KEY / CONTEXT を取得できませんでした');

    const lenM = html.match(/"lengthSeconds"\s*:\s*"(\d+)"/);
    job.videoMs = lenM ? (parseInt(lenM[1], 10) * 1000) : 0;

    /* ★v2.8.0: playerResponse は「取得できなかった理由を分ける」ためだけでなく、
       配信中かどうかの判定にも要るので、liveChatRenderer の有無によらず常に取る。
       ⚠️ 1.5MB の HTML をもう一度なめることになる。実測値は done の parseMs へ出す。 */
    const prAll = findPlayerResponse(html);
    const live = detectLiveNow(prAll);
    job.live = live.live;
    job.liveBy = live.by;
    job.liveStartMs = live.live ? liveStartMsOf(prAll) : 0;
    job.lastCheckAt = Date.now();   // ★v2.11.0 再測: 最初の watch を1回目の確認とみなす

    const initial = findInitialData(html);
    if (job.live) {
      try { const v = viewersFromInitial(initial); if (v) setViewers(job, v, 'watch'); } catch (e) { }   // ★v2.13.0
    }
    let lcr = null;
    try {
      lcr = initial.contents.twoColumnWatchNextResults.conversationBar.liveChatRenderer;
    } catch (e) { lcr = null; }
    if (!lcr) {
      /* ★v2.6.4: 原因を分けて返す。A 側が文言を出し分けるため先頭に理由コードを付ける。
         書式は 'CODE: 説明'（半角コロン＋スペース区切り）。
           MEMBERS_ONLY     … 再生自体ができない（メンバー限定・年齢制限など）
           NOT_LIVE_ARCHIVE … ライブ配信のアーカイブではない（通常動画）
           CHAT_DISABLED    … 上 2 つに当たらず liveChatRenderer が無い
         ⚠ credentials:'include' は維持すること。ログイン状態で
            playabilityStatus の内容が変わるため、外すと判定が狂う。 */
      const pr = prAll;   /* ★v2.8.0: 上で取得済みのものを使う（二度なめない） */
      const st = pr && pr.playabilityStatus ? pr.playabilityStatus : null;
      const vd = pr && pr.videoDetails ? pr.videoDetails : null;

      if (st && st.status && st.status !== 'OK') {
        const reason = String(st.reason || (st.messages && st.messages[0]) || '').trim();
        throw new Error('MEMBERS_ONLY: この動画は再生できません'
          + (reason ? '（' + reason + '）' : '（メンバー限定または年齢制限の可能性）'));
      }
      if (vd && vd.isLiveContent !== true) {
        throw new Error('NOT_LIVE_ARCHIVE: ライブ配信のアーカイブではないため、チャットはありません');
      }
      throw new Error('CHAT_DISABLED: この配信ではチャットのリプレイが無効になっています');
    }

    let cont = pickReloadContinuation(lcr);
    if (!cont) throw new Error('チャットの continuation を取り出せませんでした');

    /* ★v2.8.0: live は「配信中」という第3の状態。complete:false を流用しない
       （A 側が「途中で失敗した」と表示してしまう）。
       liveBy は判定に効いたフィールド名。値は真偽だけで個人情報を含まない。 */
    post({
      ev: 'meta', requestId: job.requestId, videoId: job.videoId, ok: true,
      videoMs: job.videoMs, live: job.live, liveBy: job.liveBy
    });

    /* ---- ② continuation を辿る ---- */
    let offsetMs = 0;
    let reqs = 0;
    let noProgress = 0;
    let switched = false;
    let truncated = false;

    let buf = { comments: [], emoji: {} };
    let bufReqs = 0;
    let lastFlush = performance.now();

    /* ループ途中の送信専用。最後の1回はここを通さず done に同梱する。 */
    const flush = function () {
      if (!buf.comments.length) return;
      /* 保険。実測ではチャンク間の順序も保持されているが、
         JS の sort は安定なので同着の順序は壊れない。 */
      buf.comments.sort(function (a, b) { return a.t - b.t; });
      const last = buf.comments[buf.comments.length - 1].t;
      if (last > job.lastT) job.lastT = last;
      job.total += buf.comments.length;
      post({
        ev: 'chunk', requestId: job.requestId, videoId: job.videoId,
        seq: job.seq++, comments: buf.comments, emoji: buf.emoji, lastT: job.lastT,
        view: job.view,   /* ★v2.10.0 */
        liveRecovers: job.live ? job.liveRecovers : undefined   /* ★v2.11.0 */
      });
      buf = { comments: [], emoji: {} };
      bufReqs = 0;
      lastFlush = performance.now();
    };

    /* ★v2.11.0: ライブの出口。'continue' なら取り直した cont で続ける、'stop' なら終える。
       🔴 アーカイブでは呼ばない（終端が正常な終わり方なので）。 */
    let streak = 0;
    const liveExit = async function (kind, detail) {
      job.liveExits[kind] = (job.liveExits[kind] || 0) + 1;
      if (detail) job.recoverError = String(detail).slice(0, 200);
      job.livePhase = 'recover';   // ★再測: 心拍で A側へ「再接続中」を伝える
      for (;;) {
        if (job.cancelled) return 'stop';
        streak++;
        if (streak > CFG.LIVE_RECOVER_MAX) { job.endReason = 'RECOVERY_FAILED'; return 'stop'; }
        const wait = Math.min(CFG.LIVE_RECOVER_MAX_WAIT_MS, CFG.LIVE_RECOVER_BASE_MS * Math.pow(2, streak - 1));
        await sleep(wait);
        if (job.cancelled) return 'stop';
        let r;
        try { r = await recoverLive(job); }
        catch (e) { r = { ok: false, why: String(e && e.message ? e.message : e) }; }
        if (r.ended) { job.endReason = 'ENDED'; job.endBy = r.by; return 'stop'; }
        if (r.ok) {
          cont = r.cont;
          if (r.cfg) cfg = r.cfg;
          switched = false;          // 取り直した continuation は「上位」側を指す。v2.10.0 の切替をもう一度通す
          job.liveRecovers++;
          job.livePhase = 'poll';
          return 'continue';
        }
        job.recoverError = String(r.why || '').slice(0, 200);
      }
    };

    while (cont) {
      if (job.cancelled) return;
      if (job.live) {
        if (reqs >= CFG.LIVE_MAX_REQUESTS) { truncated = true; job.endReason = 'MAX_REQUESTS'; break; }
      } else if (reqs >= CFG.MAX_REQUESTS) { truncated = true; break; }

      let data;
      if (job.live) {
        /* ★v2.11.0: ライブでは回線エラーで取得全体を失敗にしない（出口④） */
        try { data = await postChat(cfg, cont, offsetMs, true); }
        catch (e) {
          if ((await liveExit('error', e && e.message ? e.message : e)) === 'continue') continue;
          break;
        }
      } else {
        data = await postChat(cfg, cont, offsetMs, false);
      }

      let lc = null;
      try { lc = data.continuationContents.liveChatContinuation; } catch (e) { lc = null; }
      if (!lc) {
        /* ★v2.7.5: 「このライブ ストリームではチャットは無効です。」と言われている応答を、
           理由を持たないまま 0 件の完走として扱わない。
           書式は既存に合わせる（'CODE: 説明' / 半角コロン＋スペース区切り）。
           新しいコードは作らない。A 側の出し分けは CHAT_DISABLED で実装済み（8-8節）。

           ⚠️ v2.6.4 の理由コード判定（上の liveChatRenderer が無いとき）とは別の場所。
              あちらは liveChatRenderer へ「到達できなかった」とき、
              こちらは「到達した後」。既存の判定は触っていない。
           🔴 1 回目かどうかで分けない。途中で返っても意味は同じである。
           🔴 messageRenderer が無いときは従来どおり break（正常な終端）。
              ここを変えると全取得が壊れる。 */
        let mr = null;
        try { mr = data.contents.messageRenderer; } catch (e) { mr = null; }
        /* ★v2.11.0: ライブの途中（2回目以降）は失敗にせず出口として扱う。
           配信が終わった直後に返ることがあり、終わったかどうかは recoverLive が判定する。
           1回目の messageRenderer は従来どおり CHAT_DISABLED（チャット無効の配信）。 */
        if (job.live && (reqs > 0 || !mr)) {
          if ((await liveExit(mr ? 'disabled' : 'noLc', mr ? textOf(mr.text) : '')) === 'continue') continue;
          break;
        }
        if (mr) {
          const notice = textOf(mr.text)
            || 'この配信ではチャットのリプレイが無効になっています';
          throw new Error('CHAT_DISABLED: ' + notice);
        }
        break;
      }

      /* 🔴 1 回目だけ「上位のチャット」→「全件」へ切り替える。
         この応答の actions は間引かれた側なので捨てて取り直す。
         ★v2.10.0: 上位を選んだ枠では index 0 のまま（すでに選ばれていれば切り替えず、この応答をそのまま使う）。 */
      if (!switched) {
        switched = true;
        const pick = pickChatView(lc, job.mode);
        job.view = pick.view;
        if (pick.cont) { cont = pick.cont; offsetMs = 0; continue; }
      }

      /* ★reqs は「捨てた1回」を数えない。
         こうしないと HEAD_IMMEDIATE が1つぶん食われ、
         段階1-F で測った値（検証アドオンの firstN / batch）と意味がずれる。
         1-D の実測 req 数（1,192 / 1,595 / 20）とも一致する。 */
      reqs++;
      job.reqs = reqs;

      const actions = Array.isArray(lc.actions) ? lc.actions : [];
      let added = 0;
      /* 🔴 位置は「最後に採用したコメントの t」で進めること。
         応答内の全アクションの最大時刻で進めてはいけない。
         ティッカーやメンバー加入など描画対象にならないアクションの時刻まで
         含めて進めると、次の要求で境界の数件を飛ばすことがある。
         実測: 73,230件の動画で 2件だけ欠けた（0.003%）。
         エラーも欠番も出ないため、件数を照合しないと気づけない。 */
      let lastCommentT = offsetMs;

      if (job.live) {
        /* ★v2.8.0 ライブ。実測（段階0）では replayChatItemAction は 0 件で、
           addChatItemAction が actions の直下に来る。
           各要素には clickTrackingParams が同居するが、見ないので影響しない。

           🔴 videoOffsetTimeMsec が無いので t を自分で作る。
              t = timestampUsec/1000 − 配信開始時刻 ＝ 配信開始からの経過ms。
              こうするとアーカイブ化後の videoOffsetTimeMsec と同じ意味になり、
              チャット欄の時刻表示も自然に出る。単調増加も保たれるので、
              A 側の二分探索・ソートを壊さない。
           ⚠️ startTimestamp が取れなかった場合は最初のコメントを 0 とみなす
              （負の値を A 側へ渡さないため）。 */
        for (const a of actions) {
          const item = a.addChatItemAction && a.addChatItemAction.item;
          if (!item) continue;
          const r = item.liveChatTextMessageRenderer || item.liveChatPaidMessageRenderer;
          const usec = r && r.timestampUsec ? parseInt(r.timestampUsec, 10) : 0;
          let t = 0;
          if (usec) {
            if (!job.liveStartMs) job.liveStartMs = usec / 1000;   // 保険
            t = Math.max(0, Math.round(usec / 1000 - job.liveStartMs));
          } else {
            t = job.lastT;
          }
          if (t < lastCommentT) t = lastCommentT;   // 昇順を必ず保つ
          const c = toComment(item, t, job, buf);
          if (c) { buf.comments.push(c); added++; if (t > lastCommentT) lastCommentT = t; }
        }
      } else {
        for (const a of actions) {
          const rep = a.replayChatItemAction;
          if (!rep) continue;   // ★ティッカーは addLiveChatTickerItemAction なのでここで落ちる
          const t = parseInt(rep.videoOffsetTimeMsec || '0', 10) || 0;
          const inner = Array.isArray(rep.actions) ? rep.actions : [];
          for (const ia of inner) {
            const item = ia.addChatItemAction && ia.addChatItemAction.item;
            if (!item) continue;
            const c = toComment(item, t, job, buf);
            if (c) { buf.comments.push(c); added++; if (t > lastCommentT) lastCommentT = t; }
          }
        }
      }

      /* ---- 束ね規則 ----
         検証用アドオン（chat-probe）の firstN / batch と同じ単位（リクエスト数）で
         数えている。1-F の計測結果をそのままここへ持ってこられるようにするため。 */
      bufReqs++;
      const now = performance.now();
      /* 🔴 ライブは束ねない。10 秒間隔 × FLUSH_REQS 20 = 200 秒ぶん溜め込むことになり、
         「配信中のチャット」として成立しなくなる。1 応答ごとにそのまま送る。
         中継コスト（約120ms）は 10 秒に 1 回なので問題にならない。 */
      if (buf.comments.length &&
          (job.live ||
           reqs <= CFG.HEAD_IMMEDIATE ||
           bufReqs >= CFG.FLUSH_REQS ||
           buf.comments.length >= CFG.FLUSH_MAX_COMMENTS ||
           (now - lastFlush) >= CFG.FLUSH_INTERVAL_MS)) {
        flush();
      }

      /* ---- 次の continuation ----
         ★v2.8.0: 入れ物名を決め打ちしない（アーカイブ liveChatReplayContinuationData /
         ライブ invalidationContinuationData）。timeoutMs も同じ入れ物から拾う。 */
      const nx = pickContinuationEntry(lc);
      const next = nx ? nx.token : null;

      if (job.live) {
        /* 🔴 ライブに NO_PROGRESS_LIMIT を適用してはいけない。
           誰も書き込まない 10 秒は actions 0 件が正常であり、
           3 回続いたら打ち切る既存の式では 30 秒で取得が死ぬ。
           終わるのは「次の continuation が返らなくなったとき」＝配信終了だけ。
           ⚠️ offsetMs も進めない（ライブでは送っていない）。 */
        if (!next) {
          /* ★v2.11.0: 出口②。従来はここで「配信終了」になっていた */
          if ((await liveExit('noNext', '')) === 'continue') continue;
          cont = null; break;
        }
        streak = 0;   // ★v2.11.0: 正常な応答が来たので連続回数を戻す
        job.lastOkAt = Date.now();
        if (added > 0) job.lastCommentAt = job.lastOkAt;
        kickViewers(job, cfg);   // ★v2.13.0: 待たない
        /* ★v2.11.0 再測: 応答が正常でも、一定間隔で watch を見て配信が終わっていないか確かめる。
           🔴 取り直せなかった（回線・材料なし）ときは何もしない。終了は「配信中ではない」と読めたときだけ。 */
        if (job.lastOkAt - job.lastCheckAt >= CFG.LIVE_CHECK_INTERVAL_MS) {
          job.lastCheckAt = job.lastOkAt;
          job.liveChecks++;
          let ck;
          try { ck = await recoverLive(job); }
          catch (e) { ck = { ok: false, why: String(e && e.message ? e.message : e) }; }
          if (job.cancelled) return;
          job.lastCheck = ck.ended ? 'ended' : (ck.ok ? 'live' : String(ck.why || '').slice(0, 80));
          if (ck.ended) { job.endReason = 'ENDED'; job.endBy = ck.by; cont = null; break; }
        }
        let waitMs = (nx && typeof nx.timeoutMs === 'number') ? nx.timeoutMs : CFG.LIVE_POLL_DEFAULT_MS;
        if (!(waitMs > 0)) waitMs = CFG.LIVE_POLL_DEFAULT_MS;
        waitMs = Math.max(CFG.LIVE_POLL_MIN_MS, Math.min(CFG.LIVE_POLL_MAX_MS, waitMs));
        job.livePollMs = waitMs;
        job.livePolls = (job.livePolls || 0) + 1;
        cont = next;
        /* ⚠️ ここだけは意図的に待つ。背面タブの 1000ms クランプは下限なので
           10,000ms の待機には影響しない。アーカイブ側は従来どおり待たない。 */
        await sleep(waitMs);
        continue;
      }

      /* ★playerOffsetMs を進めないと同じ位置を繰り返して無限ループになる */
      if (lastCommentT > offsetMs) {
        offsetMs = lastCommentT;
        noProgress = 0;
      } else if (added === 0) {
        if (++noProgress >= CFG.NO_PROGRESS_LIMIT) break;
      } else {
        noProgress = 0;
      }
      cont = next;
    }

    /* 🔴 最後のチャンクは done と「同じメッセージ」で送る。
       別々に投げると、受け手が done を受けて片付けたあとに最終チャンクが
       届き、そのぶんが丸ごと消える。
       段階1-F フェーズ1で検証アドオンが実際にこれを踏んだ（7回中7回、
       最後に終わった動画だけが最終チャンクを失った）。
       別メッセージにする設計は採らないこと。 */
    let tailComments = null, tailEmoji = null, tailSeq = null;
    if (buf.comments.length) {
      buf.comments.sort(function (a, b) { return a.t - b.t; });
      const lastT = buf.comments[buf.comments.length - 1].t;
      if (lastT > job.lastT) job.lastT = lastT;
      job.total += buf.comments.length;
      tailComments = buf.comments;
      tailEmoji = buf.emoji;
      tailSeq = job.seq++;
      buf = { comments: [], emoji: {} };
    }

    /* 🔴 ライブに「完走」は無い。videoMs も 0（lengthSeconds が "0" で返る）なので
       この式は元から null を返すが、null は A 側で true に丸められる。
       live:true を別に立てて、A 側が第3の状態として扱えるようにする。 */
    const complete = job.live
      ? null
      : (job.videoMs > 0
          ? (job.lastT >= job.videoMs - CFG.COMPLETE_TOLERANCE_MS)
          : null);

    post({
      ev: 'done', requestId: job.requestId, videoId: job.videoId, ok: true,
      seq: tailSeq, comments: tailComments, emoji: tailEmoji,
      total: job.total, complete: complete, truncated: truncated,
      lastT: job.lastT, videoMs: job.videoMs, reqs: reqs,
      live: job.live, liveBy: job.liveBy, livePolls: job.livePolls || 0,
      view: job.view,   /* ★v2.10.0 */
      /* ★v2.11.0: ライブの終わり方。ENDED（配信中でなくなった）/ RECOVERY_FAILED / MAX_REQUESTS。
         アーカイブでは付けない（null）。 */
      endReason: job.live ? (job.endReason || 'ENDED') : null,
      endBy: job.endBy, liveRecovers: job.liveRecovers, liveExits: job.liveExits,
      recoverError: job.recoverError,
      elapsed: Math.round(performance.now() - t0)
    });
  }

  /* ==============================================================
     キュー
     ============================================================== */
  function pump() {
    while (running < CFG.CONCURRENCY && queue.length) {
      const job = queue.shift();
      if (job.cancelled) { jobs.delete(job.requestId); continue; }
      running++;
      job.startedAt = Date.now();
      runJob(job).catch(function (err) {
        if (job.cancelled) return;
        post({
          ev: 'done', requestId: job.requestId, videoId: job.videoId, ok: false,
          total: job.total, complete: false, truncated: false,
          lastT: job.lastT, videoMs: job.videoMs, reqs: job.reqs, elapsed: 0,
          live: job.live, liveBy: job.liveBy, livePolls: job.livePolls || 0,
          error: String(err && err.message ? err.message : err)
        });
      }).then(function () {
        running--;
        jobs.delete(job.requestId);
        pump();
        stopPingIfIdle();
      });
    }
    startPing();
  }

  function enqueue(requestId, videoId, mode) {
    if (!requestId || !videoId) return;
    if (jobs.has(requestId)) return;
    const job = {
      requestId: requestId, videoId: videoId,
      /* ★v2.10.0: 'top' = 上位のチャット / 'all' = すべてのチャット（既定）。
         view は 1回目の応答で実際に選ばれた側（'top' / 'all' / 'unknown'）。 */
      mode: mode === 'top' ? 'top' : 'all', view: 'unknown',
      cancelled: false, seq: 0, total: 0, lastT: 0, reqs: 0, videoMs: 0,
      /* ★v2.8.0 */
      live: false, liveBy: 'none', liveStartMs: 0, livePolls: 0, livePollMs: 0,
      /* ★v2.11.0 自動復帰の記録 */
      liveRecovers: 0, liveExits: {}, endReason: null, endBy: null, recoverError: null,
      /* ★v2.11.0 再測: 定期確認と心拍で送る観測値 */
      liveChecks: 0, lastCheck: null, lastCheckAt: 0, lastOkAt: 0, lastCommentAt: 0, livePhase: 'poll',
      seen: new Set(), emojiAll: {}
    };
    cancelIdleClose();
    jobs.set(requestId, job);
    queue.push(job);
    pump();
  }

  /* ジョブが空になったら「もう用済み」を通知する。
     タブを閉じるのは background の仕事で、ここは合図を出すだけ。 */
  function scheduleIdleClose() {
    if (idleTimer) { clearTimeout(idleTimer); idleTimer = null; }
    if (!CFG.IDLE_CLOSE_MS || jobs.size) return;
    idleTimer = setTimeout(function () {
      idleTimer = null;
      if (jobs.size) return;            // 待っている間に新しい要求が来た
      post({ ev: 'idle' });
    }, CFG.IDLE_CLOSE_MS);
  }

  function cancelIdleClose() {
    if (idleTimer) { clearTimeout(idleTimer); idleTimer = null; }
  }

  function cancel(requestId) {
    const job = jobs.get(requestId);
    if (!job) return;
    job.cancelled = true;
    const i = queue.indexOf(job);
    if (i >= 0) { queue.splice(i, 1); jobs.delete(requestId); }
    stopPingIfIdle();
  }

  /* A 側の watchdog を維持する心拍。
     順番待ちの枠にも「残り何本待ちか」を伝えるために使う。 */
  function startPing() {
    if (pingTimer || !jobs.size) return;
    pingTimer = setInterval(function () {
      if (!jobs.size) { stopPingIfIdle(); return; }
      const active = [], waiting = [];
      jobs.forEach(function (j) {
        const e = { requestId: j.requestId, videoId: j.videoId, total: j.total, lastT: j.lastT };
        /* ★v2.11.0 再測: ライブは取得中の様子を心拍で送る（done まで待つと配信中に何も見えない）。
           🔴 background.js / content_controller.js は active / waiting を丸ごと転送するので、中継の変更は要らない。 */
        if (j.live) {
          const now = Date.now();
          e.live = true;
          e.livePolls = j.livePolls || 0;
          e.liveRecovers = j.liveRecovers;
          e.liveExits = j.liveExits;
          e.liveChecks = j.liveChecks;
          e.lastCheck = j.lastCheck;
          e.livePhase = j.livePhase;
          e.lastOkAgoMs = j.lastOkAt ? now - j.lastOkAt : null;
          e.lastCommentAgoMs = j.lastCommentAt ? now - j.lastCommentAt : null;
          e.recoverError = j.recoverError;
          /* ★v2.13.0: 視聴者数（取れていなければ null） */
          e.viewers = (typeof j.viewers === 'number') ? j.viewers : null;
          e.viewersText = j.viewersText || null;
          e.viewersAgoMs = j.viewersAt ? now - j.viewersAt : null;
          e.viewersBy = j.viewersBy || null;
          e.viewersError = j.viewersError || null;
          e.viewersOk = j.viewersOk || 0;
          e.viewersFails = j.viewersFails || 0;
        }
        if (queue.indexOf(j) >= 0) { e.pos = queue.indexOf(j) + 1; waiting.push(e); }
        else active.push(e);
      });
      post({ ev: 'ping', active: active, waiting: waiting });
    }, CFG.PING_INTERVAL_MS);
  }

  function stopPingIfIdle() {
    if (pingTimer && !jobs.size) { clearInterval(pingTimer); pingTimer = null; }
    if (!jobs.size) scheduleIdleClose();
  }

  /* ==============================================================
     ★v2.16.0（アドオン 2.14.0）: 配信中のライブへのコメント投稿
     スパイク C1（2026-10-25）で実測: 取得と同じ認証で send_message に送れる。
     🔴 送るための params は /live_chat ページにだけある（watch にも get_live_chat の応答にも無い）。
     🔴 文面は A側で利用者が毎回手で打ったものだけを送る。ここで文を作ったり補ったりしない。
     🔴 送り直すのは HTTP 4xx（429 を除く＝送れていないことが確か）のときだけ・1回だけ。
        打ち切り・回線エラー・5xx は届いている可能性があるので送り直さない（二重投稿を避ける）。
     ============================================================== */
  const POST_TIMEOUT_MS = 15000;
  const postParams = new Map();   // videoId → { params, placeholder, at }

  function plainText(t) {
    if (!t) return '';
    if (t.simpleText) return String(t.simpleText);
    if (t.runs) return t.runs.map(function (r) { return r.text || ''; }).join('');
    return '';
  }

  /* ★v2.17.0: YouTube にログインしているか（投稿の認証ヘッダと同じ Cookie で見る） */
  function hasAuthCookie() {
    try { return !!pickAuthCookie(document.cookie); } catch (e) { return false; }
  }

  /* /live_chat から params・投稿できるか・できない理由・入力欄の案内文を読む */
  async function loadPostParams(videoId) {
    /* ★v2.17.0: ログインしていなければ読まずに返す（A側が「ログイン」ボタンを出す） */
    if (!hasAuthCookie()) return { canPost: false, needLogin: true, reason: 'YouTube にログインしていません', cfg: null };
    const r = await fetchTimed('/live_chat?is_popout=1&v=' + encodeURIComponent(videoId),
      { credentials: 'include' }, POST_TIMEOUT_MS, 'text');
    if (!r.res.ok) throw new Error('チャットのページを読めません（HTTP ' + r.res.status + '）');
    const html = r.body;
    const d = findInitialData(html);
    const lcr = d && d.contents && d.contents.liveChatRenderer;
    if (!lcr) return { canPost: false, reason: 'この配信のチャットが見つかりません（配信が終わった・チャットが無効など）', cfg: null };
    const ap = lcr.actionPanel || null;
    const input = ap && ap.liveChatMessageInputRenderer;
    let params = null, placeholder = '';
    try { params = input.sendButton.buttonRenderer.serviceEndpoint.sendLiveChatMessageEndpoint.params; } catch (e) { params = null; }
    try { placeholder = plainText(input.inputField.liveChatTextInputFieldRenderer.placeholder); } catch (e) { placeholder = ''; }
    /* ★v2.17.0: 今読んだページの ytcfg を先に使う（取得タブを開いたあとにログインした場合、タブの ytcfg はログイン前のまま） */
    const cfg = cfgFromHtml(html) || cfgFromPage();
    if (!input || !params) {
      let reason = '';
      /* ★v2.20.2（アドオン 2.18.1）: チャンネルの無いアカウントは、文面が空でチャンネルの作成への案内だけが入る */
      if (ap && histFind(ap, 'channelCreationFormEndpoint')) reason = 'YouTube のチャンネルがないので投稿できません。YouTube で作ってから 🔄 を押してください';
      else if (ap) { const inner = ap[Object.keys(ap)[0]] || {}; reason = plainText(inner.message) || plainText(inner.text); }
      if (!reason) reason = ap ? 'この配信には今は投稿できません' : 'ログインしていないか、この配信には投稿できません';
      return { canPost: false, reason: reason.slice(0, 200), cfg: cfg };
    }
    postParams.set(videoId, { params: params, placeholder: placeholder, cfg: cfg, at: Date.now() });
    return { canPost: true, params: params, placeholder: placeholder, cfg: cfg };
  }

  async function sendOnce(cfg, params, text) {
    const headers = { 'content-type': 'application/json' };
    const auth = await buildAuthHeaders();
    if (auth) for (const k of Object.keys(auth)) headers[k] = auth[k];
    const body = JSON.stringify({
      context: cfg.ctx, params: params,
      richMessage: { textSegments: [{ text: text }] },
      clientMessageId: 'sp' + Date.now().toString(36) + Math.random().toString(36).slice(2, 8)
    });
    const r = await fetchTimed('/youtubei/v1/live_chat/send_message?key=' + encodeURIComponent(cfg.key) + '&prettyPrint=false',
      { method: 'POST', credentials: 'include', headers: headers, body: body }, POST_TIMEOUT_MS, 'json');
    let echo = false;
    if (r.res.ok && r.body && r.body.actions) {
      r.body.actions.forEach(function (a) {
        const it = a && a.addChatItemAction && a.addChatItemAction.item;
        const m = it && it.liveChatTextMessageRenderer;
        if (m && plainText(m.message) === text) echo = true;
      });
    }
    return { status: r.res.status, ok: r.res.ok, echo: echo };
  }

  async function chatPost(d) {
    const out = { ev: 'post', requestId: d.requestId, videoId: d.videoId, ok: false, canPost: null, reason: null, placeholder: null, httpStatus: null, echo: false, error: null, needLogin: false };
    let sending = false;   // send_message を叩いたあとの例外は「届いたか分からない」
    cancelIdleClose();
    try {
      const text = String(d.text == null ? '' : d.text).trim();
      if (!d.videoId) throw new Error('videoId が指定されていません');
      if (!d.dryRun && (!text || text.length > 200)) throw new Error('本文は1〜200字です');
      let prep = null;
      const known = postParams.get(d.videoId);
      if (d.dryRun || !known) prep = await loadPostParams(d.videoId);
      else prep = { canPost: true, params: known.params, placeholder: known.placeholder, cfg: known.cfg || cfgFromPage() };
      out.canPost = prep.canPost;
      out.reason = prep.reason || null;
      out.placeholder = prep.placeholder || null;
      if (!prep.canPost) { out.error = prep.reason; return out; }
      if (d.dryRun) { out.ok = true; return out; }
      let cfg = prep.cfg;
      if (!cfg) { const again = await loadPostParams(d.videoId); cfg = again.cfg; }
      if (!cfg) throw new Error('INNERTUBE_API_KEY / CONTEXT を取得できませんでした');
      sending = true;
      let s = await sendOnce(cfg, prep.params, text);
      if (!s.ok && s.status >= 400 && s.status < 500 && s.status !== 429) {
        /* params が古い可能性。取り直して1回だけ送り直す（4xx は送れていないことが確か） */
        postParams.delete(d.videoId);
        const fresh = await loadPostParams(d.videoId);
        out.canPost = fresh.canPost; out.reason = fresh.reason || null;
        if (!fresh.canPost) { out.httpStatus = s.status; out.error = fresh.reason; return out; }
        s = await sendOnce(fresh.cfg || cfg, fresh.params, text);
      }
      out.httpStatus = s.status;
      out.ok = s.ok;
      out.echo = s.echo;
      if (!s.ok) out.error = '送信できませんでした（HTTP ' + s.status + '）';
    } catch (e) {
      const m = String(e && e.message ? e.message : e).slice(0, 200);
      out.error = sending ? '送信の応答がありません（' + m + '）。届いたかどうか分からないので、チャット欄で確かめてから送り直してください' : m;
    } finally {
      /* ★v2.17.0: 送れなかった・投稿できないとき、ログインしていなければ A側にそう伝える */
      if (!out.ok || out.canPost === false) out.needLogin = !hasAuthCookie();
      post(out);
      if (!jobs.size) scheduleIdleClose();
    }
    return out;
  }

  /* ==============================================================
     ★v2.19.0 YouTube の視聴履歴（スパイク H1 ─ browse / FEhistory）
     🔴 1ページ 3.4MB・199件なので、ここで30件に絞ってから A側へ送る。
     🔴 ショートは除く。同じ動画は最初（新しい方）だけ。
     ============================================================== */
  const HIST_MAX = 30;
  const HIST_TIMEOUT_MS = 20000;
  function histDig(o, path) { let v = o; for (let i = 0; i < path.length; i++) { if (!v) return undefined; v = v[path[i]]; } return v; }
  function histText(t) {
    if (!t) return '';
    if (typeof t === 'string') return t;
    if (t.content != null) return String(t.content);
    if (t.simpleText != null) return String(t.simpleText);
    if (Array.isArray(t.runs)) return t.runs.map(function (r) { return r.text || ''; }).join('');
    return '';
  }
  /* o の中で最初に見つかる key の値（深さ12まで・前から順に） */
  function histFind(o, key) {
    const stack = [[o, 0]];
    while (stack.length) {
      const top = stack.shift(), v = top[0], d = top[1];
      if (!v || typeof v !== 'object' || d > 12) continue;
      if (Object.prototype.hasOwnProperty.call(v, key)) return v[key];
      for (const k in v) if (v[k] && typeof v[k] === 'object') stack.push([v[k], d + 1]);
    }
    return undefined;
  }
  function histCut(s) { s = String(s || '').replace(/\s+/g, ' ').trim(); return s.length > 200 ? s.slice(0, 200) : s; }
  function histItem(kind, o) {
    if (kind === 'videoRenderer') {
      const ov = histFind(o, 'thumbnailOverlayResumePlaybackRenderer');
      return {
        id: o.videoId || null, title: histText(o.title),
        channel: histText(o.ownerText || o.shortBylineText || o.longBylineText),
        len: histText(o.lengthText),
        pct: ov && typeof ov.percentDurationWatched === 'number' ? ov.percentDurationWatched : null
      };
    }
    /* lockupViewModel */
    const meta = histDig(o, ['metadata', 'lockupMetadataViewModel']) || {};
    const rows = histDig(meta, ['metadata', 'contentMetadataViewModel', 'metadataRows']) || [];
    let channel = '';
    for (let i = 0; i < rows.length && !channel; i++) {
      const parts = rows[i] && rows[i].metadataParts;
      if (parts && parts[0]) channel = histText(parts[0].text);
    }
    const badge = histFind(o.contentImage, 'thumbnailBadgeViewModel');
    const bar = histFind(o.contentImage, 'thumbnailOverlayProgressBarViewModel');
    return {
      id: o.contentId || null, title: histText(meta.title), channel: channel,
      len: badge ? histText(badge.text) : '',
      pct: bar && typeof bar.startPercent === 'number' ? bar.startPercent : null
    };
  }
  function histExtract(root, out, seen) {
    const stack = [root];
    while (stack.length && out.length < HIST_MAX) {
      const v = stack.pop();
      if (!v || typeof v !== 'object') continue;
      if (Array.isArray(v)) { for (let a = v.length - 1; a >= 0; a--) stack.push(v[a]); continue; }
      if (v.shortsLockupViewModel || v.reelItemRenderer) { out.shorts++; continue; }   // 🔴 ショートは除く
      let kind = null;
      if (v.lockupViewModel) kind = 'lockupViewModel';
      else if (v.videoRenderer) kind = 'videoRenderer';
      if (kind) {
        const o = v[kind];
        if (kind === 'lockupViewModel' && o.contentType && o.contentType !== 'LOCKUP_CONTENT_TYPE_VIDEO') continue;
        const it = histItem(kind, o);
        if (it.id && /^[A-Za-z0-9_-]{11}$/.test(it.id) && !seen[it.id]) {
          seen[it.id] = 1;
          out.push({ id: it.id, title: histCut(it.title), channel: histCut(it.channel), len: histCut(it.len).slice(0, 20),
            pct: (typeof it.pct === 'number' && isFinite(it.pct)) ? Math.max(0, Math.min(100, Math.round(it.pct))) : null });
        } else if (it.id) out.dups++;
        continue;   // 項目の中は下りない
      }
      /* 🔴 画面の並び順を保つ（後ろから積むと先頭から取り出せる） */
      const ks = Object.keys(v);
      for (let q = ks.length - 1; q >= 0; q--) if (v[ks[q]] && typeof v[ks[q]] === 'object') stack.push(v[ks[q]]);
    }
  }
  async function ytHistory(d) {
    const out = { ev: 'history', requestId: d.requestId, ok: false, needLogin: false, items: null, error: null, httpStatus: null };
    cancelIdleClose();
    try {
      if (!hasAuthCookie()) { out.needLogin = true; out.error = 'YouTube にログインしていません'; return out; }
      let cfg = cfgFromPage();
      if (!cfg) {
        const h = await fetchTimed('/', { credentials: 'include' }, HIST_TIMEOUT_MS, 'text');
        if (h.res.ok) cfg = cfgFromHtml(h.body);
      }
      if (!cfg) throw new Error('INNERTUBE_API_KEY / CONTEXT を取得できませんでした');
      const headers = Object.assign({ 'Content-Type': 'application/json' }, (await buildAuthHeaders()) || {});
      const r = await fetchTimed('/youtubei/v1/browse?key=' + encodeURIComponent(cfg.key) + '&prettyPrint=false', {
        method: 'POST', credentials: 'include', headers: headers,
        body: JSON.stringify({ context: cfg.ctx, browseId: 'FEhistory' })
      }, HIST_TIMEOUT_MS, 'json');
      out.httpStatus = r.res.status;
      if (!r.res.ok) {
        if (r.res.status === 401 || r.res.status === 403) out.needLogin = !hasAuthCookie();
        throw new Error('履歴を読めません（HTTP ' + r.res.status + '）');
      }
      const items = []; items.shorts = 0; items.dups = 0;
      histExtract(r.body, items, {});
      out.shorts = items.shorts; out.dups = items.dups;
      out.items = items.slice(0, HIST_MAX);
      out.ok = true;
    } catch (e) {
      out.error = String(e && e.message ? e.message : e).slice(0, 200);
    } finally {
      post(out);
      if (!jobs.size) scheduleIdleClose();
    }
    return out;
  }

  /* ==============================================================
     ★v2.20.0 動画の概要欄とコメント欄（スパイク I1 ─ next）
     🔴 1回の応答が 300〜750KB なので、ここで必要な項目だけにして A側へ送る。
     🔴 次のページの token は「一番上の continuationItems の末尾」だけを見る（findAll すると返信の続きを拾う）。
     op:'desc' → 概要欄・見出し・コメントの入り口の token / op:'page' → コメントの1ページ（続き・並べ替え・返信も同じ形）
     ============================================================== */
  const INFO_TIMEOUT_MS = 20000;
  const INFO_DESC_MAX = 10000, INFO_TEXT_MAX = 5000, INFO_RUNS_MAX = 300;
  function infoFindOne(o, key, depth) {
    /* o の中で最初に見つかる key を持つ物（その物そのもの）。深さ優先・前から順に */
    const stack = [[o, 0]], lim = depth || 40;
    while (stack.length) {
      const top = stack.pop(), v = top[0], d = top[1];
      if (!v || typeof v !== 'object' || d > lim) continue;
      if (!Array.isArray(v) && Object.prototype.hasOwnProperty.call(v, key)) return v;
      const ks = Object.keys(v);
      for (let i = ks.length - 1; i >= 0; i--) if (v[ks[i]] && typeof v[ks[i]] === 'object') stack.push([v[ks[i]], d + 1]);
    }
    return null;
  }
  function infoToken(o) {
    const h = infoFindOne(o, 'continuationCommand', 12);
    return (h && h.continuationCommand && typeof h.continuationCommand.token === 'string') ? h.continuationCommand.token : null;
  }
  function infoAbsUrl(u) {
    u = String(u || '');
    if (u.indexOf('/') === 0 && u.indexOf('//') !== 0) u = 'https://www.youtube.com' + u;
    return /^https?:\/\//i.test(u) ? u.slice(0, 2000) : null;
  }
  /* 1つの run の行き先 → {k, t, v, u} */
  function infoRunTarget(cmd, videoId) {
    if (!cmd || typeof cmd !== 'object') return null;
    const meta = cmd.commandMetadata && cmd.commandMetadata.webCommandMetadata;
    const metaUrl = meta && meta.url ? infoAbsUrl(meta.url) : null;
    const w = cmd.watchEndpoint;
    if (w && typeof w.videoId === 'string' && /^[A-Za-z0-9_-]{11}$/.test(w.videoId)) {
      const t = (typeof w.startTimeSeconds === 'number' && isFinite(w.startTimeSeconds)) ? Math.max(0, Math.floor(w.startTimeSeconds)) : null;
      if (w.videoId === videoId && t != null) return { k: 'seek', t: t };
      return { k: 'video', v: w.videoId, t: t };
    }
    const ue = cmd.urlEndpoint;
    if (ue && ue.url) { const u = infoAbsUrl(ue.url); return u ? { k: 'url', u: u } : null; }
    const b = cmd.browseEndpoint;
    if (b && typeof b.browseId === 'string') {
      const u = metaUrl || (b.canonicalBaseUrl ? infoAbsUrl(b.canonicalBaseUrl) : null);
      if (!u) return null;
      if (b.browseId === 'FEhashtag') return { k: 'hashtag', u: u };
      if (b.browseId.indexOf('UC') === 0) return { k: 'channel', u: u };
      return { k: 'yt', u: u };
    }
    if (metaUrl) return { k: 'yt', u: metaUrl };
    return null;
  }
  /* commandRuns → 範囲が本文に収まり、重ならないものだけ（前から） */
  function infoRuns(commandRuns, len, videoId) {
    const out = [];
    if (!Array.isArray(commandRuns)) return out;
    const rs = commandRuns.slice().sort(function (a, b) { return (a.startIndex || 0) - (b.startIndex || 0); });
    let end = 0;
    for (let i = 0; i < rs.length && out.length < INFO_RUNS_MAX; i++) {
      const r = rs[i], s = r.startIndex || 0, l = r.length || 0;
      if (!(l > 0) || s < end || s + l > len) continue;
      const cmd = r.onTap && r.onTap.innertubeCommand;
      const tg = infoRunTarget(cmd, videoId);
      if (!tg) continue;
      tg.s = s; tg.l = l;
      out.push(tg); end = s + l;
    }
    return out;
  }
  function infoText(t) { return histText(t); }
  function infoCut(s, n) { s = String(s || ''); return s.length > n ? s.slice(0, n) : s; }
  async function infoNext(body) {
    let cfg = cfgFromPage();
    if (!cfg) {
      const h = await fetchTimed('/', { credentials: 'include' }, INFO_TIMEOUT_MS, 'text');
      if (h.res.ok) cfg = cfgFromHtml(h.body);
    }
    if (!cfg) throw new Error('INNERTUBE_API_KEY / CONTEXT を取得できませんでした');
    const headers = Object.assign({ 'Content-Type': 'application/json' }, (await buildAuthHeaders()) || {});
    const r = await fetchTimed('/youtubei/v1/next?key=' + encodeURIComponent(cfg.key) + '&prettyPrint=false', {
      method: 'POST', credentials: 'include', headers: headers,
      body: JSON.stringify(Object.assign({ context: cfg.ctx }, body))
    }, INFO_TIMEOUT_MS, 'json');
    return r;
  }
  function infoDesc(root, videoId) {
    const sec = infoFindOne(root, 'videoSecondaryInfoRenderer');
    const pri = infoFindOne(root, 'videoPrimaryInfoRenderer');
    const ad = sec && sec.videoSecondaryInfoRenderer.attributedDescription;
    const content = infoCut(ad && typeof ad.content === 'string' ? ad.content : '', INFO_DESC_MAX);
    const p = pri ? pri.videoPrimaryInfoRenderer : {};
    const vc = p.viewCount && p.viewCount.videoViewCountRenderer;
    let commentsToken = null, commentsOff = false;
    const secs = [];
    (function walk(o, d) {
      if (!o || typeof o !== 'object' || d > 30 || secs.length) return;
      if (o.itemSectionRenderer && o.itemSectionRenderer.sectionIdentifier === 'comment-item-section') { secs.push(o.itemSectionRenderer); return; }
      for (const k in o) if (o[k] && typeof o[k] === 'object') walk(o[k], d + 1);
    })(root, 0);
    if (secs.length) {
      const cs = secs[0].contents || [];
      for (let i = cs.length - 1; i >= 0 && !commentsToken; i--) if (cs[i] && cs[i].continuationItemRenderer) commentsToken = infoToken(cs[i].continuationItemRenderer);
      if (!commentsToken && infoFindOne(secs[0], 'messageRenderer')) commentsOff = true;
    } else commentsOff = true;
    return {
      content: content,
      runs: infoRuns(ad && ad.commandRuns, content.length, videoId),
      views: infoCut(vc ? infoText(vc.viewCount || vc.shortViewCount) : infoText(p.viewCount), 80),
      date: infoCut(infoText(p.dateText), 80),
      rel: infoCut(infoText(p.relativeDateText), 80),
      commentsToken: commentsToken,
      commentsOff: commentsOff
    };
  }
  function infoPage(root, videoId) {
    const payload = {};
    const muts = (root.frameworkUpdates && root.frameworkUpdates.entityBatchUpdate && root.frameworkUpdates.entityBatchUpdate.mutations) || [];
    for (let i = 0; i < muts.length; i++) {
      const c = muts[i] && muts[i].payload && muts[i].payload.commentEntityPayload;
      if (c && c.key) payload[c.key] = c;
    }
    const eps = Array.isArray(root.onResponseReceivedEndpoints) ? root.onResponseReceivedEndpoints : [];
    const out = { header: null, items: [], next: null };
    for (let e = 0; e < eps.length; e++) {
      const act = eps[e].reloadContinuationItemsCommand || eps[e].appendContinuationItemsAction;
      const list = act && Array.isArray(act.continuationItems) ? act.continuationItems : [];
      for (let j = 0; j < list.length; j++) {
        const it = list[j];
        if (!it) continue;
        if (it.commentsHeaderRenderer) {
          const h = it.commentsHeaderRenderer;
          const sm = infoFindOne(h, 'sortFilterSubMenuRenderer');
          const sub = sm ? (sm.sortFilterSubMenuRenderer.subMenuItems || []) : [];
          out.header = {
            count: infoCut(infoText(h.countText) || infoText(h.commentsCount), 40),
            sort: sub.slice(0, 4).map(function (s) { return { title: infoCut(infoText(s.title), 40), selected: !!s.selected, token: infoToken(s.serviceEndpoint || s) }; })
          };
          continue;
        }
        let vm = null, thr = null;
        if (it.commentThreadRenderer) { thr = it.commentThreadRenderer; vm = thr.commentViewModel && (thr.commentViewModel.commentViewModel || thr.commentViewModel); }
        else if (it.commentViewModel) vm = it.commentViewModel.commentKey ? it.commentViewModel : it.commentViewModel.commentViewModel;
        if (vm && vm.commentKey) {
          const c = payload[vm.commentKey];
          if (!c) continue;
          const pr = c.properties || {}, au = c.author || {}, tb = c.toolbar || {};
          const ct = pr.content || {};
          const text = infoCut(typeof ct.content === 'string' ? ct.content : '', INFO_TEXT_MAX);
          const av = typeof au.avatarThumbnailUrl === 'string' && /^https:\/\//.test(au.avatarThumbnailUrl) ? au.avatarThumbnailUrl.slice(0, 500) : null;
          out.items.push({
            key: infoCut(vm.commentKey, 200), text: text, runs: infoRuns(ct.commandRuns, text.length, videoId),
            author: infoCut(au.displayName, 100), avatar: av, published: infoCut(pr.publishedTime, 40),
            likes: infoCut(tb.likeCountNotliked, 20), replies: infoCut(tb.replyCount, 20),
            repliesToken: thr && thr.replies ? infoToken(thr.replies) : null,
            level: typeof pr.replyLevel === 'number' ? pr.replyLevel : 0
          });
          continue;
        }
        /* 🔴 次のページは一番上の並びの末尾の continuation だけ */
        if (j === list.length - 1 && it.continuationItemRenderer) out.next = infoToken(it.continuationItemRenderer);
      }
    }
    return out;
  }
  async function ytInfo(d) {
    const out = { ev: 'info', requestId: d.requestId, videoId: d.videoId, op: d.op, ok: false, desc: null, page: null, error: null, httpStatus: null };
    cancelIdleClose();
    try {
      if (!/^[A-Za-z0-9_-]{11}$/.test(String(d.videoId || ''))) throw new Error('動画 ID が正しくありません');
      let r;
      if (d.op === 'desc') r = await infoNext({ videoId: d.videoId });
      else if (d.op === 'page' && typeof d.token === 'string' && d.token) r = await infoNext({ continuation: d.token });
      else throw new Error('不明な要求です（op=' + d.op + '）');
      out.httpStatus = r.res.status;
      if (!r.res.ok) throw new Error('読めません（HTTP ' + r.res.status + '）');
      if (d.op === 'desc') out.desc = infoDesc(r.body, d.videoId);
      else out.page = infoPage(r.body, d.videoId);
      out.ok = true;
    } catch (e) {
      out.error = String(e && e.message ? e.message : e).slice(0, 200);
    } finally {
      post(out);
      if (!jobs.size) scheduleIdleClose();
    }
    return out;
  }

  /* ==============================================================
     ISOLATED からの指示を受ける
     ============================================================== */
  window.addEventListener('message', function (e) {
    if (e.source !== window) return;                 // 必須
    const d = e.data;
    if (!d || d[CMD] !== 1) return;
    if (d.cmd === 'CHAT_ENQUEUE') enqueue(d.requestId, d.videoId, d.mode);
    else if (d.cmd === 'CHAT_CANCEL') cancel(d.requestId);
    else if (d.cmd === 'CHAT_POST') chatPost(d);   /* ★v2.16.0 */
    else if (d.cmd === 'CHAT_HISTORY') ytHistory(d);   /* ★v2.19.0（アドオン 2.17.0） */
    else if (d.cmd === 'CHAT_INFO') ytInfo(d);   /* ★v2.20.0（アドオン 2.18.0） */
    else if (d.cmd === 'CHAT_CONFIG' && d.config) {
      /* 段階 1-F の計測用。実行中に束ね方を差し替えられる。 */
      for (const k of Object.keys(d.config)) {
        if (Object.prototype.hasOwnProperty.call(CFG, k)) CFG[k] = d.config[k];
      }
      post({ ev: 'config', config: JSON.parse(JSON.stringify(CFG)) });
      if (!jobs.size) scheduleIdleClose();   // 方針が変わったら計り直す
    }
  });

  /* 取得タブのコンソールから叩ける診断口 */
  window.__syncChatEngine = {
    version: ENGINE_VERSION,
    /* 注入側が最後に置いた版数。version と違えば旧エンジンが生き残っている。 */
    expected: function () { return window.__SYNC_CHAT_EXPECTED_VERSION || '(unknown)'; },
    stale: function () { return ENGINE_VERSION !== (window.__SYNC_CHAT_EXPECTED_VERSION || ENGINE_VERSION); },
    cfg: CFG,
    /* ★v2.7.5: 認証ヘッダを組み立てられているか。🔴 値は返さない。 */
    auth: function () {
      return {
        組み立て成功: authStat.built,
        ヘッダ無しで送信: authStat.skipped,
        使ったCookie名: authStat.name || '(なし)',
        直近の理由: authStat.reason || '(なし)'
      };
    },
    stats: function () {
      const rows = [];
      jobs.forEach(function (j) {
        rows.push({
          requestId: j.requestId, videoId: j.videoId,
          待機中: queue.indexOf(j) >= 0, 件数: j.total,
          req: j.reqs, 最終位置ms: j.lastT, 動画長ms: j.videoMs,
          配信中: !!j.live, 判定元: j.liveBy, ポーリング回数: j.livePolls || 0,
          ポーリング間隔ms: j.livePollMs || 0
        });
      });
      if (console.table) console.table(rows);
      return rows;
    },
    enqueue: enqueue,
    cancel: cancel,
    /* ★v2.16.0: 覚えている params の数（🔴 中身は返さない） */
    postParamsCount: function () { return postParams.size; }
  };

  post({ ev: 'ready', version: ENGINE_VERSION });
})();
