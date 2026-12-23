# v2.21.0 指示書 ─ ➕ でツールが開いていなければ新しいタブを後ろで開く

発行: 2026-12-23（Claude Code）
基点: `index.html` v2.20.4 / アドオン 2.18.1 / `debug_suite.js` v1.34.0
読む仕様書: `get-dev-workflow` / `get-debug-suite` / `get-protocol-spec` 0節（版数）・2節（経路）・5〜6節（➕送信ボタンと結果通知）・11節 / `get-mgmt-guide` 1節
種別: **マイナー**（A↔B に `CONTROLLER_READY` を足す・アドオン内にも `CONTROLLER_PING` / `YOUTUBE_ADD_OPENING`）。🔴 **アドオン 2.19.0**（`ADDON_REQUIRED_VERSION` も 2.19.0・`v2.19.0.zip`）

## 1. やること（利用者の質問 2026-12-23「youtube側でアドオンの動画＋ボタン(転送)を押した際、まだ同時試聴ツールを開いてない場合は新規タブで開くようにできる？」→ 選択「後ろで開くで進める」）

| # | やること | 箇所（文字列で示す） |
| :-: | :--- | :--- |
| 1 | `background.js`: ➕（`YOUTUBE_ADD_VIDEO`）が来たら、ツールのタブ（`CONTROLLER_TAB_URLS` に合うタブ）へ `CONTROLLER_PING` を送り、答えたタブ＝ツールとみなす。あれば今までどおり `EXTERNAL_ADD_VIDEO` を送る | `if (message.type === "YOUTUBE_ADD_VIDEO")` |
| 2 | ツールのタブが無ければ、覚えているツールの URL（既定 `https://syanao-coder.github.io/.github.io/`）を **`active:false`（後ろ）** で開き、送る分を `storage.session` に控える。押した YouTube のタブへ `YOUTUBE_ADD_OPENING` を返す | 同上 |
| 3 | 開いている間に来た ➕ は控えに足す（**開くのは1枚**）。処理は1本ずつ順に（同時に2つ来ても2枚開かない） | 同上 |
| 4 | ツールのタブから `CONTROLLER_READY` が来たら、控えた分を順に送って控えを消す。そのタブの URL（http / https の `origin + pathname`）をツールの URL として `storage.local` に覚える（手元の版の測定で 127.0.0.1 を開けるようにするため。file: は開けないので覚えない） | 新設 |
| 5 | 合図が 25秒来なければ、開いたタブへそのまま送る（古い A を開いたときの逃げ道）。開いたタブが閉じられたら控えを捨てる | 新設 |
| 6 | `content_controller.js`: `CONTROLLER_PING` に `{ ok: true }` で答える。A の `window.postMessage({ type: 'CONTROLLER_READY' })` を `background.js` へ中継する。読み込まれた時点で `<html data-sync-controller-ready="1">` なら、すぐ中継する（順番の逃げ道） | `chrome.runtime.onMessage.addListener` / `window.addEventListener('message'` |
| 7 | `content_youtube_scrape.js`: `YOUTUBE_ADD_OPENING` を受けたら、そのボタンを「⏳ ツール起動中」にし、待ち時間を 40秒に延ばす（今は 6秒で「✗ 応答なし」） | `ext.runtime.onMessage.addListener` |
| 8 | A（`index.html`）: `initApp()` の終わりで `announceControllerReady()`: `YT.Player` が使えるようになるまで待ち（最大10秒）、保存URLから枠を読む 50ms の後（200ms）に `data-sync-controller-ready="1"` を付けて `CONTROLLER_READY` を出す | `function initApp()` |
| 9 | `manifest.json` 2.19.0・`ADDON_REQUIRED_VERSION` 2.19.0・`v2.19.0.zip`（`v2.18.1.zip` は消す） | |

### 着手前に確かめた実コード（2026-12-23）

