# v2.20.3 指示書 ─ 外から届く題名の扱い・マイリストの読み込み・/live/ の URL

発行: 2026-12-22（Claude Code）
基点: `index.html` v2.20.2 / アドオン 2.18.1 / `debug_suite.js` v1.32.0
読む仕様書: `get-dev-workflow` / `get-debug-suite` / `get-protocol-spec` 11節（持ち越し6・保留）/ `get-ui-spec` 16節（最近使った動画）/ 記録 `audit_2026_12_22.md`
種別: パッチ（A側だけ・メッセージの形は変えない）。🔴 **アドオンは触らない**（`ADDON_REQUIRED_VERSION` は 2.18.1 のまま）

## 1. やること（利用者と合意 2026-12-22「重い3件と/live/を直す」）

点検（`audit_2026_12_22.md` 2-2節）の 1〜5。

| # | 直すこと | 箇所（文字列で示す） |
| :-: | :--- | :--- |
| 1 | `EXTERNAL_SYNC_EVENT` は**同じ窓から来たものだけ**受ける（`event.source === window`）。アドオンは `content_controller.js` から同じ窓へ `window.postMessage` で送るので通る。`SYNC_EMBED_*` は今までどおり（送り主のオリジンを `handleEmbedMessage` が見る） | `window.addEventListener('message', (event) => {` |
| 1・4 | 題名を HTML の文字として出すところで `escapeJsString()` をやめて `escapeHtmlAttr()` にする。3か所: 🕒 の履歴のタイル（`generateHistoryGalleryHTML`）・ローカル動画の再選択待ち（`restorePlayerCardFromState`）・取得した候補（`showScrapedResults`）。`onclick` の中の JS の文字列（URL）は `escapeJsString()` のまま | `const safeTitle = escapeJsString(` |
| 2 | `loadSession()` が保存されていた枠 ID で枠を作ったあと、`uniqueCardIdCounter` を読み込んだ ID の番号の最大まで進める | `function loadSession(session)` |
| 3 | `loadSession()` の終わりで `resaveUrlsBasedOnOrder()` を呼び、保存URL（`sync_url_<番号>`）を読み込んだ並びにする | 同上 |
| 5 | `getYouTubeId()` が `youtube.com/live/<ID>` を受け付ける（正規表現に `live\/`）。`/@チャンネル/live` のように ID の無い形は今までどおり受け付けない | `function getYouTubeId(url, silent)` |

### 着手前に確かめた実コード（2026-12-22）

- `EXTERNAL_SYNC_EVENT` を送るのはアドオンの `content_controller.js` だけ（5か所すべて `window.postMessage`）。`content_yt_chat.js` の `window.postMessage` は YouTube のチャットのページの中、`content_yt_embed.js` は `SYNC_EMBED_*` を `window.parent` へ。
- アドオン側はページからの指示を `event.source !== window` で捨てている（外から直接アドオンは動かせない）。
- `escapeJsString()` は `\` と `'` を逃がし、`"` を `&quot;` にするが `<` を逃がさない。
- `loadSession()` → `restorePlayerCardFromState()` は `sync_url_<cardId>` にだけ書く。再読み込みで使うのは `createPlayerCard()` の `sync_url_<番号>`（持ち越し6）。
- `resaveUrlsBasedOnOrder()` は最後に `saveSlotSettings()` を呼ぶ。`loadSession()` は先に `loadSlotSettings()` を呼んでいるので、当て直した値をそのまま書き戻す。

### やらないこと（点検の 6〜12）

11文字の検索語・タイマー欄の編集・🔄・枠の中での停止・ローカル動画の履歴・外部の途絶・Enter。利用者の選択（次の版以降）。

## 2. 判定（`debug_suite.js` v1.33.0）

| 判定 | 中身 | 要るもの |
| :--- | :--- | :--- |
| `D-O1`（新設） | 外から届く指示と題名の表示。`addOrFillVideoSlot` を差し替えて数え、同じ窓の中の iframe の script から `addYoutubeVideo` と `addonInfo` を送る → 受けない・版数が変わらない・目印が立たない。PC: 見張りが `event.source !== window` で届いたのを見る／同じ窓から送った `addYoutubeVideo` は差し替えに届く／目印の仕掛けが効く（HTML として入れると立つ）。🕒 の履歴（`'`・`"`・`<b>`・`<img onerror>`・`&` を含む題名）が文字のまま・`\` が付かない・タイルを押すと元の URL で読む・✕ も元の URL。取得した候補も文字のまま。利用者の履歴・見せ方は戻す | なし（枠に触らない） |
| `D-O2`（新設） | URL の形。`/live/<ID>`（`?si=` あり・なし）・`/@x/live` は null・既存の形（`youtu.be?si&t`・`m.` の `app=desktop&v=`・`&t=90s`・`embed/`・11文字・`shorts` は null）・`buildVideoKey` も同じ ID・`/live/` で窓を出さない | なし |
| `D-B7`（新設・manual） | マイリストを読み込んだあと。今の枠を退避し、保存されていた枠 ID が今の採番より大きいマイリスト（YouTube・ローカル・YouTube の3枠）を `loadSession` で読む → 保存URLが読み込んだ並び（1 と 3）・ローカルの題名が文字のまま → ＋ で足した枠の ID が重ならない・画面の枠の ID も重ならない・URL 欄は1つでその枠の中。後始末で元の枠を読み直し、保存URL・枠ごとの設定を戻す | 枠を作り直す（manual・🎯 の最後） |

- 🎯 = `D-V1` → `D-V2` → `D-O1` → `D-O2` → `D-B7`。
- 変異: 送り主を見ない／`escapeJsString` のまま／採番を進めない／保存URLを書き直さない／`live\/` が無い → それぞれ「不合格」になること（「判定不能」でないこと）。
- 回帰（実機・`--local`）: 🎯 と、アドオンの返事が届くことの確かめ（バッジ・`D-W1`・`D-W2`・`D-C1`・`D-P1`）、履歴とマイリストまわり（`D-F1`・`D-Z2`・`D-B1`・`D-B6`・`D-A9`・`D-Y4`）、`D-N3`。

素材: `cy1VIGFMR-4`・`M7lc1UVf-VE`（公開・既存の判定で使っている）。
