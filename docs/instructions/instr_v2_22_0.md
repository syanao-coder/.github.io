# v2.22.0 指示書 ─ 埋め込みで再生できない枠を、自動で YouTube の視聴ページに切り替える

発行: 2026-12-30（Claude Code）
基点: `index.html` v2.21.0 / アドオン 2.19.0 / `debug_suite.js` v1.35.0
読む仕様書: `get-dev-workflow` / `get-debug-suite` / `get-ui-spec` 2節（再生可否の確定と枠内通知）・10節（音量）/ `get-protocol-spec` 0節（版数）・2節（経路）・4節（`EXTERNAL_SYNC_EVENT` と枠の中の YouTube）・8節（`onError` の罠）・11節 / `get-mgmt-guide` 1節 / 記録 `spike_members_m1.md`・`spike_members_m2.md`
種別: **マイナー**（A↔枠の中のアドオンに `SYNC_WATCH_CMD` / `SYNC_WATCH_STATE` を足す・新しい権限 `declarativeNetRequest`）。🔴 **アドオン 2.20.0**（`ADDON_REQUIRED_VERSION` も 2.20.0・`v2.20.0.zip`）

## 1. やること（利用者の報告 2026-12-30「メン限の動画で同時視聴しようとするとこのライブ イベントはご覧いただけません。と出てしまいました」→ スパイク M1・M2 → 選択「自動で切替えて作る」）

| # | やること | 箇所（文字列で示す） |
| :-: | :--- | :--- |
| 1 | アドオン: `declarativeNetRequest` の静的な決まり1つ（`rules_frame.json`）。`||www.youtube.com/watch` を `sub_frame` として `initiatorDomains` = `syanao-coder.github.io`・`127.0.0.1`・`localhost` が開くときだけ、応答の `X-Frame-Options` を外す（CSP には触らない ─ M2 3節） | `manifest.json` |
| 2 | アドオン: 新しい content script `content_yt_watch.js`（`https://www.youtube.com/watch*`・`all_frames`・`document_start`）。枠の中で、親がこのツールのときだけ動く（`content_yt_embed.js` と同じ許可リスト）。①プレーヤー以外を隠して枠いっぱいに広げる（M2 の CSS・映像の入れ物も広げる）②A の最初の指示までは自動再生を止める（埋め込みの頭出しと同じ「5」を報告）③`SYNC_WATCH_CMD`（play / pause / seek / rate / volume / mute / unmute）をページの `#movie_player` の関数で行う ④`SYNC_WATCH_STATE`（状態・時刻・速度・音量・ミュート・長さ・ライブか・題名・チャンネル名・`playabilityStatus.status` と理由・広告中・枠いっぱいか・版数）を、出来事のたびと 0.25秒（再生中）／1秒（ほか）ごとに親へ ⑤ライブでない動画は終わりの 0.35秒手前で止める（終わると次の動画へ進み同期が外れるため） | 新設 |
| 3 | アドオン: `content_yt_embed.js` も視聴ページの枠で動かす（音量メーター・高音を抑える・点呼・「その他の動画」）。`currentVideoId()` が `/watch?v=` も読む | `manifest.json` の `content_yt_embed.js` の行・`function currentVideoId()` |
| 4 | A: 視聴ページの枠 `createWatchPlayer(cardId, videoId, events)`。`YT.Player` と同じ呼び方（`playVideo` `pauseVideo` `seekTo` `getCurrentTime` `getPlayerState` `setPlaybackRate` `getPlaybackRate` `setVolume` `getVolume` `mute` `unMute` `isMuted` `getVideoData` `getDuration` `getIframe` `destroy` `nextVideo` `previousVideo`）と同じ出来事（`onReady` `onStateChange` `onError`）。時刻は最後の報告から再生中だけ速度を掛けて進める。最初の報告が来るまでの指示は貯めて、来たら送る | `function loadSingleYT(` の近く |
| 5 | A: 切り替え。埋め込みの `onError` が 101 / 150 のとき（`handlePlayerError` を直接呼ぶ経路では切り替えない）、0.8秒待って同じプレーヤーのまま状態が 1 / 3 でなければ `switchToWatchFrame(cardId)`。条件: 単独の動画（再生リストは除く）・アドオン 2.20.0 以上・https か localhost / 127.0.0.1 で開いている。切り替えのときは今の位置（`ytResumeSec`）と全体の再生の状態を `reloadResume` に控え、`onReady` の既存の戻し方に乗せる。🔴 視聴ページの枠からは二度切り替えない | `'onError': (event) =>` |
| 6 | A: 視聴ページで再生できた動画（`status` OK）は `localStorage` の `sync_watch_ids`（新しい順・100件）に覚え、次から（🔄・読み直し・マイリスト）埋め込みを試さず視聴ページで開く | 新設 |
| 7 | A: 視聴ページでも再生できない（`status` が OK でない）ときは、埋め込みの番号のまま `handlePlayerError` → 今までの確定（▶ から 10秒）→ 通知。通知の題に絵文字を使わない（利用者の画面のルール）。行: 視聴ページでも再生できなかった（`status`）・YouTube の説明（理由・あれば）・メンバーとしてログインしているか・盾のアイコンから保護を無効に（ログインを枠へ届けるため）。切り替えられなかった（アドオンが古い）ときは「メンバー限定の動画を枠で見るには、アドオン 2.20.0 以降が要ります」。🔴 番号で理由を断定しない・ブラウザ名を書かない（`get-ui-spec` 2-7節） | `function showPlayerNotice(` |
| 8 | A: 視聴ページの枠は題名の頭に「[視聴ページ] 」（`[Local] ` と同じ書き方・新しい部品は足さない）。題名に説明の `title`。セッション・マイリストへ保存する題名からは外す | `document.getElementById('title_' + cardId).innerText` |
| 9 | A: 枠の中からの返事の受け口（`handleEmbedMessage`）が `SYNC_WATCH_STATE` を受け、送り主の iframe で枠を決める（`www.youtube.com` だけ）。`embedVideoIdOf` が `/watch?v=` も読む | `function handleEmbedMessage(` |
| 10 | `manifest.json` 2.20.0・`ADDON_REQUIRED_VERSION` 2.20.0・`v2.20.0.zip`（`v2.19.0.zip` は消す）。④のあとアドオンセンターへ提出（unlisted） | |