- 今は `YOUTUBE_ADD_VIDEO` を `CONTROLLER_TAB_URLS`（`file:///*`・`http://localhost/*`・`http://127.0.0.1/*`・`https://syanao-coder.github.io/*`）に合う全タブへ投げっぱなし。ツールが無ければ誰も答えず、ボタンは 6秒で「✗ 応答なし」。
- `content_controller.js` は `document.getElementById('playersGrid')` があるページでだけ動く。→ ping に答えるのはツールのページだけ（合うだけの別の localhost のページは答えない）。
- 🔴 `background.js` は MV3 で 30秒アイドルで止まる（同ファイルの注記）。控えはメモリでなく `storage.session` に置く（開いてから合図までは数秒）。
- A は `DOMContentLoaded` → `initApp()`。保存URLの枠は `createPlayerCard()` が 50ms 後に `loadSingleYT`。`YT.Player` は `iframe_api` が後から読み込む。開いた直後に送ると、枠の読み直しの前に空き枠を探し、保存してある枠に重ねるおそれがある → 合図を待つ。
- A→B の結果（`CONTROLLER_TO_YOUTUBE` / `addVideoResult` → `YOUTUBE_ADD_RESULT`）は今のまま全 YouTube タブへ返る。

### やらないこと

ツールが開いていても準備中（開いた直後）のときに待つこと（今までどおりすぐ送る）。ツールのタブを前に出すこと（利用者の選択は後ろ）。点検の残り（6・9〜12）。

## 2. 判定

ツールを開いていない状態から始める必要があり、ツールの中で動く `debug_suite.js` では作れない。🔴 **実行役の側に `tests/real/check_add_newtab.js` を作り、判定はそのスクリプト（コード）が行う。** タブの一覧と選ばれているタブはブラウザ本体の側（chrome の文脈・`gBrowser.tabs`）から読む。

| # | 判定 | 
| :-: | :--- |
| PC | YouTube の再生ページ（`cy1VIGFMR-4`）に ➕ がある／始める前のタブは YouTube の1枚だけ（`--local` はツールを一度開いて URL を覚えさせ、同じタブで YouTube へ移る） |
| 1 | ➕ → 2秒以内にボタンが「⏳ ツール起動中」 |
| 2 | 10秒以内にタブが2枚になる（新しいタブは1枚） |
| 3 | 🔴 選ばれているタブは YouTube のまま（後ろで開いた） |
| 4 | 新しいタブの URL がツールの URL（`--local` は 127.0.0.1 の手元の版） |
| 5 | 15秒以内にボタンが「✓ 枠1へ送信」（合図を待たず 25秒の逃げ道で送ったら落ちる） |
| 6 | ツールのタブの枠1に `cy1VIGFMR-4`（`cardVideoKeys`） |
| 7〜8 | ツールが開いている状態でもう一度 ➕ → タブは増えない・「⚠ 枠1に追加済み」（今までの経路） |
| 9〜11 | ツールのタブを閉じ（保存URLは消す）、再生ページの ➕ と関連動画の ➕ を続けて押す → 新しいタブは1枚・どちらも A の答え（✓ 枠1・✓ 枠2）・選ばれているタブは YouTube のまま |

- `debug_suite.js` は版数の固定値だけ（`EXPECT_ADDON_REQUIRED` 2.19.0）。`D-V1`・`D-V2` で照合が合うことを見る。
- 修正前（アドオン 2.18.1）: 新しいタブが開かず「✗ 応答なし」→ 不合格。変異: 前に出す（`active:true`）／合図を待たずに送る／順に処理しない／A が合図を出さない → それぞれ不合格。
- 回帰（実機・`--local`）: 🎯・`D-W1`・`D-W2`・`D-C1`・`D-P1`・`D-O1`（受け口）・`--all`。

素材: `cy1VIGFMR-4`（公開・既存の判定で使っている）。関連動画の ID・題名は記録しない。