### 着手前に確かめた実コード（2026-12-30）

- 本体が埋め込みのプレーヤーに対して呼ぶのは12種類（`getCurrentTime` 9・`seekTo` 8・`getVideoData` 5・`playVideo` 4・`getIframe` 4・`setVolume` 3・`setPlaybackRate` 3・`destroy` 3・`pauseVideo` 2・`getPlayerState` 2・`nextVideo`・`previousVideo`）。同じ呼び方の物を作れば差し替えられる。
- 枠の中の YouTube との直接のやりとり（`SYNC_EMBED_*`）は、`getIframe()` の `contentWindow` と `event.source` で枠を決める → 視聴ページの iframe を返せばメーター・点呼もそのまま乗る。
- メン限の埋め込みは、メインでもテスト用でも `onError` 150 をすぐ出す（2026-12-30 実測・`onReady` も来る）。視聴ページはメイン OK・テスト用（メンバーでない）`UNPLAYABLE`。🔴 テスト用の理由の文にはチャンネルの会員の名前が入る → 判定の記録には `status` だけを書く。
- 存在しない動画も `onError` 150（`get-protocol-spec` 8節）→ 切り替えて視聴ページで `ERROR` → 通知。`D-P2` / `D-P5`（▶ を押さない間は確定しない）が通ること。
- A側だけの判定（`D-R*` ほか）が `handlePlayerError(cardId, 150)` を直接呼ぶ → 切り替えは `onError` の出来事の経路にだけ付ける。
- 埋め込みが禁止された公開の動画は、候補14本に無かった（すべて `playableInEmbed` true）→ 自動の判定は「公開の動画を強制的に切り替える」「`onError` 150 の出来事を作る」で組む。メン限の本番の道はメインアカウント（`profile-main`・利用者の申し出）で確かめる。

### やらないこと

再生リストを視聴ページで開くこと。広告中の細かい扱い（広告中は状態 3 として報告し、シーク・速度は送ってもページに任せる）。「続けて視聴しますか」の扱い。点検の残り（6・9〜12）。

## 2. 判定（`debug_suite.js` v1.36.0）

| ID | 内容 | 要るもの |
| :--- | :--- | :--- |
| `D-O4` | 切り替えの決まり（A側だけ）: `watchSwitchDecision` の表（101 / 150 は切り替え・100 は切り替えない・再生リストは切り替えない・アドオン 2.19.0 は切り替えない・file: は切り替えない・視聴ページの枠からは切り替えない）／`sync_watch_ids` の追加・重複・上限 100／`embedVideoIdOf` が watch の URL を読む／題名の頭の印と保存の題名からの除去／通知の題に絵文字が無い | なし |
| `D-W14` | 視聴ページの枠（実機・公開 `zuuZyNH0F1Y`（`VID_LIGHT`）を強制的に切り替える）: iframe が視聴ページ・返事がその枠に結び付く・`onReady`（題名）・▶ を押す前は再生しない・▶ で状態 1 と時刻が進む・■ で 2・シーク 20秒・速度 1.5・音量が届く・点呼に答える（`content_yt_embed.js` も動く）・プレーヤーが枠いっぱい・題名の印 | アドオン 2.20.0・ネット |
| `D-W15` | 自動の切り替え（実機）: 埋め込みの枠で `onError` 150 の出来事を作る → 3秒以内に視聴ページの枠・`sync_watch_ids` に入る・🔄 で埋め込みを作らず視聴ページ・▶ で再生／再生リストでは切り替えない／存在しない動画は1回だけ切り替えて通知（覚えない） | アドオン 2.20.0・ネット |
| 実行役 `tests/real/check_watch_members.js` | メン限の本番の道（メインアカウント・公開版・盾オフ）: 指定の動画を普通に読み込む → 自動で視聴ページ → ▶ で状態 1・時刻が進む・枠いっぱい。🔴 動画の ID は引数で渡し、記録しない。画面は一時フォルダ | `profile-main`（利用者の申し出） |

positive control: 修正前のアドオン（2.19.0）では `D-W14` が不合格（`X-Frame-Options` で視聴ページが出ない）・壊した版（自動再生を止めない・終わりの手前で止めない など）で落ちること。回帰: 🎯・`--all`・`D-P1`・`D-P2`・`D-P5`・`D-W1`・`D-W2`・`D-W3`・`D-U3`・`D-N3`・`check_add_newtab.js`。

## 3. 素材

公開 `zuuZyNH0F1Y`（`VID_LIGHT`・強制切り替え）・存在しない `aaaaaaaaaaa`・テスト用アカウントのメン限 `AoaL9zbPAkA`（盾オン・`D-P3`）・利用者の指定のメン限の動画（ID は記録しない）。
