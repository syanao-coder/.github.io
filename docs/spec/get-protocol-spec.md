---
name: get-protocol-spec
description: "A↔B（コントローラー / アドオン）の通信プロトコル・ファイル責務・メッセージ一覧・版数の採番と照合・版数履歴（0-3節）・既知の不具合と恒久制約・再生同期の実測・ロードマップと持ち越し（11節・正本）。通信・再生同期・版数を触るときに読む。"
---

# A↔B 通信プロトコル詳細仕様書（実装検証済み）

最終検証日: 2026-12-30 / 現行リリース **v2.22.0**（実機検証済み / 埋め込みで再生できない枠を YouTube の視聴ページで開く ─ メン限）/ アドオン **2.20.0**

> **構成は A（controller.html）と B（Firefoxアドオン）の2層のみ。**
> C側（ヘルパー）は v2.6.2 で撤去した。C に関する記述はすべて撤去記録である。

> **関連スキル**: A側UI（`controller.html`）の部品仕様 ─ トップバーのメニュー構造・枠内通知 ─ は
> **`/get-ui-spec`**（本スキルの旧12節・旧13節。2026-08-07 に分離）。
> チャット欄表示・コメント取得の実装仕様は **`/get-chat-feature-spec`**。
> **ニコニコ風コメント流しと調整UI**は **`/get-danmaku-spec`**（2026-08-15 に `/get-chat-feature-spec` 8-10節・8-11節から分離）。
> 取得方式、データ構造、キャッシュ、再挑戦してはいけない行き止まりの記録を含む。
> 開発の進め方（セッションの役割分担、報告書の必須項目、テスト手順書の作り方）は
> **`/get-dev-workflow`**。開発の現在地とスキル管理の規約（編集権限・出力形式と設置の確認・分割の判断・history 退避）は
> **`/get-mgmt-guide`**（⚠️ 管理用セッション専用。★2026-09-06 新設）。
> 過去の検証記録・撤去記録は `history_protocol.md`（ナレッジ内）。

---

## 0. バージョン管理規約

### 0-1. 版数とアドオンの照合 ★v2.8.8 で改訂

**版数（`APP_VERSION`）は1つのリリースに1つ。** ただし v2.8.8 から、**アドオンの版数は「アドオンを変えた版」でだけ上げる。**

| 側 | ファイル | 定義 | いつ上げるか |
| :--- | :--- | :--- | :--- |
| A | `index.html` | `const APP_VERSION = 'x.y.z';` | **毎版** |
| A | `index.html` | `const ADDON_REQUIRED_VERSION = 'x.y.z';` | 🔴 **アドオンの `.js` を1バイトでも変えた版でだけ**、`manifest.json` と同じ値に上げる |
| B | `manifest.json` | `"version": "x.y.z"` | 🔴 **アドオンを変えた版でだけ**（その版の `APP_VERSION` と同じ値にする） |

🔴 **照合は完全一致のまま。** バッジは `addonVersion === ADDON_REQUIRED_VERSION` のときだけ緑。
**`>=` や範囲にしてはいけない**（アドオンを変えた版で古いアドオンが緑になる）。`debug_suite.js` の `D-V2` がこれを検出する。
⚪ B側への影響は無い。0-6節のエンジン照合は B側の中だけで完結し、A側は `CHAT_STREAM_REQUEST` に版数を載せていない。
⚠️ v2.8.7 以前は「A側だけ／B側だけを変えた版でも両方の版数を上げる」規約だった（アドオンを1バイトも変えない版でも再登録が要り、利用者の負荷が高かった）。

### 0-2. 採番ルール

- `x.y.Z`（パッチ）… 不具合修正、既存機能の調整。**プロトコル無変更ならここ**
- `x.Y.0`（マイナー）… 機能追加、プロトコルへのメッセージ追加
- `X.0.0`（メジャー）… 既存プロトコルの破壊的変更

**欠番**: 動作不良で撤回した版数は再利用せず欠番にする。
- ❌ **v2.4.1 は欠番**（➕送信ボタンが表示されなくなり撤回）

🔴 **配布の都合でパッチを切ることがある ★2026-09-05 追加**

**同じ版数のアドオンは上書きインストールできない。**
測定中に不具合が見つかって修正版を出すとき、**その版数が既に相手の手元に入っていると、
同じ版数のままでは配れない。** このときはコードの変更の大小にかかわらず**パッチを1つ上げる。**

⚠️ **`2.8.3.1` のような4桁は規約に無い。採らないこと。**
⚪ **v2.8.8 以降、この規約が効くのは「アドオンを変えた版」だけ**（アドオンを変えない版は `manifest.json` を上げないので、配布の都合が生じない ─ 0-1節）。
⚠️ v2.8.7 以前は「`index.html` の中身が変わらなくても版数は上げる。据え置くと橙になる」だった（経緯として残す）。
🔴 **修正版を出す前に「その版数が既に相手の手元に入っているか」を確認すること。**
先に聞いていれば切り直さずに済んだ（2026-09-05 / v2.8.3 → v2.8.4）。

### 0-3. 版数履歴

🔴 **新しい版を上に積む。** ④のたびに**並び順と、予定行が残っていないか**を確かめること（鉄則 #36）。
⚠️ **v2.6.1 以前は `history_protocol.md` と A側の「📜 更新履歴」が正本。**

| 版数 | 内容 |
| :--- | :--- |
| **v2.22.0** | **埋め込みで再生できない枠を、YouTube の視聴ページで開く**（2026-12-30 利用者の報告「メン限の動画で…このライブ イベントはご覧いただけません」→ スパイク M1・M2 → 選択「自動で切替えて作る」・4-3節・8節）。YouTube のサーバーがメン限を埋め込みでは `UNPLAYABLE` と返すようになった（M1）。埋め込みの `onError` 101 / 150 から 0.8秒待って、同じ枠に `www.youtube.com/watch?v=<ID>` の iframe を入れ直す（`createWatchPlayer`・`YT.Player` と同じ呼び方）。再生できた動画は `sync_watch_ids` に覚え、次から最初から視聴ページ。アドオンが `declarativeNetRequest` で、このツールが出どころの視聴ページだけ `X-Frame-Options` を外し、`content_yt_watch.js` がプレーヤー以外を隠して操作と報告を受け持つ。🔴 枠の中の視聴ページにはサービスワーカーを登録させない（2枚目から表示を断られた ─ 8節）。🔴 **A↔B に `SYNC_WATCH_CMD` / `SYNC_WATCH_STATE` を足した＝マイナー。** 🔴 **アドオン 2.20.0**（`v2.20.0.zip`・権限 `declarativeNetRequest` を足した）。`APP_HISTORY` **68件**・`debug_suite.js` **v1.36.0**（`D-O4` / `D-W14` / `D-W15`）・実行役 `tests/real/check_watch_members.js`。実機合格（メインアカウントで指定のメン限 14/14・修正前のアドオンは判定不能・壊した版2つで不合格）。記録 `report_v2_22_0.md` |
| **v2.21.0** | **➕ でツールが開いていなければ新しいタブを後ろで開く**（2026-12-23 利用者の質問 → 選択「後ろで開くで進める」・6-9節）。`background.js` がツールのタブを `CONTROLLER_PING` で確かめ、無ければ覚えている URL（既定は公開版）を `active:false` で開いて控え（`storage.session`）、A の `CONTROLLER_READY` を待って送る（1本ずつ順に・開くのは1枚・25秒の逃げ道）。ボタンは「⏳ ツール起動中」・待ち 40秒。🔴 **A↔B に `CONTROLLER_READY`（A→B）を足した＝マイナー**（アドオン内に `CONTROLLER_PING` / `YOUTUBE_ADD_OPENING`）。🔴 **アドオン 2.19.0**（`v2.19.0.zip`）。`APP_HISTORY` **67件**・`debug_suite.js` **v1.35.0**（`D-O3`）・実行役 `tests/real/check_add_newtab.js`（新設）。実機合格（➕ から答えまで 2.1〜3.3秒・修正前のアドオンと壊した版で不合格）。記録 `report_v2_21_0.md` |
| **v2.20.4** | **点検の 7・8 を直す**（`/get-ui-spec` 9-5節）: ①タイマー欄を押して何も変えずに離れる・Enter では、どの枠もシークしない（全枠が編集を始めた時刻へ戻り、枠ごとのずれも消えていた）。Esc で取り消し・読めない値（空・`abc`）はシークしない（0秒へ飛んでいた）・全角を受ける・変換中の Enter では決めない。全枠のシークは `seekAllTo()` にまとめた ②🔄 で読み直した YouTube の枠を、読み直す前の位置と全体の再生の状態へ戻す（頭出しで止まっていた）。再生中は読み込みの間の遅れを状態1で詰め直す（3回まで）。ローカル動画も位置と速度を保つ。A側のみ・パッチ。`APP_HISTORY` **66件**・`debug_suite.js` **v1.34.0**（`D-U3` / `D-P6` / `D-P7`）。実機合格（Linux 版 Floorp・修正前の版と1か所ずつ壊した版で不合格）。記録 `report_v2_20_4.md` |
| **v2.20.3** | **点検（`audit_2026_12_22.md`）で見つけた重い3件と `/live/` を直す**: ①`EXTERNAL_SYNC_EVENT` は `event.source === window` のときだけ受ける（4節。このページを開いた・埋め込んだ別のサイトが題名を送り込み、スクリプトが動いた）②題名を HTML の文字として出す3か所を `escapeJsString` → `escapeHtmlAttr`（🕒 の履歴・ローカルの再選択待ち・取得した候補。`'` に `\` が付いていた）③`loadSession()` で採番を読み込んだ枠 ID まで進める（＋ で同じ ID ができ、別の枠の動画が置き換わった）④`loadSession()` の終わりで `resaveUrlsBasedOnOrder()`（開き直すと読み込む前に戻った ─ 11節 持ち越し6 の実害）⑤`getYouTubeId()` が `youtube.com/live/<ID>` を受け付ける。A側のみ・パッチ。`APP_HISTORY` **65件**・`debug_suite.js` **v1.33.0**（`D-O1` / `D-O2` / `D-B7`）。実機合格（Linux 版 Floorp・修正前の版と1か所ずつ壊した版で不合格）。記録 `report_v2_20_3.md` |
| **v2.20.2** | **YouTube のチャンネルが無いアカウントで投稿できない理由を出す**（`actionPanel` の `channelCreationFormEndpoint` で見分ける。それまでは「この配信には今は投稿できません」で配信側の理由に見えた ─ `/get-chat-feature-spec` 1-7-3節）。プロトコル変更なし・パッチ。🔴 **アドオン 2.18.1**。`APP_HISTORY` **64件**・`debug_suite.js` **v1.32.0**（`D-W13`）。実機合格（Linux 版 Floorp）。記録 `report_v2_20_2.md` |
| **v2.20.1** | **タブの並びを「📝概要欄｜🗨コメント｜💬チャット」に**（v2.20.0 の測定の自由記入・利用者要望。開いたときの既定は 💬 のまま）。A側のみ・パッチ。`APP_HISTORY` **63件**・`debug_suite.js` **v1.31.1**（`D-I1` に並びの判定）。🔴 **実機の測定なし**（利用者の指示・headless で合格・旧い並びで不合格）。記録 `report_v2_20_0.md` |
| **v2.20.0** | **動画の概要欄とコメント欄をチャット欄の場所にタブで排他に出す**（`/get-ui-spec` 17節・`/get-chat-feature-spec` 1-9節）。時刻のリンクはその枠だけシーク（ライブの枠ではしない）・外部／チャンネル／ハッシュタグ／別の動画は別タブ（http / https だけ・`noopener`）・別の動画の横に ➕（`addOrFillVideoSlot`）・コメントは件数・人気順／新しい順・返信と続き・下までスクロールで次の20件・👍・投稿者。取得タブのエンジン `ytInfo` が `next` を読み、必要な項目だけにして返す（400KB → 1〜5KB）。🔴 **A↔B に1組追加＝マイナー**: `YT_INFO_REQUEST`（A→B・`op` `desc` / `page`・`token`）/ `state:'ytInfo'`（B→A・`op` / `desc` / `page`）。🔴 **アドオン 2.18.0**（`v2.18.0.zip`）。`APP_HISTORY` **62件**・`debug_suite.js` **v1.31.0**（`D-I1` / `D-W12`）。実機合格（`cy1VIGFMR-4`: 概要欄 1.0秒・2,743字・リンク 33/33・コメント 0.4秒・20件・2ページ目まで 28件・新しい順・目視で返信と ➕ も期待どおり）。先立つスパイク I1（`spike_info_i1.md`）。記録 `report_v2_20_0.md` |
| **v2.19.4** | **自動の幅を枠の高さ ÷4 → ÷3**（`HIST_AUTO_DIV`）。v2.19.3 の R3c「1・2枠はよいが、それ以外の枠数では少し小さい（テストは不用）」。1465×967 の3枠（457px）で 114 → 152px・1〜2枠は上限 240px のまま・9枠（約 300px）は下限 100px。A側のみ・パッチ。`APP_HISTORY` **61件**・`debug_suite.js` **v1.30.4**。🔴 **実機の測定なし**（利用者の指示・headless で `D-F1` 合格・旧版 ÷4 で不合格）。記録 `report_v2_19_3.md` |
| **v2.19.3** | **履歴のタイルの大きさに「自動」（既定）**（`/get-ui-spec` 16-4節）。枠ごとに枠（`.player-card`）の高さ ÷4 を 100〜240px に収め、`ResizeObserver` で高さに付いてくる（作り直さず寸法だけ書き換える）。－／＋ は今の幅より一つ小さい／大きい段の手動へ・「自動」で戻る・`sync_hist_tile` は `auto` / `0`〜`3`（値なし・読めない値は自動）。A側のみ・パッチ。`APP_HISTORY` **60件**・`debug_suite.js` **v1.30.3**（`D-F1` 40判定）。実機合格（付いてくる・期待どおり）。R3c「3枠以上で少し小さい」→ v2.19.4。記録 `report_v2_19_3.md` |
| **v2.19.2** | **履歴のタイルを大きくし、大きさを変えるボタン（－／＋）**（`/get-ui-spec` 16-3節）。幅 100 / **140（既定）** / 180 / 240px の4段階・全枠共通・`sync_hist_tile` に保存・文字も幅に合わせて大きくする・両端でボタンを押せなくする。🕒 このツールのタイルにも効く（利用者要望 2026-10-30「小さすぎる」）。A側のみ・プロトコル変更なし・パッチ。`APP_HISTORY` **59件**・`debug_suite.js` **v1.30.2**（`D-F1` 27判定）。実機合格（そろっている・期待どおり）。R3c（使いやすい大きさ）は「枠の縦の 1/4 くらい」→ 自動の大きさを v2.19.3 で足す。記録 `report_v2_19_2.md` |
| **v2.19.1** | **履歴のタイルの幅をそろえる**（`flex:0 0 Wpx; width:Wpx; min-width:0`）。🔴 v2.19.0 の R4e「大きさがバラバラ」: チャンネル名の行が `white-space:nowrap` で、flex の項目が中身の幅（min-content）まで広がった。`D-F1` に長いチャンネル名での幅の判定を足した（旧版で不合格）。A側のみ・パッチ。`APP_HISTORY` **58件**・`debug_suite.js` **v1.30.1**。v2.19.2 と一緒に測った（記録 `report_v2_19_2.md`） |
| **v2.19.0** | **枠の「最近使った動画」に YouTube の視聴履歴を切り替えで出す**（「🕒 このツール ／ ▶ YouTube」─ `/get-ui-spec` 16節・`/get-chat-feature-spec` 1-8節）。取得タブ（MAIN world）が `browse`（`FEhistory`）を読み、ショートを除き・同じ動画をまとめ・30件に絞って `{id,title,channel,len,pct}` だけを返す（1ページ 3.4MB を A側へ流さない）。A側は全枠で1つの結果を10分使い回し・🔄 で読み直し・ログインしていなければ案内・答えが無ければ25秒で「アドオン 2.17.0 が要ります」。🔴 **A↔B に1組追加＝マイナー**: `YT_HISTORY_REQUEST`（A→B）/ `state:'ytHistory'`（B→A）。🔴 ページを開いた直後はアドオンの名乗り（`addonInfo`）を最大10秒待ってから送る（`content_controller.js` は `document_end` で、起動の順は決まらない）。あわせて **デバッグのログの扱い**（測定を始めると自動で消し、直前の結果を最大3件残して名前つきの 📋 ─ `/get-debug-suite` 9-B-21節）。🔴 **アドオン 2.17.0**（`v2.17.0.zip`）。`APP_HISTORY` **57件**・`debug_suite.js` **v1.30.0**（`D-F1` / `D-W11`）。実機合格（4.2秒・30件・チャンネル名／長さ／再生位置 30/30・ショート 3）。🔴 タイルの大きさがバラバラ → v2.19.1。記録 `report_v2_19_0.md`。🔴 履歴の中身は記録しない |
| **v2.18.1** | **枠ごとの設定（高音を抑える・音量）を並び順の番号（1..N）で保存する**（`saveSlotMap` / `readSlotMap`・`/get-ui-spec` 10-1節）。🔴 v2.18.0 の R4d「読み直したら消えていた」: 枠 ID で保存していたので、枠の削除・マイリストの読み込みで ID と並び順がずれたあと読み直すと別の枠へ移る／捨てられた。**v2.8.9 の音量（`sync_card_volume`）も同じ不具合**。読むのは枠ができてから（`initializeGrid` の初回・`loadSession`）、保存は値を変えたとき・`resaveUrlsBasedOnOrder`・枠数の変更。旧形式（`card_N`）は同じ ID の枠があれば読む。あわせて `debug_suite.js` のパネルを整頓（利用者要望）。A側のみ・プロトコル変更なし・パッチ。`APP_HISTORY` **56件**・`debug_suite.js` **v1.29.0**（`D-A9`）。実機合格。記録 `report_v2_18_1.md` |
| **v2.18.0** | **枠ごとの「🎚 高音を抑える」**（境より上だけのコンプレッサー ─ `/get-ui-spec` 10-7節）。枠の中のアドオン（`content_yt_embed.js`）が音量メーターと同じ付け替えに乗せ、Linkwitz-Riley 4次で上下に分け、高い側だけ `DynamicsCompressor`（knee 0・attack 3ms・release 120ms）→ 自動の持ち上げを打ち消す減衰 → 足し戻す。🔴 **Web Audio の lowpass / highpass の Q は dB**（線形 0.7071 を入れると境で +3.3 dB）・🔴 **コンプレッサーは約 6ms 遅らせる**ので低い側を測った分だけ遅らせる（`compLatency`）。🔴 **A→枠に `SYNC_EMBED_COMP` を追加＝マイナー**（4-2節）・`SYNC_EMBED_LEVEL` に `compOn` / `compDb` / `compLatencyMs`。入れた枠はメーターのスイッチを切っていても付け替える。逃げ道 `COMP_FEATURE`。アドオン **2.16.0**（`v2.16.0.zip`）・`APP_HISTORY` **55件**・`debug_suite.js` **v1.28.0**（`D-A8` / `D-W10`）。実機合格（0.2秒・抑えた量 28.3 dB・遅れ 6ms・耳で「和らいだ」・音色は「少し変わる」）。🔴 保存の不具合 → v2.18.1。記録 `report_v2_18_0.md`。先立つスパイク H1（YouTube の視聴履歴 ─ 11節・`spike_hist_h1.md`）は版数なし |
| **v2.17.0** | **ログインしていないときに投稿欄からログイン画面を開く**（「🔑 YouTube にログイン」→ 新しいタブで Google のログイン画面 → このタブへ戻ると準備をやり直す ─ `/get-chat-feature-spec` 1-7-6節・`/get-ui-spec` 15節）。あわせて 🔄 で投稿の準備をやり直す（v2.16.0 は一度止まると同じ配信ではページを読み直すまで止まったまま）。🔴 **`chatPost` に `needLogin` を足した＝マイナー**。エンジンは認証の Cookie が無ければ `/live_chat` を読まずに `needLogin`・`ytcfg` は `/live_chat` の HTML を先に使う。🔴 **アドオン 2.15.0**（`v2.15.0.zip`）。`APP_HISTORY` **54件**・`debug_suite.js` **v1.27.0**（`D-L13` / `D-W9`）。実機合格（ログアウトで 0.2秒でボタン・ボタンからログインしたあと `ready`）。同じ測定で用紙エンジンの不具合を直した（3.0.1）。記録 `report_v2_17_0.md` |
| **v2.16.0** | **配信中のライブにコメントを投稿する**（チャット欄の下の入力欄・Enter で送る・確認の窓なし・🔴 変換中の Enter では送らない・送れたら空・失敗は文を残す・成功と失敗の直後3秒は送らない ─ `/get-chat-feature-spec` 1-7節・`/get-ui-spec` 15節）。🔴 **A↔B にメッセージを1組追加＝マイナー**: `CHAT_POST_REQUEST`（A→B）/ `state:'chatPost'`（B→A・エンジンの `ev:'post'`）。取得タブが `/live_chat` から `params` を読み `send_message` へ送る（4xx だけ1回送り直す）。🔴 **アドオン 2.14.0**（`v2.14.0.zip`）。`APP_HISTORY` **53件**・`debug_suite.js` **v1.26.0**（`D-L12` / `D-W8` ─ どちらも投稿しない）。同版で `index.html` の `escapeHtmlAttr` の重複を解消。実機合格（準備 0.4秒・利用者が手で打った1回がチャットに出た）。記録 `report_v2_16_0.md`。先立つスパイク C1（2026-10-25・版数なし・`spike_post_c1.md`）で送れること・`params` が `/live_chat` ページにだけあることを確かめた |
| **v2.15.1** | **コメント流しの同時表示数の上限の既定を 40 → 60**（`FLOW.maxOnscreen` / `FLOW_DEFAULTS` ─ `/get-danmaku-spec` 1-1節）。11節の保留（2026-10-24）を利用者指示（2026-10-25）で実施。保存済みの値はそのまま。A側のみ・プロトコル変更なし・パッチ。`APP_HISTORY` **52件**・`debug_suite.js` **v1.25.1**（`D-M7` の既定値）。目視のみ（利用者 2026-10-26 OK） |
| **v2.15.0** | **マイリストの名前をあとから編集（各行の ✏）・名前の欄に動画タイトルを引用（📋 のプルダウン ─ 保存時は今の枠、✏ ではその件の動画）**（`/get-ui-spec` 14-6節）。⭐ は名前を変えると `updatedAt` を進めて同期（もう一方の環境へ届く）。一覧の名前の表示を `escapeHtmlAttr` へ（引用したタイトルの `<` `&` で崩れないように）。A側のみ・**プロトコル変更なし**・🔴 **機能追加＝マイナー**（0-2節）。`APP_HISTORY` **51件**・`debug_suite.js` **v1.25.0**（`D-B6`）。実機合格（もう一方の環境でも名前が変わった）。記録 `report_v2_15_0.md` |
| **v2.14.1** | **クライアント ID を貼らずに Google ドライブ同期**（利用者の ID を `GDRIVE_CLIENT_ID_BUILTIN` に埋め込み・`sync_gdrive_client` は上書き用で「詳細」の中へ。ID は秘密の値ではない）。A側のみ・**プロトコル変更なし**・`APP_HISTORY` **50件**・`debug_suite.js` **v1.24.1**（`D-B5`）。実機合格（ID を貼っていない環境 B でもログイン・同期できた）。同じ測定で **v2.14.0 の R3（2つの環境での同期）・R4（自動保存のスイッチ）も合格**。記録 `report_v2_14_1.md`・`/get-ui-spec` 14節 |
| **v2.14.0** | **マイリスト（⭐）の Google ドライブ同期**（`drive.appdata` の隠しフォルダに `mylist.json`・件ごとに `id` / `updatedAt`・消した件は墓標・新しい方が勝つ ─ `/get-ui-spec` 14節）＋**マイリストの自動保存を既定でオフ**（`sync_autosave_on`）。上限を ⭐100件・🕒10件へ（全体50件をやめた）。A側だけ・A↔B のプロトコル変更なし・アドオン 2.13.0 のまま。🔴 **機能追加＝マイナー**（0-2節）。`APP_HISTORY` **49件**・`debug_suite.js` **v1.24.0**（`D-B2`〜`D-B4` / `D-W7`）。実機合格（本物のドライブで書く・読む・消す）。⚠️ 初回のログインは `403: access_denied`（OAuth 同意画面のテストユーザー未登録）。記録 `report_v2_14_0.md` |
| **v2.13.2** | **ライブで 🔄 を押すと流しが止まる不具合の修正**（チャット欄は流れる）。🔄 で store を作り直すと流しの読む位置が古い store の件数のまま残り、新しい store の件数を超えていた。store に番号（`sid`）を持たせ、変わったら読む位置を引き直す（`/get-chat-feature-spec` 1-6-10節）。A側のみ・プロトコル変更なし・`APP_HISTORY` **48件**・`debug_suite.js` **v1.23.2**（`D-A7`）。実機合格（v2.13.1 と同じ用紙）。記録 `report_v2_13_2.md` |
| **v2.13.1** | **ライブの取得が途切れたら A側が自動で取り直す**（見張りの発火・`RECOVERY_FAILED` で、古い要求を中止して3秒後に再要求・続けて3回まで。コメントは捨てず、重なった分は `t\|n\|m` で消す。取り直しの `meta` が `live:false` なら `ENDED` ─ `/get-chat-feature-spec` 1-6-10節）。A側のみ・プロトコル変更なし（既存の `CHAT_STREAM_CANCEL` / `REQUEST` を使う）・`APP_HISTORY` **47件**・`debug_suite.js` **v1.23.1**（`D-L11` / `D-W6`）。実機合格（人工の途切れから7秒で戻り重複 0）。🔴 **自然な途切れ（持ち越し13）からの復帰は未確認**。記録 `report_v2_13_2.md` |
| **v2.13.0** | **配信中の視聴者数の表示**（ライブのチャット欄の見出しに `・👤 1,234人`）。アドオンの取得エンジンがライブの取得中に30秒ごとに `POST /youtubei/v1/updated_metadata`（body `{context, videoId}`・認証ヘッダは `postChat` と同じ）を**待たずに**投げ、`videoViewCountRenderer` を深さ制限つきで探す（`originalViewCount` 優先）。予備は watch HTML の `ytInitialData`。心拍の `active` に `viewers` ほか（4節 chatPing）。A側は取ってから120秒を超えた数・旧アドオン・配信終了後は出さない。🔴 **機能追加＝マイナー**。アドオン **2.13.0**（`v2.13.0.zip`）・`APP_HISTORY` **46件**・`debug_suite.js` **v1.23.0**（`D-L10` / `D-W5`）。実機合格（`updated_metadata` で取れた・3,643 / 3,643）。⚠️ 同じ測定の R6 で**取得が約3分で止まった**（`STALLED`・原因不明 ─ 11節 持ち越し13）。記録 `report_v2_13_0.md` |
| **v2.12.3** | **v2.12.2 でライブのチャットが新しく流れなくなった不具合の修正**。🔴 コメントの時刻 `t`（配信開始からの経過）と `performance.now()`（ページを開いてからの経過）は**起点が違う**のに、差を遅れとして 0 で頭打ちにしていた（配信開始の後に開くと差が大きな負 → 出す時刻が数時間先）。最も新しいコメントの差を基準にした相対の遅れへ直し、出す時刻を「届いてから30秒以内」に抑える保険を足した（`/get-chat-feature-spec` 1-6-8節）。A側のみ・プロトコル変更なし・`APP_HISTORY` **45件**・`debug_suite.js` **v1.22.1**。実機合格（届いて1秒以内に出た割合 100% → **5%**・1秒の最大 162 → **20件**・遅れ約11秒）。同じ測定で **v2.11.1 の配信終了の検知も実機で確認**（約2分で「配信終了」）。記録 `report_v2_12_3.md` |
| ~~v2.12.2~~ | **ライブのチャットの塊の平滑化**（投稿の時刻どおりの間隔で一定の遅れを付けて出す・チャット欄と流しで同じ予定表）＋**流しの縁取りをぼかし無しへ**。🔴 **実機でライブのコメントが一切出なかった**（起点の取り違え）→ v2.12.3。縁取りは実機で `1px 1px 0px` ×4 を確認。A側のみ・`APP_HISTORY` 44件・`debug_suite.js` v1.22.0。記録 `report_v2_12_2.md` |
| **v2.12.1** | **音量メーターのピークホールドと動きのなめらか化**（バーは rAF で補間・上がるのは即座／下がるのは 24 dB/秒・ピークの線は1秒止まって 10 dB/秒で落ちる・平均は0.4秒ごと）。A側のみ・**プロトコル変更なし**・アドオン 2.12.0 のまま。`APP_HISTORY` **43件**・`debug_suite.js` **v1.21.0**（`D-A4` 23判定）。実機合格（2026-10-22）。⚠️ 4枠以上で**バーとコメントが同時にカクつき動画は滑らか**（🔴 **原因はブラウザのハードウェアアクセラレーションが切れていたこと** ─ スパイク S1・2026-10-23。`/get-danmaku-spec` 1-4節）。記録 `report_v2_12_1.md` |
| **v2.12.0** | **音量パネルに枠ごとの音量メーター**（今の大きさのバー・3秒のエネルギー平均）。アドオンの `content_yt_embed.js` が埋め込みの中で `createMediaElementSource` に付け替えて測る（スパイク A1 ─ `mozCaptureStream` は元の音が戻らず不採用）。🔴 **付け替えは元に戻せない**ので、A側の許可（`SYNC_EMBED_METER`）が来て再生中・`AudioContext` が `running` のときだけ付ける。止まって戻らなければ `SYNC_EMBED_METER_BROKEN` → A側がその枠を付け替えなしで読み直す。逃げ道 `METER_FEATURE`。🔴 **メッセージ3種を追加＝マイナー**（4-2節）。アドオン **2.12.0**（`v2.12.0.zip`）・`APP_HISTORY` **42件**・`debug_suite.js` **v1.20.0**（`D-A4` / `D-W3`）。実機合格（遅れ 32〜36ms・音は途切れず）。記録 `report_v2_12_0.md` |
| **v2.11.2** | **マイリストの履歴に各動画の再生位置**（「▸ 再生位置」で枠ごとのタイトル・チャンネル名・位置。位置は以前から保存・復元していた＝表示だけ足した。内部タイマーの ⏱ はやめた）・**音量ミキサーにチャンネル名**（`getVideoData().author`。空の回は動画ごとに覚えた値）。保存に `channel`。A側のみ・**プロトコル変更なし**。`APP_HISTORY` **41件**・`debug_suite.js` **v1.19.0**（`D-A3` / `D-B1`）〜**v1.19.1**（`moveMouseTo` の二重宣言の解消・同名関数の検査 `tests/check_dup_functions.js`）。⚠️ **実機の専用測定なし**（v2.12.0 / v2.12.1 の「すべて実行」で回帰のみ） |
| **v2.11.1** | **ライブの配信終了の検知**: YouTube は**配信が終わっても `get_live_chat` に普通の応答を返し続ける**（v2.11.0 の実機 R4）ので、正常な応答でも **2分ごとに watch を見て**配信中でなければ `ENDED`。ライブの要求に打ち切り（`fetchTimed` 20秒・watch 30秒）。`playerResponse` が読めないときは `ENDED` にしない。心拍（`chatPing` の `active`）にライブの観測値。A側は「🔴 再接続中」・取得が落ちたら `STALLED`（途切れました）。**パッチ**（既存メッセージへの任意フィールド）。アドオン **2.11.1**。🔴 **実機未確認**（ライブ素材なし ─ 11節 持ち越し10）。⚠️ 最初は版数を 2.11.0 のまま配った（0-2節違反・利用者の指摘で上げ直し） |
| **v2.11.0** | **ライブのチャット取得の自動復帰**: 出口（continuation 無し・`messageRenderer`・回線エラー）で watch を取り直し、配信中なら continuation を取り直して続ける（5秒から倍々・連続8回で `RECOVERY_FAILED`）。上限 `LIVE_MAX_REQUESTS` 20,000（`MAX_REQUESTS`）。🔴 **`chatDone` に `endReason` / `endBy` / `liveRecovers` / `liveExits` / `recoverError`、`chatChunk` に `liveRecovers`＝マイナー。** アドオン **2.11.0**・`APP_HISTORY` **39件**・`debug_suite.js` **v1.18.0**（`D-L8` / `D-L9`）。実機: 取得中は止まらなかったが**配信終了を検知できなかった**（→ v2.11.1） |
| **v2.10.0** | **チャットの「上位のチャット / すべてのチャット」を枠ごとに切替**（見出しの「全 / 上位」ボタン・既定は全）。A側の取得結果のキーを `getChatKey`（すべて＝videoId のまま／上位＝`videoId#top`）に揃えた＝**既存のキャッシュはそのまま**。🔴 **要求（`CHAT_STREAM_REQUEST` → `FETCH_CHAT_STREAM` → `CHAT_ENQUEUE`）に `mode`、応答（`chatChunk` / `chatDone`）に `view` を追加＝マイナー。** B側は `pickChatView`（index 0 = 上位 / 1 = 全件）。実測 `zuuZyNH0F1Y` 全 356件 / 上位 350件。アドオン **2.10.0**・`APP_HISTORY` **38件**・`debug_suite.js` **v1.17.1**（D-K1 / D-K2）。⚠️ ロードマップの v2.11.0 を先に行ったため番号を入れ替えた（版数を逆戻りさせない） |
| **v2.9.0** | **枠の中の「その他の動画」をその枠で開く**（R-11）。アドオンに `content_yt_embed.js`（`www.youtube.com/embed/*`・`all_frames`・`document_start`）を新設し、親がこのツールのときだけ別の動画へのリンクの左クリックを止めて親へ渡す。A側は `event.source` で枠を決め `loadSingleYT` で読み込む（**自動再生しない**）。🔴 **メッセージ3種を追加＝マイナー**（4-2節）。アドオン **2.9.0**・`APP_HISTORY` **37件**・`debug_suite.js` **v1.16.0**（D-W1 / D-W2） |
| **v2.8.13** | **YouTube の再生ページ（`/watch?v=`）にも「➕ 送信 │ ⧉」**（`#owner` の `#subscribe-button` の直後。送るURLはクリック時に `location` から取るので SPA で動画が替わっても作り直さない。`/watch` 以外では取り除く）。`createButtonGroup(resolver, opts)` に一般化。**メッセージは増やさない＝パッチ。** 🔴 **アドオン 2.8.7 → 2.8.13**（`ADDON_REQUIRED_VERSION` 2.8.13・`v2.8.13.zip`）。`APP_HISTORY` **36件**。`debug_suite.js` **v1.15.0** |
| **v2.8.12** | **上部メニューの縮小と出し入れ**（ボタン縮小・窓幅でラベルを省く・▲ で畳む／上端か ▼ で出す／📌 で戻す・畳んだら流れから外し出すときは重ねるだけ・離れて0.6秒で隠す ─ `/get-ui-spec` 13節）。閉じた設定パネルを画面外まで逃がした。`APP_HISTORY` **35件**。`debug_suite.js` **v1.14.3**。A側のみ・**プロトコル変更なし**・アドオン 2.8.7 のまま |
| **v2.8.11** | **枠の境界線のドラッグ**（隙間のつまみで隣り合う2本の列 / 行だけを変える。比は構成の署名ごとに `sync_grid_ratios` へ保存・ダブルクリックか上部の ⊞ で均等 ─ `/get-ui-spec` 12節）。あわせて**ローカル動画の履歴を押すと選択画面が開く**（`openLocalPicker`）。`APP_HISTORY` **34件**。`debug_suite.js` **v1.13.2**。A側のみ・**プロトコル変更なし**・アドオン 2.8.7 のまま |
| **v2.8.10** | **ローカル動画の拡大**（操作バーに「標準 / 枠いっぱい」と「🔍 100〜300%」。`<video>` だけを `scale()` し `.player-container.zoomed` を `overflow:hidden` ─ `/get-ui-spec` 11節）。YouTube は対象外。保存しない。`APP_HISTORY` **33件**。`debug_suite.js` **v1.12.0**。A側のみ・**プロトコル変更なし**・アドオン 2.8.7 のまま |
| **v2.8.9** | **🔊 音量ミキサー**（6枚目のトップメニュー。マスター＋枠ごとのスライダー、「枠N」・種類・タイトル付き、行ホバーで枠が光る）。**実際の音量 ＝ マスター × 枠ごと**（`changeMasterVolume()` は枠ごとの音量に触らない ─ `/get-ui-spec` 10節）。`sync_card_volume` を新設。`APP_HISTORY` **32件**。`debug_suite.js` **v1.11.0**。A側のみ・**プロトコル変更なし**・アドオン 2.8.7 のまま |
| **v2.8.8** | **一括コントローラーの出し方の設定**（下端に近づける／▲ 操作メニューのクリックのみ ─ `/get-ui-spec` 9節）。**ヘッダーのボタンの字面を1.5倍**・**秒送りを `⏪10s` / `10s⏩`**（枠ごと・一括の両方。ヘッダー幅500px以下では秒数を隠す）。🔴 **`ADDON_REQUIRED_VERSION` を導入**（0-1節）。アドオンは **2.8.7 のまま**（入れ直し不要を実機で確認）。`APP_HISTORY` **31件**。`debug_suite.js` **v1.10.0**。A側のみ・**プロトコル変更なし** |
| **v2.8.7** | **ピン枠の位置を4隅から選べるようにした**（ピン中の枠の ◀▶ で 左上→右上→左下→右下 ─ `/get-ui-spec` 8節）。**選べる隅は構成から毎回計算**（`cols <= 2` で右＝左、`rows <= 2` で下＝上に退化）。ピン留めボタンを 📌 → **⤢** に変え字面を1.3倍（`line-height: 0.77` でヘッダー高 38px を維持）。`APP_HISTORY` 29 → **30件**。`debug_suite.js` は **v1.9.1**（`D-Y10`〜`D-Y12` 新設・`pcViewportProbe` を収束待ちへ・棚卸し）。A側のみ・**プロトコル変更なし**・アドオン `.js` 無変更 |
| **v2.8.6** | **グリッドが画面より高くなり下が切れる不具合の修正**（`.main-view { min-height: 0 }` の1宣言 ─ `/get-ui-spec` 6節）＋ **薄い枠で URL 入力欄が隠れて入力できなくなる不具合の修正**（空枠の中身の2宣言 ─ 同 7節）。`debug_suite.js` は **v1.8.2**（ビューポート基準の判定へ格上げ・`D-Y7`〜`D-Y9` を新設）。`APP_HISTORY` の v2.8.5 の文言を実態に合わせて弱めた。A側のみ・**プロトコル変更なし** |
| **v2.8.5** | **ピン留め時のレイアウト崩れの修正**（`/get-ui-spec` 5節）。`updateLayout()` のピン枠にだけ開始位置（`1 / span N` × `1 / span 2`）を明示。🔴 **`order` には触らない。** A側のみ・**プロトコル変更なし**。`debug_suite.js` は v1.8.0（`D-Y` 群 ─ 判定30 / PC64） |
| **v2.8.4** | **取得用タブの増殖の修正**（8節🟡）。隠せなかった自分のタブを再利用するようにした。B側のみ・**プロトコル変更なし**。⚠️ **`index.html` は v2.8.3 と中身が同一**（版数表記と更新履歴の1行だけが違う ─ 配布の都合で切った版 / 0-2節） |
| **v2.8.3** | 🔴 **参照されなくなったコメント配列の破棄**（`/get-chat-feature-spec`）。`collectChatRefs()` / `releaseUnusedChatData()` を新設し、**中止（`maybeCancelChat()`）の判定も同じ参照集合に統一。** A側のみ・**プロトコル変更なし** |
| **v2.8.2** | **設定の横に `?`（ホバーで解説・11項目）／版数バッジのクリックで更新履歴**（`/get-ui-spec` 3節・4節）。`index.html` に `APP_HISTORY`（25件）。**トップメニューは5枚に。** A側のみ・**プロトコル変更なし** |
| **v2.8.1** | A側が `liveBy` / `livePolls` を保存するようにした（3行）。**プロトコル変更なし** |
| **v2.8.0** | 🔴 **ライブ配信のチャット対応**（`/get-chat-feature-spec` 1-6節）。**`chatMeta` / `chatDone` に `live` / `liveBy` / `livePolls` を追加＝マイナー。** `chat_fetcher_main.js` / `background.js` / `content_controller.js` / `index.html` / `manifest.json` |
| **v2.7.5** | **InnerTube への POST に SAPISIDHASH 認証ヘッダを追加**（`/get-chat-feature-spec` 1-3-2節）／**`CHAT_DISABLED` の理由コードを追加**（同 1-3-3節）。**プロトコル変更なし** |
| **v2.7.4** | **再生可否の確定と枠内通知**（`/get-ui-spec` 2節）。**プロトコル変更なし・アドオン `.js` 無変更** |
| **v2.7.3** | **自動デバッグ基盤 `debug_suite.js` を新設**（`/get-debug-suite`）。A側は `APP_VERSION` と `<script>` 1行のみ。アドオンは無変更 |
| **v2.7.2** | **コメント系設定の独立メニュー化**（`💬 コメント設定` / `.topmenu-dropdown` ─ `/get-ui-spec` 1節）。A側のみ |
| **v2.7.1** | **動画URLの永続化バグ修正**（`cardUrls` / 8節）／**コメント流しの調整UI**（`/get-danmaku-spec` 2節）。A側のみ |
| **v2.7.0** | **ニコニコ風コメント流し**（`/get-danmaku-spec` 1節）／**版数バッジへの「YouTube権限なし」追加**（メッセージ2本＝マイナーの根拠・4-1節） |
| **v2.6.5** | **取得成功かつ0件のときの専用表示**（A側のみ・7-7節）／**中継で落とした `ev`・命令の警告**（8節🔴）。プロトコル無変更 |
| **v2.6.4** | **取得エンジンの版数を注入時に受け渡す方式へ**（0-6節）／**取得失敗の理由コードと案内文の出し分け**（7-6節） |
| **v2.6.3** | **IndexedDB キャッシュ（gzip）** ─ A側のみ |
| **v2.6.2** | **C側（Python / yt-dlp / .bat / .reg / Native Messaging）を撤去。** iframe時代の残骸も撤去。アドオン更新時に取得タブを作り直す |
| **v2.6.1** | 取得タブを `tabs.hide()` で隠す／破棄方針の設定／チャット欄幅の全枠連動 |
| **v2.6.0** | **取得層を InnerTube 直接取得へ置換**（MAIN world注入 + ストリーミング配送）。C側は併存 |
| v2.3.0〜v2.5.1 | ➕送信ボタン（5〜6節）／一括シークの同期（10節）／アーカイブチャットの取得と表示。**詳細は `history_protocol.md`** |
| ❌ **v2.4.1** | **欠番。** ➕送信ボタンが表示されなくなり撤回した。**再利用しない** |

⚠️ **未着手の版は 11節（ロードマップ）が正本。ここへ「予定」の行を書かないこと。**
2026-08-16 まで **「v2.8.0（予定）メンバー限定コンテンツの再生対応（可否未確定）」**が残っていたが、
**実際には v2.7.4 / v2.7.5 で実装済み**だった（鉄則 #36 で発見）。

### 0-4. 整合チェックの仕組み

```
content_controller.js  起動時
  └─ chrome.runtime.getManifest().version を取得
       └─ window.postMessage({ type:'EXTERNAL_SYNC_EVENT', state:'addonInfo', version })
            └─ controller.html が APP_VERSION と照合し、トップバーのバッジへ反映
```

A側のリスナー登録が間に合わない場合に備え、**0ms / 300ms / 1500ms の3回**送信する。

| バッジ表示 | 色 | 意味 |
| :--- | :--- | :--- |
| `v2.8.8 / アドオン v2.8.7` | 緑 | ★v2.8.8: アドオンが `ADDON_REQUIRED_VERSION` と一致。HTML とアドオンの版数が違う期間は両方を出す（同じなら `v2.8.7` のように1つ） |
| `HTML v2.8.1 ⇔ アドオン v2.6.1` | 橙 | **不一致。古い方を差し替えること** |
| `v2.8.1 / YouTube権限なし` | 橙 | 版数は一致しているが youtube.com の実行許可が無い ★v2.7.0（4-1節） |
| `v2.8.1 / アドオン未検出` | 赤 | アドオンが応答していない（8節の最重要項目） |

判定タイムアウトは 4000ms（`ADDON_DETECT_TIMEOUT_MS`）。

⚠️ v2.6.0 以降は youtube.com の `host_permissions` が常時必要。
**「YouTube権限なし」は v2.7.0 で橙バッジとして区別できるようになった**（4-1節）。
v2.6.4 で見送った経緯は `history_protocol.md`。

### 0-5. リリース時のチェックリスト

1. `index.html` の `APP_VERSION` を更新
2. 🔴 **アドオンの `.js` を変えた版だけ**: `manifest.json` の `"version"` と `ADDON_REQUIRED_VERSION` を同じ値に上げ、直下の `vX.Y.Z.zip` を作り直し、アドオンを再読み込み（`about:debugging`）
3. アドオンを変えない版: `manifest.json` と `ADDON_REQUIRED_VERSION` は据え置く
4. コントローラーを再読み込みし、**バッジが緑になることを確認**
5. この仕様書の「最終検証日」と版数を更新

### 0-6. 取得エンジンの版数照合 ★v2.6.4

版数バッジ（0-4節）が見るのは **`manifest.json` の版数**であって、
**取得タブの MAIN world で実際に動いているエンジンの版数ではない。**
隠して保持した取得タブでは旧エンジンが生き残るため（8節🔴）、両者はずれうる。

```
background.js  ensureInjected(tabId)
  ├─ executeScript(ISOLATED, content_yt_chat.js)
  ├─ executeScript(MAIN, func) … window.__SYNC_CHAT_EXPECTED_VERSION = manifest の版数
  │                               ★毎回上書きされる
  └─ executeScript(MAIN, chat_fetcher_main.js)
       └─ 構築時に1回だけ読む → const ENGINE_VERSION（以後変わらない）
```

| 診断口（取得タブの MAIN world） | 返すもの |
| :--- | :--- |
| `__syncChatEngine.version` | エンジンが**構築時に**受け取った版数。固定 |
| `__syncChatEngine.expected()` | 注入側が**最後に**置いた版数 |
| `__syncChatEngine.stale()` | 両者が食い違えば `true`＝旧エンジンの生き残り |

🔴 **`background.js` の `ready` 照合警告は、旧エンジン生存時には発火しない。**
`chat_fetcher_main.js` は冒頭の `if (window.__syncChatEngine) return;` で早期脱出するため、
旧エンジンが残っているタブへ再注入しても **`ready` そのものが post されない。**
この警告が意味を持つのは `__SYNC_CHAT_EXPECTED_VERSION` が未設定で `(unknown)` になった場合
（＝注入手順が崩れた場合）の安全弁としてのみ。
**旧エンジン生存の実際の検出役は `stale()` である。**

⚠️ `ready` は `content_yt_chat.js` が中継し、**`background.js` で消費して終わる。**
A 側へは流さないため、この機構でプロトコルは変わっていない。

---

## 1. 構成とファイル責務

| 側 | 実体 | 責務 |
| :--- | :--- | :--- |
| **A** | `controller.html` | UI全体・YouTube/ローカル動画の再生制御・セッション管理・**再生同期**・チャット描画・**コメントキャッシュ**・**コメント流し**（v2.7.0） |
| **B** | `manifest.json` | 権限・スクリプト注入対象の定義 |
| **B** | `background.js` | タブ間のメッセージルーティング・取得タブの確保と破棄 |
| **B** | `content_controller.js` | コントローラーページ ⇔ 拡張機能 の双方向中継 |
| **B** | `content_video.js` | 配信サイトの video 要素の直接操作・時間報告 |
| **B** | `content_youtube_scrape.js` | YouTube一覧と再生ページ（v2.8.13〜）への「➕送信」ボタン注入・処理結果の表示 |
| **B** | `content_yt_embed.js` | ★v2.9.0 枠の中の YouTube（embed）で関連動画のクリックを止めて親へ渡す・点呼に答える（4-2節） |
| **B** | `content_yt_chat.js` | 取得タブの ISOLATED 中継（MAIN world ⇔ 拡張機能）。**素通しではなく `ev` で選別する**（8節🔴） |
| **B** | `chat_fetcher_main.js` | 取得タブの MAIN world 取得エンジン（InnerTube） |
| ~~C~~ | ~~`chat_helper.py`~~ | **v2.6.2 で撤去。** 現在は A と B のみ |

---

## 2. 全体の経路

### A → B（コントローラーから配信サイトへの命令）

```
controller.html
  └─ window.postMessage({ type:'SYNC_CMD', action, value })
       └─ content_controller.js (file://・localhost・GitHub Pages)
            └─ chrome.runtime.sendMessage({ type:'SYNC_COMMAND', action, value })
                 └─ background.js
                      └─ chrome.tabs.sendMessage(tabId, { action, value })
                           └─ content_video.js ── (video要素を操作)
```

### B 内（➕ でツールのタブが無いとき）★v2.21.0（アドオン 2.19.0）

```
content_youtube_scrape.js ── chrome.runtime.sendMessage({ type:'YOUTUBE_ADD_VIDEO', url, title, requestId })
  └─ background.js  enqueueAddVideo → handleAddVideo（1本ずつ順に）
       ├─ 開いている途中（storage.session の addPending）→ 控えに足す
       ├─ CONTROLLER_TAB_URLS のタブへ { type:'CONTROLLER_PING' } → 答えた（{ ok:true }）タブへ EXTERNAL_ADD_VIDEO（今までどおり）
       └─ 答えるタブが無い → chrome.tabs.create({ url: toolUrl, active:false }) → 控える
            └─ YouTube のタブへ { type:'YOUTUBE_ADD_OPENING', requestId }（「⏳ ツール起動中」・待ち 40秒）
controller.html（開いたタブ）── 起動を終えたら window.postMessage({ type:'CONTROLLER_READY', version }) ＋ <html data-sync-controller-ready="1">
  └─ content_controller.js ── chrome.runtime.sendMessage({ type:'CONTROLLER_READY' })
       └─ background.js ── toolUrl を覚える → 控えを順に EXTERNAL_ADD_VIDEO で送る（25秒来なければ開いたタブへそのまま送る）
```

### A ⇄ 枠の中の視聴ページ（埋め込みで再生できない枠）★v2.22.0（アドオン 2.20.0）

```
埋め込み（YT.Player）── onError 101 / 150 ──→ controller.html  handlePlayerError ＋ maybeSwitchToWatch（0.8秒待つ）
  └─ switchToWatchFrame: reloadResume を控える → destroy → loadSingleYT → createWatchPlayer
       └─ <iframe src="https://www.youtube.com/watch?v=<ID>">（rules_frame.json が X-Frame-Options を外す ─ 出どころがこのツールのときだけ）
            └─ content_yt_watch.js（document_start・親がこのツールのときだけ）
                 ├─ A → 枠: postMessage({ type:'SYNC_WATCH_CMD', cmd, value }, 'https://www.youtube.com')
                 └─ 枠 → A: window.parent.postMessage({ type:'SYNC_WATCH_STATE', … }, 親のオリジン)
                      └─ handleEmbedMessage: 送り主の iframe が一致する視聴ページの枠の _report() へ
                           └─ playability が OK → onReady（覚える）／ OK でない・20秒返事なし → onError → 今までの確定（▶ から 10秒）→ 通知
```

### A → B（コントローラーからYouTubeタブへの結果通知）★v2.3.0

```
controller.html
  └─ window.postMessage({ type:'CONTROLLER_TO_YOUTUBE', event:'addVideoResult', ... })
       └─ content_controller.js
            └─ chrome.runtime.sendMessage({ type:'YOUTUBE_ADD_RESULT', ... })
                 └─ background.js  ── chrome.tabs.query({ url:['https://*.youtube.com/*'] })
                      └─ chrome.tabs.sendMessage(tabId, { type:'YOUTUBE_ADD_RESULT', ... })
                           └─ content_youtube_scrape.js ── (➕送信ボタンの表示を更新)
```

### InnerTube 直接取得（★v2.6.0 / v2.6.2 以降は唯一の経路）

```
controller.html
  └─ window.postMessage({ type:'CHAT_STREAM_REQUEST', videoId, mode, requestId })   ★v2.10.0 mode = 'top' | 'all'
       └─ content_controller.js
            └─ runtime.sendMessage({ type:'FETCH_CHAT_STREAM', videoId, requestId, mode })
                 └─ background.js
                      ├─ youtube.com タブを確保（軽量な https://www.youtube.com/ 1枚を共用）
                      ├─ scripting.executeScript({ world:'ISOLATED' })  … 中継スクリプトを注入
                      └─ scripting.executeScript({ world:'MAIN' })      … 取得ループを注入
                           │
                           ▼ 取得ループ（MAIN world / ページオリジン）
                           └─ window.postMessage({ __syncChat:1, ev:'chunk', ... })
                                └─ content_yt_chat.js（ISOLATED）
                                     └─ runtime.sendMessage({ type:'CHAT_CHUNK', ... })
                                          └─ background.js（中継のみ）
                                               └─ tabs.sendMessage(controllerTabId, {...})
                                                    └─ content_controller.js
                                                         └─ window.postMessage(... state:'chatChunk')
                                                              └─ controller.html
```

⚠️ **MAIN world には `browser.*` API が無い。** 結果を返す手段は `window.postMessage` のみで、
ISOLATED の content script が受けて中継する構造が**必須**である。

⚠️ **content script（ISOLATED）から fetch してはいけない。** Firefox では拡張機能の principal で
飛ぶため `Origin: moz-extension://` となり HTTP 403 になる。取得は必ず MAIN world で行う。

### A → B（ライブへのコメント投稿）★v2.16.0

```
controller.html
  └─ window.postMessage({ type:'CHAT_POST_REQUEST', requestId, videoId, text, dryRun })
       └─ content_controller.js → runtime 'POST_CHAT_MESSAGE'
            └─ background.js startChatPost（取得と同じタブ・注入を確かめる）→ tabs.sendMessage 'CHAT_POST'
                 └─ content_yt_chat.js（PASS_CMD）→ MAIN chat_fetcher_main.js chatPost
                      └─ 結果は ev:'post' → 取得と同じ中継 → state:'chatPost'
```

詳細は `/get-chat-feature-spec` 1-7節。`background.js` で失敗した（タブ・注入）ときも `ev:'post', ok:false` を返す。

### A → B（YouTube の視聴履歴）★v2.19.0（アドオン 2.17.0）

```
controller.html
  └─ window.postMessage({ type:'YT_HISTORY_REQUEST', requestId })
       └─ content_controller.js → runtime 'FETCH_YT_HISTORY'
            └─ background.js startYtHistory（取得と同じタブ・注入を確かめる）→ tabs.sendMessage 'CHAT_HISTORY'
                 └─ content_yt_chat.js（PASS_CMD）→ MAIN chat_fetcher_main.js ytHistory
                      └─ 結果は ev:'history' → 取得と同じ中継 → state:'ytHistory'
```

詳細は `/get-chat-feature-spec` 1-8節。🔴 `items` / `shorts` / `dups` は `background.js` の `sendChatStreamEvent` と `content_controller.js` の両方で列挙して転送する（7-4節）。

### A → B（動画の概要欄・コメント）★v2.20.0（アドオン 2.18.0）

```
controller.html
  └─ window.postMessage({ type:'YT_INFO_REQUEST', requestId, videoId, op:'desc'|'page', token })
       └─ content_controller.js → runtime 'FETCH_YT_INFO'
            └─ background.js startYtInfo（取得と同じタブ・注入を確かめる）→ tabs.sendMessage 'CHAT_INFO'
                 └─ content_yt_chat.js（PASS_CMD・op / token を渡す）→ MAIN chat_fetcher_main.js ytInfo
                      └─ 結果は ev:'info' → 取得と同じ中継 → state:'ytInfo'
```

詳細は `/get-chat-feature-spec` 1-9節。🔴 `op` / `desc` / `page` は `background.js` と `content_controller.js` の両方で列挙して転送する。`content_yt_chat.js` は `op` / `token` を MAIN へ渡す。`background.js` で失敗した（タブ・注入）ときも `ev:'info', ok:false` を返す。

### B → A（配信サイト・YouTube・チャットの報告）

```
content_video.js / content_youtube_scrape.js / background.js
  └─ chrome.runtime.sendMessage({ type:'VIDEO_STATE_CHANGE' | 'YOUTUBE_ADD_VIDEO', ... })
       └─ background.js
            └─ chrome.tabs.sendMessage(tabId, { type:'EXTERNAL_STATE_UPDATE' | ... })
                 └─ content_controller.js
                      └─ window.postMessage({ type:'EXTERNAL_SYNC_EVENT', state, ... })
                           └─ controller.html ── (addEventListener)
```

### ⛔ 撤去済みの経路（復活させないこと）

| 版数 | 経路 |
| :--- | :--- |
| v2.5.0 | `CHAT_CONTINUATION_REQUEST` → `FETCH_CHAT_CONTINUATION` → `EXTERNAL_CHAT_CONTINUATION`（iframe方式） |
| v2.6.2 | `CHAT_ARCHIVE_REQUEST` → `FETCH_CHAT_ARCHIVE` → `sendNativeMessage('chat_helper')` → yt-dlp |

⚠️ **v2.5.0 の撤去は宣言だけで実体が残っていた**（v2.6.2 で発見）。
撤去したら必ず `grep` で実体の消滅を確認すること。

---

## 3. A → B メッセージ一覧（`type: 'SYNC_CMD'`）

| action | value | 意味 | A側送信 | B側受信 |
| :--- | :--- | :--- | :---: | :---: |
| play | なし | 一括再生 | ✅ | ✅ |
| pause | なし | 一括停止 | ✅ | ✅ |
| seek | 差分秒（数値・負可） | 相対スキップ | ✅ | ✅ |
| seekTo | 絶対秒（数値） | 絶対時間シーク | ✅ | ✅ |
| speed | 倍率（数値） | 再生速度変更 | ✅ | ✅ |
| requestTime | なし | 現在時間の報告要求 | ✅ | ✅ |

実装上の注意:
- seek / seekTo は `content_video.js` 側でイベントを手動発火させていない（`currentTime` 代入のみ）
- seekTo のみシーク後 50ms で再生/停止状態を補正する処理あり
- **v2.4.3 の再生同期でメッセージは追加していない。** A側が pause → seek → play を
  既存コマンドのまま時間差で送るだけで成立する（§9）
- pause と seek は到着順が入れ替わっても最終状態が同じ（可換）なため、
  `background.js` が毎回 `chrome.tabs.query` を挟むことによる順序非保証は実害にならない

---

## 4. B → A メッセージ一覧（`type: 'EXTERNAL_SYNC_EVENT'`）

🔴 **★v2.20.3: A側は `EXTERNAL_SYNC_EVENT` を同じ窓から来たもの（`event.source === window`）だけ受ける。** B側は `content_controller.js` から同じ窓へ `window.postMessage` で送るので通る。B側の送り口を別の窓（iframe・`window.parent`・`opener`）に変えると届かなくなる。`SYNC_EMBED_*`（埋め込みの中から `window.parent` へ）は別扱いで、`handleEmbedMessage` が送り主のオリジン（`www.youtube.com`）を見る。

| state | フィールド | 意味 | B側送信 | A側受信 |
| :--- | :--- | :--- | :---: | :---: |
| timeReport | time, siteName | 現在の再生時間とサイト名 | ✅ | ✅ |
| addYoutubeVideo | url, title, **requestId** | YouTubeの「➕送信」ボタン | ✅ | ✅ |
| addonInfo | version | アドオンの版数 | ✅ | ✅ |
| **ytPermission** ★v2.7.0 | granted | YouTube への実行許可があるか（4-1節） | ✅ | ✅ |
| **chatMeta** | requestId, videoId, videoMs, ok, error | 取得開始の通知。動画長を先に渡す | ✅ | ✅ |
| **chatChunk** | requestId, videoId, seq, comments[], emoji{}, lastT, **view**（★v2.10.0）, **liveRecovers**（★v2.11.0） | 逐次配送されるコメント塊。`view` は B側が実際に選んだ表示（`top` / `all` / `unknown`） | ✅ | ✅ |
| **chatDone** | requestId, videoId, total, complete, truncated, reqs, elapsed, **view**（★v2.10.0）, **endReason / endBy / liveRecovers / liveExits / recoverError**（★v2.11.0・ライブのみ。`endReason` = `ENDED` / `RECOVERY_FAILED` / `MAX_REQUESTS`）, **+最終チャンク** | 取得完了 | ✅ | ✅ |
| **chatPing** | active[], waiting[] | 5秒ごとの心拍。順番待ちの位置も含む。★v2.11.1: ライブの `active` に `live` / `livePolls` / `liveRecovers` / `liveExits` / `liveChecks` / `lastCheck` / `livePhase`（`poll` / `recover`）/ `lastOkAgoMs` / `lastCommentAgoMs` / `recoverError`（中継は `active` を丸ごと転送するので中継の変更は不要）。★v2.13.0: `viewers`（数 / 取れていなければ `null`）/ `viewersText`（YouTube の文字）/ `viewersAgoMs` / `viewersBy`（`updated_metadata` / `watch`）/ `viewersError` / `viewersOk` / `viewersFails` | ✅ | ✅ |
| **chatPost** ★v2.16.0 | requestId, videoId, ok, error, **canPost, reason, placeholder, httpStatus, echo**, **needLogin**（★v2.17.0） | ライブへの投稿の結果（エンジンの `ev:'post'`）。`dryRun` の要求には準備の結果（投稿できるか・理由・入力欄の案内文）だけを返す。🔴 5項目は `background.js` と `content_controller.js` の両方で列挙して転送（7-4節）。経路は `/get-chat-feature-spec` 1-7-2節 | ✅ | ✅ |
| **ytHistory** ★v2.19.0 | requestId, ok, needLogin, **items[]**（`{id,title,channel,len,pct}`・最大30件）, **shorts, dups**（エンジンで除いた数）, error, httpStatus | YouTube の視聴履歴（エンジンの `ev:'history'`）。要求は `YT_HISTORY_REQUEST`（A→B の window メッセージ）。経路は `/get-chat-feature-spec` 1-8節 | ✅ | ✅ |
| **ytInfo** ★v2.20.0 | requestId, videoId, ok, **op**（`desc` / `page`）, **desc**（概要欄）, **page**（コメントの1ページ）, error, httpStatus | 動画の概要欄・コメント（エンジンの `ev:'info'`）。要求は `YT_INFO_REQUEST`（A→B の window メッセージ）。形は `/get-chat-feature-spec` 1-9節 | ✅ | ✅ |
| relativeSeekReport | diff または time | 手動シークの差分 | ❌ 未実装 | ✅ |
| youtubeScrapeReport | items[] | 検索結果の一括取得 | ❌ 未実装 | △ |

⚠️ **relativeSeekReport 実装時の注意**: `background.js` と `content_controller.js` が
`diff` フィールドを削って再送信している。差分値を `time` に載せるか、中間2ファイルの
転送対象に `diff` を追加すること。

⚠️ **youtubeScrapeReport**: A側に `showScrapedResults()` は存在するが、
発火条件の `activeScrapeCardId` を設定するコードがないため改修が必要。

### 4-1. YouTube 実行許可の問い合わせ ★v2.7.0

Firefox の MV3 は `host_permissions` がオプトインで、アドオンの再読み込みや更新の後に
YouTube の許可が外れることがある（8節🔴 の最重要項目）。外れたままだとチャット取得だけが
失敗し、バッジは緑のままなので**画面から理由が読めない。** これを表示するための往復。

| # | 経路 | メッセージ |
| :-: | :--- | :--- |
| 1 | `content_controller.js` → `background.js` | `{ type:'QUERY_YT_PERMISSION' }` |
| 2 | `background.js` → `content_controller.js` | `{ type:'EXTERNAL_YT_PERMISSION', granted:<bool> }` |
| 3 | `content_controller.js` → ページ | `{ type:'EXTERNAL_SYNC_EVENT', state:'ytPermission', granted:<bool> }` |

- 問い合わせは `content_controller.js` が**自分の判断で**投げる。**A側からの問い合わせ経路は作らない**
  （A→B のメッセージを増やさずに済み、既存の `SYNC_CMD` と混ざらない）
- `addonInfo` と同じ **0ms / 300ms / 1500ms の3連投**に乗せる。A側のリスナー登録が
  間に合わない問題は権限側にも等しく起きるため
- `window` の `focus` でも投げ直す。**別タブで許可を与えて戻ると再読み込みなしで緑へ戻る**（実機確認済み）
- 🔴 **`sendResponse` を使わない。** `background.js` のリスナーは全分岐が同期応答で
  統一されている（`return true` を一切使っていない）。ここだけ非同期応答を持ち込むと
  リスナー全体の戻り値の扱いを変えることになる。**`sender.tab.id` へ押し返す**
- 判定は既存の `hasYouTubePermission()`（`ytOriginPatterns()` を manifest から引く）を再利用する。
  **パターンを手で書き写さない**

🔴 **この判定で処理を止めてはいけない。** バッジは表示専用である。
`ytPermission === false` を理由にチャット取得を中止したり、ボタンを無効化したりしないこと。
`permissions.contains` のパターン判定は取り違えが起きやすく、**正常な環境を弾いた実績がある**
（`/get-chat-feature-spec` 6節）。**注入の成否だけが権威**であり、事前判定は
「失敗したときの文面を良くするため」にしか使わない。

⚠️ **判定できないことを異常として出さない。** `hasYouTubePermission()` は判定不能のとき
`true` を返し、A側も `ytPermission === null`（未応答）は緑のままにする。
**`=== false` のときだけ橙**にする。

⚠️ バッジの優先順位は **版数不一致・アドオン未検出 > 権限なし**。
「権限なし（橙）」と「アドオン未検出（赤）」が区別できないと、この改修の意味がなくなる。

### 4-2. 枠の中の YouTube（embed）との直接のやりとり ★v2.9.0

🔴 **`EXTERNAL_SYNC_EVENT`（background 経由）ではない。** embed の content script（`content_yt_embed.js`）と A側が `postMessage` で直接やりとりする。

| 向き | `type` | 中身 | 用途 |
| :--- | :--- | :--- | :--- |
| embed → A | `SYNC_EMBED_OPEN` | `videoId` / `list` / `href` / `title` / `embedHref` / `version` | 関連動画が押された。A側はその枠で読み込む |
| A → embed | `SYNC_EMBED_PING` | `nonce` | 点呼（debug_suite の D-W1） |
| embed → A | `SYNC_EMBED_HELLO` | `nonce` / `embedHref` / `version` | 点呼への返事 |
| A → embed | `SYNC_EMBED_METER` ★v2.12.0 | `attach` / `report` | 音量メーター。`attach:true` で付け替えを許可、`report:true` で 0.1秒ごとの報告を3秒間貸し出す。A側は1秒ごとに全 YouTube 枠へ送る |
| A → embed | `SYNC_EMBED_COMP` ★v2.18.0 | `on` / `freq`（1000〜12000 Hz）/ `threshold`（-60〜0 dB）/ `ratio`（2〜20） | 高音を抑える。枠の中で範囲に丸める。`on:true` は付け替えを許す（メーターのスイッチを切っていても）。A側は1秒ごとの `meterTick` と設定を変えたときに送る。BROKEN で付け替えをやめた動画には `on:false` |
| embed → A | `SYNC_EMBED_LEVEL` ★v2.12.0 | `db` / `speechDb` / `state`（`running` / `waiting` / `suspended` / `error` / `off`）/ `why` / `latencyMs` / `volume` / `muted` / `paused` / `loudnessDb` / `perceptualLoudnessDb` / `embedHref` / `version` / **`compOn` / `compDb`（`DynamicsCompressorNode.reduction`・0 以下）/ `compLatencyMs`**（★v2.18.0） | 音のレベル（音量を掛けた後の RMS dBFS）。`perceptualLoudnessDb` は YouTube の動画全体の音の大きさ（`getPlayerResponse().playerConfig.audioConfig`） |
| embed → A | `SYNC_EMBED_METER_BROKEN` ★v2.12.0 | `why` / `embedHref` / `version` | 付け替えた後、再生中なのに `AudioContext` が3秒 `running` に戻らない。A側はその枠を付け替えなしで読み直し、元の位置へ戻す（同じ動画のあいだは `attach` を送らない） |

- **A側の受け口**（`handleEmbedMessage`）: `event.origin` が `https://www.youtube.com` 以外は捨てる。枠は ① `event.source` ＝ `ytPlayers[id].getIframe().contentWindow` ② 無ければ `embedHref` と iframe の `src` の videoId が一致する枠が1つだけのとき。どちらで決めたかを `lastEmbedEvent.how` に残す。`videoId` は11文字の形だけ通す。
- **embed 側の条件**: 親のオリジン（embed URL の `origin=`、無ければ `document.referrer`）が `syanao-coder.github.io` / `localhost` / `127.0.0.1` / `file://` のときだけ動く（他のサイトの埋め込みは変えない）。止めるのは**修飾キーなしの左クリック**で、**今の動画と同じ ID のリンク（タイトル・ロゴ）は止めない**。window の capture に `document_start` で付けるので YouTube 自身の click 処理より先に走る。
- `manifest.json` は `https://*.youtube.com/*` の権限の内側（`youtube-nocookie.com` は IFrame API が使わないので入れない＝権限を増やさない）。
- 実測（2026-10-03 Floorp）: `source` で全枠が決まり、点呼の返事は約1.0秒。読み込み後3秒の `playerState` は 5（cued）。
- ★v2.22.0: `content_yt_embed.js` は視聴ページの枠（`www.youtube.com/watch*`）でも動く（点呼・音量メーター・高音を抑える・「その他の動画」）。動画 ID は `/watch?v=` からも読み、メーターの映像は `#movie_player video.html5-main-video` を先に探す。A の `embedVideoIdOf` も `/watch?v=` を読む。

### 4-3. 枠の中の視聴ページとのやりとり ★v2.22.0（アドオン 2.20.0）

埋め込みのプレーヤーが断った枠（メン限など）に入れる、YouTube の視聴ページ（`www.youtube.com/watch?v=<ID>`）との直接のやりとり。4-2節と同じく `postMessage`。経路の図は2節。記録 `report_v2_22_0.md`。

| 向き | `type` | 中身 | 用途 |
| :--- | :--- | :--- | :--- |
| A → 枠 | `SYNC_WATCH_CMD` | `cmd`（`play` / `pause` / `seek` / `rate` / `volume` / `mute` / `unmute`）/ `value` | ページのプレーヤー（`#movie_player`）の関数で行う。プレーヤーができる前の指示は貯める。A 側も最初の報告が来るまで貯める |
| 枠 → A | `SYNC_WATCH_STATE` | `state`（A の指示が来る前の一時停止は 5・広告中は 3）/ `t` / `rate` / `vol` / `muted` / `duration` / `live` / `title` / `author` / `playability`（`playabilityStatus.status`）/ `reason` / `ad` / `fill`（プレーヤーが枠いっぱいか）/ `ready` / `version` / `swBlocked` / `embedHref` / `videoId` | 再生中は 0.25秒ごと・ほかは 1秒ごと・出来事のたび |

| 項目 | 決めごと |
| :--- | :--- |
| 切り替える時 | 埋め込みの `onError` の**出来事**が 101 / 150 のときだけ（`watchSwitchDecision`）。100（動画が無い）・再生リスト・アドオン 2.20.0 未満・https / localhost / 127.0.0.1 以外のページ・視聴ページの枠からは切り替えない。0.8秒（`WATCH_SWITCH_DELAY_MS`）待ち、同じプレーヤーのまま状態 1 / 3 でなければ切り替える（`onError` 150 は再生できる場合にも出る ─ `/get-ui-spec` 2-1節）。🔴 `handlePlayerError` を直接呼ぶ経路（判定）では切り替えない |
| 位置と再生の状態 | 🔄 と同じ控え（`reloadResume` ─ `/get-ui-spec` 9-5節）で戻す |
| 覚える | 視聴ページで playability が OK だった動画を `sync_watch_ids`（新しい順・100件）に入れ、次からは埋め込みを試さない。再生できなかった動画は入れない |
| 再生できなかったとき | playability が OK でない・20秒（`WATCH_NO_REPORT_MS`）返事が無い（表示を断られた）→ `onError`（`watch:<状態>`）→ 埋め込みの番号のまま今までの確定（▶ から 10秒）→ 通知（`/get-ui-spec` 2-7節） |
| 受け口 | `event.origin` が `https://www.youtube.com` で、送り主（`event.source`）が `ytPlayers[id].getIframe().contentWindow` に一致する視聴ページの枠だけ（動画 ID での当て推量はしない） |
| 枠の中の条件 | `document.referrer` のオリジンが `syanao-coder.github.io` / `localhost` / `127.0.0.1` のときだけ動く。普通に開いた視聴ページは何も変えない |
| 自動再生 | A が最後に出した指示が「再生」のときだけ再生を許す。ページが自分で始めた再生は止める（「最初の指示まで」では、位置合わせが先に届くと止められなかった）。利用者が枠の中を直接押した・キーを打ったときは任せる |
| 動画の終わり | ライブでない動画は終わりの 0.35秒手前で止める（終わると視聴ページが次の動画へ進み、同期が外れる。⚠️ 60秒の制限で実機では測れていない） |
| 位置 | A は最後の報告から、再生中で広告でなければ速度を掛けて進める |
| 題名 | 頭に「[視聴ページ] 」（`WATCH_TITLE_PREFIX`）と説明（`title` 属性）。セッションに保存する題名からは外す |
- ★v2.12.0 音量メーター: 🔴 **`createMediaElementSource` は元に戻せない。** 付け替えるのは「A側の許可あり・動画が再生中・`AudioContext` が `running`」のときだけ（`suspended` のまま付け替えると無音になるおそれ）。🔴 **`mozCaptureStream` は使わない**（Floorp で元の音が戻らなかった ─ `report spike_audio_a1.md`）。content script（隔離環境）からの付け替えは実機で動いた（2026-10-22）。遅れ 32〜36ms（全枠同じなので枠どうしのずれは出ない）。逃げ道: A側の `METER_FEATURE = false` で指示を送らなければアドオンは何もしない。

---

## 5. A → B メッセージ（`type: 'YOUTUBE_ADD_RESULT'`）★v2.3.0

「➕送信」ボタンの処理結果を、押されたボタンだけに返すための経路。

```js
{
  type: "YOUTUBE_ADD_RESULT",
  requestId: "req_1712345678901_37",  // YOUTUBE_ADD_VIDEO で受け取ったIDをそのまま返す
  status: "loaded" | "duplicate" | "slotFull" | "invalid",
  slotIndex: 3                        // 1始まりの枠番号（loaded / duplicate 時のみ有効）
}
```

| status | 意味 | B側のボタン表示 | 色 |
| :--- | :--- | :--- | :--- |
| `loaded` | 枠へロード成功 | `✓ 枠3へ送信` | 緑 #2ed573 |
| `duplicate` | 既に同じ動画が入っている | `⚠ 枠3に追加済み` | 橙 #ffa502 |
| `slotFull` | 9枠すべて使用中で追加不可 | `✗ 枠が一杯` | 赤 #c0392b |
| `invalid` | URLからvideoIdを抽出できない | `✗ 取得失敗` | 赤 #c0392b |
| （応答なし） | 6秒以内に結果が返らない | `✗ 応答なし` | 赤 #c0392b |
| （ツール起動中）★v2.21.0 | ツールのタブが無く、アドオンが後ろで開いている（`YOUTUBE_ADD_OPENING`）。待ち時間を 40秒に延ばす | `⏳ ツール起動中` | 灰 #747d8c |

表示は 2500ms 後に `➕ 送信` へ戻り、同時に連打ロックも解除される。

---

## 6. ➕送信ボタンの仕様（v2.3.0 / v2.3.1 / v2.4.0）

### 6-1. 責務分担

| 項目 | 担当 | 理由 |
| :--- | :--- | :--- |
| 重複判定 | **A側** | B側は枠の現在の状態を知らない。🧹でクリアした枠へ再送信できる必要がある |
| 結果表示 | B側 | 判定結果を受け取って表示するだけ |
| 連打抑止 | 両側 | B側=busyフラグで往復を減らす / A側=最終判定 |

### 6-2. 重複判定キー

URL文字列ではなく **videoId（11文字）** で比較する。プレイリストURLは `'list:<playlistId>'`。
同一動画でも `?t=120s` `?pp=xxxx` `youtu.be/` 等でURL文字列が揺れるため。

A側は `cardVideoKeys{cardId → key}` で枠ごとのキーを保持し、
`getSlotVideoKeys()` が YT Player の `getVideoData().video_id` も併用して照合する
（プレイリスト枠は「リスト自体」と「再生中の動画」の両方が一致対象）。

キーの破棄タイミング: `resetPlayer`(🧹) / `destroyPlayerCard`(🗑) / `handleLocalSelect`（ローカル動画へ差し替え）。

**比較対象の範囲**: 送信ボタン押下時に**全枠の現在の内容**と比較する。
手動入力で入れた動画とも突き合わせるが、**手動入力そのものは一切制限しない**。
弾かれるのは送信ボタン経由の投入のみ（`requestId` が付いている呼び出しのみ判定を行う）。

### 6-3. 🔴 DOMセレクタの大原則

1. **クラス名に依存しない。** YouTubeは `yt-content-metadata-view-model-wiz` →
   `yt-content-metadata-view-model` のようにクラス名の `-wiz` サフィックスを予告なく廃止する。
   完全一致で書くと全滅する。
   → **カスタム要素名（タグ名）を主軸**にし、クラス名を使う場合は `[class*="..."]` の部分一致にする。
2. **IDセレクタは使わず `[id="..."]` の属性セレクタを使う。**
   YouTubeは全カードが同じidを持つ（`#metadata-line` `#video-title` が数十個重複）。
   `element.querySelector('#metadata-line')` は document 全体の最初の一致を評価し、
   「配下に無い」＝null と誤判定されうる。
3. **`findInsertTarget()` は null を返さない。** 最終手段としてカード自体を返す。
   位置は崩れてもボタンが「まったく出ない」より良い。

### 6-4. 挿入仕様

- 対象セレクタ: `ytd-rich-item-renderer` / `ytd-video-renderer` / `ytd-grid-video-renderer` /
  `ytd-compact-video-renderer` / **`yt-lockup-view-model`**（2025年以降の新レイアウト）
- **入れ子対策**: ホーム画面は `ytd-rich-item-renderer` の内側に `yt-lockup-view-model` が入り
  両方がセレクタに一致する。`card.querySelector(cardSelectors)` で子孫に一致要素があれば
  外側をスキップし、**内側を優先**する
- 挿入先の優先順位: `[id="metadata-line"]` → `yt-content-metadata-view-model` →
  `[class*="content-metadata-view-model"]` → `yt-lockup-metadata-view-model` →
  `[id="meta"|"details"|"byline-container"]` → タイトルの親 → カード自体
- サムネイル上へのオーバーレイは、ホバー時の自動プレビューがサムネイル領域をDOMごと
  差し替えるため**不採用**
- タイトル取得: 専用タイトル要素 → `title`属性 → `aria-label`
  （`by` / `投稿者:` / `作成者:` で分割＝多言語対応）
- Shorts除外: href の `/shorts/`、`ytd-reel-*` / `ytm-shorts-lockup-view-model` の祖先・子孫、
  `[overlay-style="SHORTS"]`
  ⚠️ **`ytd-rich-shelf-renderer` を無条件に除外してはいけない。** Shorts以外のシェルフでも
  使われ通常動画を巻き添えにする。必ず `ytd-rich-shelf-renderer[is-shorts]` と属性で限定する

### 6-5. ボタンUI（v2.4.0で分割型に変更）

```
┌──────────┬────┐
│  ➕ 送信  │ ⧉ │   ← 1つのボタンを左右2分割したセグメント型
└──────────┴────┘
```

- 外側の `<span class="sync-btn-group">` が角丸・影・`overflow:hidden` を持ち、
  内側の2つの `<button>` は `border-radius:0` にして境界線だけで区切る
- 左（`sync-send-to-controller-btn`）: コントローラーへ送信。結果で色が変わるのは**左だけ**
- 右（`sync-copy-url-btn`）: URLをクリップボードへコピー。`✓`(緑) / `✗`(赤) を1500ms表示
- `type="button"` を明示し、`preventDefault` / `stopPropagation` /
  `stopImmediatePropagation` の3点セットでYouTube側のカード遷移ハンドラを止める

### 6-6. URLの整形（buildCleanUrl）

hrefには `pp=`（トラッキング）や `si=` が付く。同時視聴で意味を持つ
**`v` / `list` / `t` / `index`** だけを残して再構築し、送信・コピーの両方で使う。

### 6-7. クリップボード実装

`navigator.clipboard.writeText()` を第一手段とし、
**失敗時は画面外テキストエリア + `execCommand('copy')`** へフォールバックする。
フォールバック用テキストエリアは `display:none` にしてはいけない（選択できずコピーに失敗する）。
`position:fixed` で画面外へ逃がすこと。manifest の `permissions` に **`clipboardWrite`** が必要。

### 6-9. ツールのタブが無いとき（後ろで開く）★v2.21.0（アドオン 2.19.0）

2026-12-23 利用者の質問「まだ同時試聴ツールを開いてない場合は新規タブで開くようにできる？」→ 選択「後ろで開くで進める」（YouTube に残ったまま続けて ➕ できる）。経路の図は2節。記録 `report_v2_21_0.md`。

| 項目 | 決めごと |
| :--- | :--- |
| ツールかどうか | `CONTROLLER_TAB_URLS` に合うタブへ `CONTROLLER_PING`。答えるのはツールのページだけ（`content_controller.js` は `#playersGrid` のあるページでだけ動く）。URL が合うだけの別の localhost のページは数えない |
| 開き方 | `chrome.tabs.create({ url, active:false, windowId: 押したタブの窓, openerTabId })`。🔴 **前に出さない**（`active:true` だと YouTube から離れる） |
| 開く URL | `storage.local` の `toolUrl`（最後に `CONTROLLER_READY` を出したツールの `origin + pathname`・http / https だけ）。無ければ `https://syanao-coder.github.io/.github.io/`。手元の版の測定（127.0.0.1）で手元の版を開けるようにするため。file: は `tabs.create` で開けないので覚えない |
| 送る時 | 🔴 **A の `CONTROLLER_READY` を待つ。** 開いた直後は保存URLからの枠の読み直し（50ms 後）と `YT.Player` の読み込みが終わっておらず、空き枠を見誤るおそれがある。A は `YT.Player` を待って（最大10秒）200ms 後に出す。中継の読み込みが後になる場合に備え、`<html data-sync-controller-ready="1">` も見る |
| 逃げ道 | 合図が 25秒（`TOOL_READY_TIMEOUT_MS`）来なければ開いたタブへそのまま送る（合図を出さない古い A を開いたとき。実測 25.6秒で届いた）。開いたタブが合図の前に閉じられたら控えを捨てる |
| 続けて押したとき | 開いている途中の ➕ は控えに足し、合図で順に送る（開くのは1枚）。`background.js` は ➕ を1本ずつ順に処理する（`addChain`。同時に2つ来ても2枚開かない） |
| 🔴 控えの置き場所 | `storage.session`（このバックグラウンドは30秒アイドルで止まる ─ 7節の取得と同じ注意）。待ちは実測 2〜3秒 |
| ツールが開いているとき | 今までどおりすぐ送る（開いた直後で準備中でも待たない） |
| ボタン | `YOUTUBE_ADD_OPENING` で「⏳ ツール起動中」（灰）・待ち 40秒（`TOOL_OPEN_TIMEOUT_MS`）。🔴 「⏳ ツールを開いています」は関連動画の欄（幅 約140px）で ⧉ が切れた（実機のスクリーンショット） |
| 確かめ | 実行役 `tests/real/check_add_newtab.js`（ツールを開いていない状態から始めるので `debug_suite.js` では作れない）。A の合図は `D-O3` |

### 6-8. カード再利用対策・監視方式

YouTubeはスクロール時にカードのDOMを**使い回す**（要素はそのままで中身だけ差し替わる）。
- クリックの瞬間にカードからURL/タイトルを再取得する（`resolveCurrent()`）
- 挿入済み判定は **フラグ + 実物（`.sync-btn-group`）の存在** の両方を確認する

監視は `MutationObserver` + `yt-navigate-finish` イベント + `setInterval` 2秒（自己修復）の3系統。
実行は `scheduleScan()` で300msデバウンスして束ねる。

`DEBUG = true` のとき、挿入0件なら内訳（`nested` / `already` / `noLink` / `shorts`）を
`console.warn` へ出力する。

---

## 7. チャット機能のプロトコル

**→ 実装の詳細は `/get-chat-feature-spec` を参照。**

### 7-1. A側は分割を意識する必要がある

| メッセージ | 内容 | タイミング |
| :--- | :--- | :--- |
| `chatMeta` | `videoMs`, `ok`, `error` | watch HTML 解析直後（実測 約1.0秒） |
| `chatChunk` | `seq`, `comments[]`, `emoji{}` | 取得しながら逐次（初回 実測 1.2〜1.7秒） |
| `chatDone` | `total`, `complete`, `elapsed` | 完了時 |

- `emoji` は**そのチャンクで新規に見つかったぶんだけ**を載せる（辞書全体を毎回送らない）
- `comments` は `t` 昇順。**チャンク間の順序も保持される**（実測）
- `seq` は通し番号。A側で欠番検出に使う（欠番を検出したら `store.gap` を立て、
  **キャッシュに保存しない**）
- `complete` は動画長（`lengthSeconds`）と最終コメント位置の照合結果

### 7-2. 束ね規則（段階1-F で確定）

```
先頭 3 リクエスト     … 即送信（初回到達 1.2〜1.7秒）
以降 20 リクエストごと … 束ねて送信（1メッセージ 約900件・約60KB）
```

20で「取得だけの床」に到達する。50以上にしても速くならず間隔が伸びるだけで、
**100は巨大メッセージの構造化複製が効き始めて逆に遅くなる。**

### 7-3. 🔴 最終チャンクは `chatDone` に同梱する

別メッセージにすると、A側が `chatDone` を受けて片付けたあとに最終チャンクが届き、
**そのぶんが丸ごと消える。** 段階1-F で検証アドオンが7回中7回これを踏んだ。

A側は `chatDone.total`（取得側が数えた件数）と自分の保持件数を**必ず突き合わせる**こと。
静かに減るのが一番まずいので、不一致は画面に出す。

### 7-4. ⚠️ 中間2ファイルでのフィールド欠落に注意

`background.js` と `content_controller.js` の**両方**で全フィールドを明示転送すること。
4節の `relativeSeekReport` の `diff` が中間ファイルで削られている既知バグと同じ構造にはまる。

### 7-5. A側レイアウトの既知の罠

- チャット欄の幅は **px ではなく枠に対する割合(%)** で保持する。
  px固定だと枠が小さいときに flex が縮められず、グリッドのトラック幅を押し広げてしまう
- `.player-container` の `min-height` は **0**。100px を残すと「下配置」時に枠が膨らむ
- 比率の範囲は 15%〜70%（`CHAT_RATIO_MIN` / `CHAT_RATIO_MAX`）

### 7-6. 取得失敗の理由コード ★v2.6.4

**プロトコル上の取り決めはこれだけ**: `chatMeta` / `chatDone` の **`error` 文字列の先頭に
理由コードを載せる。** メッセージもフィールドも増やさない。
書式は `CODE: 日本語の説明`（半角コロン＋スペース区切り）。

| 理由コード | 意味 |
| :--- | :--- |
| `MEMBERS_ONLY` | 再生自体ができない（メンバー限定・年齢制限など） |
| `NOT_LIVE_ARCHIVE` | ライブ配信のアーカイブではない（通常動画） |
| `CHAT_DISABLED` | チャットのリプレイが無効 |
| （コード無し） | 権限・通信・注入など原因未確定 |

A側は `/^([A-Z_]+):\s*([\s\S]*)$/` で分解する。

🔴 **理由コードを画面に露出させないこと。** A側で必ず分解してから表示する。

- B側の判定ロジック（`findPlayerResponse` / 判定順の根拠）→ `/get-chat-feature-spec` 1-5節
- A側の文言と出し分け表（見出しの全文・切り分け手順の全文）→ `/get-chat-feature-spec` 8-8節

⚠️ **理由コードを増やすときもプロトコルは変わらない**（文字列の中身が増えるだけ）。
ただし**A側が知らないコードを受け取ると「コード無し」扱いにならず、見出しが空になる**ため、
B側でコードを足したら必ずA側の分岐も同時に足すこと。

### 7-7. 「取得成功かつ0件」はプロトコル上の成功である ★v2.6.5

`chatMeta` が `ok:true`、`chatDone` が `ok:true` で `total:0` という組み合わせは**正常な成功**である。
`error` も理由コードも付かない。**B側は「取れなかった」ではなく「0件だった」としか言えない**ため、
これを異常として扱う判定は**A側に置く**。

| 側 | 責務 |
| :--- | :--- |
| B | 取得できたものを送る。0件でも `ok:true` で `done` を返す |
| **A** | `store.comments.length === 0` を見て専用表示へ分岐する |

⛔ **理由コード `EMPTY_REPLAY` は作らない。** B側から見て「空で返った」と
「本当に0件だった」は区別できないため、コードを足しても意味が増えない。
**メッセージもフィールドも増やさない**（＝この機能でプロトコルは変わっていない）。

A側の表示仕様は `/get-chat-feature-spec` 8-9節。

---

## 8. 既知の不具合・恒久的な制約

🔴 **【v2.22.0】枠の中の視聴ページの罠と制約**（4-3節・記録 `report_v2_22_0.md`・スパイク M2）

| 項目 | 内容 |
| :--- | :--- |
| 🔴 サービスワーカー | **枠の中の YouTube のページにサービスワーカーを登録させると、それ以後その場所（パーティション）の YouTube の読み込みはサービスワーカーが受け持ち、出どころ（triggeringPrincipal）が `https://www.youtube.com` になる。** `rules_frame.json` の `initiatorDomains` に当たらず、2枚目からの視聴ページが `X-Frame-Options` で断られた（2026-12-30 手元の版）。`content_yt_watch.js` が `document_start` で `Navigator.prototype.serviceWorker` を消す（サービスワーカーを切ったブラウザと同じ）。⛔ `initiatorDomains` に `www.youtube.com` を足さない（どのサイトの中でも外れてしまう）。盾オフでも第一者のサービスワーカーは枠の読み込みに使われなかった（実測） |
| 🔴 ページの関数の呼び方 | content script から `wrappedJSObject` のページの関数を `apply(p, 配列)` で呼ぶと失敗し、状態がずっと -1 だった。引数（数・真偽）を直接渡す |
| `X-Frame-Options` | 視聴ページが外のサイトの中への表示を断るのは `X-Frame-Options: SAMEORIGIN` だけ（CSP に `frame-ancestors` は無い ─ M2）。YouTube が CSP の `frame-ancestors` を足すと、この方式は使えなくなる |
| 重さ | 1枠あたり埋め込みより約 290〜550MB 重い（M2）。9枠すべてでは測っていない |
| 画面の変更 | プレーヤー以外を隠す CSS は YouTube の今の部品名（`#masthead-container`・`#secondary`・`#movie_player`・`.html5-video-container` など）に頼る。映像の入れ物を広げないと映像の高さが 0 になった（M2） |
| 規約 | 視聴ページを外のサイトの枠に入れるのは灰色（M2）。利用者のブラウザの中だけで、このツールが開く枠に限る |
| http でも再生できた | 指定のメン限は手元の版（`http://127.0.0.1`）でも視聴ページの枠で再生できた（2026-12-30・盾オフ）。11節の「① HTTPS 配信」は埋め込みの前提 |

---

⚪ **【v2.7.1 で解消】読み込んだ動画URLが再読み込みで消える**

原因は `resaveUrlsBasedOnOrder()` が **DOM（`urlInput_*`）を情報源にしていた**こと。
症状・原因・`sync_url` を触る10経路は `history_protocol.md`。

| 残す前提 | 内容 |
| :--- | :--- |
| 情報源 | **`cardUrls`（cardId → URL）をメモリに持つ。DOM は見ない。** 入力欄が生きている枠は入力欄を優先 |
| 明示的な全消し | **`clearAllSettings()` のみ** |
| 🔴 保存キー | **`sync_url_<cardId>` と `sync_url_<枠番号>` の2系統のまま。統一していない。** 触る改修では両方の寿命を揃えること |
| ⚠️ | **`resaveUrlsBasedOnOrder()` の呼び出しを減らさないこと**（並び替えと枠削除で番号キーを詰め直すため） |

---


⚪ **【仕様】枠数を減らして戻すと、前の動画が復活する**（2026-08-02 / 利用者判断で容認）

`changePlayerCount()` で枠を減らすと `compactSavedUrls()` が番号キーを詰め直すが、
その後 `resaveUrlsBasedOnOrder()` が走らないため、減らしたぶんの番号キーが `localStorage` に残る。
枠数を戻すとその枠に前の動画が復活する。

**不具合ではなく仕様として容認する。** 枠数の増減は「表示する枠の数」の操作であって
動画を捨てる意思表示ではない（捨てる入口は🧹と🗑と「全設定・保存URLをリセット」）。
利用者要望「押さない限り保持してほしい」にも沿う。

⚠️ **`compactSavedUrls()` は番号を詰め直すため、戻る枠が減らす前と同じとは限らない。**
これも容認済み（2026-08-02）。**版数を切らない。**

---

⚪ **【v2.7.5 で解消】InnerTube への POST が v2.6.0 から終始ログアウト扱いだった**（2026-08-10 発見）

`get_live_chat_replay` の POST に **`Authorization: SAPISIDHASH …` が付いていない。**
`credentials:'include'` だけでは足りない（`responseContext.loggedOut: true`）。

🔴 **公開アーカイブでは件数が変わらないため、v2.6.0 から今日まで表に出なかった。**
メンバー限定アーカイブでだけ **2,465バイト・`actions` キー無し**の応答（「このライブ ストリームでは
チャットは無効です。」）が返り、**理由を持たないまま0件で完走扱い**になっていた。

直し方と確定値は **`/get-chat-feature-spec` 1-3-2節**。
⚠️ 🔴 **版数照合はバッジを橙にするだけで、取得は止めない**（2026-08-15 実測）。
**版数が混在していてもチャット取得そのものは動く。** 混在に気づかず5〜6分の測定を丸ごと無駄にした事故がある
（`/get-debug-suite` の設置ガードで防ぐ）。

⚪ **v2.7.5 で解消。** `AoaL9zbPAkA` が **8,522件・完走**（179req / 28.5秒）。
**非ログインでも公開アーカイブは 356件のまま**で退行していない。
**この記録は消さないこと**（「症状が出ない不具合」の実例として価値がある）。

---

⚪ **【v2.7.4 で解消】`new YT.Player` に `onError` が登録されていない**

v2.7.3 まで、両経路（新規ロード・セッション復元）とも `events` は `onReady` のみだった。
**メンバー限定・削除済み・埋め込み禁止の動画を投入しても、枠が黙って壊れるだけだった。**
v2.7.4 で **`onError` と `onStateChange` を両経路に登録**した。仕組みは **`/get-ui-spec` 2節**。
**この記録は消さないこと**（片方の経路を忘れる再発が起きうる）。

---

🔴 **`onError = 150` から理由を断定できない。分岐条件にしてはいけない**

| 実測 | 内容 |
| :--- | :--- |
| **再生できる場合にも 150 が出る** | 保護オフのメンバー限定で、150 の**約6.2秒後**に `playing` へ遷移（2026-08-05 / 5-A3） |
| **存在しない動画IDでも 150 が返る** | `aaaaaaaaaaa` で 150（2026-08-07 / v2.7.4 検証） |
| メタデータ（`title` / `duration`） | **取れる回と取れない回があり方向も一定しない。判定にもタイトル表示にも使えない** |

🔴 **判別材料は `onStateChange` の遷移である。** ただし **`3`(buffering) は失敗時にも来る。**

| 条件（`AoaL9zbPAkA` / Floorp / GitHub Pages / 2026-08-07） | 状態遷移 | 10秒後 |
| :--- | :--- | :--- |
| 保護**オン**（再生できない） | **`[3,-1]`** | `-1` |
| 保護**オフ**（再生できる） | **`[3,1]`** | `1` |

🔴 **成功シグナルは `1`(playing) だけにすること。** `3` を成功に数えた実装では**通知が一度も出なかった**。

---

🔴 **`http://` 配信ではメンバー限定コンテンツが必ず失敗する**（2026-08-07）

`__Secure-3PSID` は **`SameSite=None; Secure`** で、**安全でないトップレベルコンテキストの
cross-site iframe へは送られない。** `http://127.0.0.1:8080/` では盾をオフにしても再生できない。

🔴 **メンバー限定の検証は GitHub Pages（HTTPS）でのみ行うこと。**
5-A シリーズの「サイト単位で保護オフ」は**必要条件であって十分条件ではない。**

---

⚪ **【v2.7.4 で対処】`onReady` は複数回発火しうる**

| 実測 | 内容 |
| :--- | :--- |
| 5-A2（Firefox / 公開動画） | `onReady` が 774ms と 1146ms の**2回** |
| 5-A5（Floorp / メンバー限定） | `onReady` **2回** ＋ `onError = 150` も**2回** |

**発火そのものは今も起きる。** v2.7.4 で両経路を `playerReadyDone[cardId]` により冪等化した（`/get-ui-spec` 2-9節）。
冪等化しないと、復元経路では**保存位置への `seekTo` が2回走る。**

---

🔴 **【未解決・押さえ込み中】`body{overflow:hidden}` の画面は、文書がスクロールすると復帰できない**（2026-08-07）

| 項目 | 内容 |
| :--- | :--- |
| 症状 | **トップバーが画面外へ引っ込み、メニューが押せなくなる**。再生が始まった瞬間に発生 |
| 🔴 決め手 | **通常の再読み込みでは直らず `Ctrl + Shift + R` でのみ直る**（Firefox は通常の再読み込みでスクロール位置を復元するため） |
| 原因（推定） | 再生開始時にプレイヤーの iframe がフォーカスを取り、ブラウザが文書をスクロールさせる。`body { overflow: hidden; height: 100vh }` なので**スクロールバーが無く手では戻せない** |
| 再現条件 | `debug_suite` 経由では再現。**手動で読み込んで手動で▶を押すと再現しなかった** |
| v2.7.4 との関係 | **無関係。元からあった脆さ** |
| 対処 | `scroll` / `focusin` / `resize` を見張り、文書がスクロールしたら 0 へ戻す。回数を `viewportScrollFixCount` に数える |
| 🔴 残る問題 | **押さえ込んでいるだけで原因は未特定。** 検証中に `viewportScrollFixCount = 1` を記録している。**回数が増え続けるようなら調査すること** |

---


⚠️ **【実装上の性質】`closeChatTab()` は `ev:'idle'` でしか呼ばれない**（2026-08-15 確認）

`idle` は取得エンジンの **`jobs.size === 0`** でのみ発火する。
🔴 **終わらないジョブ（ライブのポーリング）があるとタブは維持される。**
v2.8.0 は**この性質に依存し、コードを足していない**（指示書は条件追加を求めていたが不要だった）。
⚠️ **この性質を壊す改修をすると、ライブ取得中にタブが閉じるようになる。**

---

⚠️ **【A側UIの罠】`max-height` は既定の `content-box` では padding と border の外側に乗る**（2026-08-03）

`max-height: 70vh` を指定しても `padding 12px×2 + border 1px×2 = 26px` がその外側に加算され、
実測 429px（= 403 + 26）になった。**パネル系を作るときは `box-sizing: border-box` を明示すること。**
**ブラウザに描かせるまで分からない類の抜けで、机上のレビューでは出ない。**

🔴 **トップバーにメニューを増やすときは `/get-ui-spec` 1節の確定値に従うこと**
（幅420px / `box-sizing: border-box` / `z-index` 120 / アンカーは `<span>` 側に持たせる /
`.top-bar` に `position: relative` を足さない / 排他制御は `closeTopMenus()` へ集約する）。

---

🔴 **【最重要】アドオンのコンテンツスクリプトが注入されない**

Firefox の MV3 は `host_permissions` が**オプトイン**。サイトごとにユーザーの許可が必要で、
アドオンの再読み込みやバージョン更新の後に許可が外れることがある。

**症状**: 「➕送信ボタンが出ない」「アドオンから応答がありません」

**切り分け手順（必ずこの順で行う）**
1. **対象ページのコンソールに起動ログが出ているか確認する**
   - YouTubeページ → `【アドオン】content_youtube_scrape.js ボタン監視スキャンを開始します。`
   - コントローラーページ → `【アドオン】content_controller.js が正常に読み込まれました。`
   - **1行も出ていなければコードの問題ではない。** 注入されていないだけなので、コードを疑わない
2. `about:debugging` でアドオンが読み込まれているか、版数が正しいか確認
3. 対象タブでツールバーの拡張機能アイコン → **このサイトでの実行を許可**
4. ページを再読み込みして 1. のログを再確認
5. **ログが出るのにボタンが無い場合に限り**、`DEBUG=true` の内訳ログ（6-8節）で調査する

⚠️ **権限の事前判定で処理を止めてはいけない。** `permissions.contains` に渡すパターンは
manifest から引くこと（手書きすると `*://` と `https://` の取り違えで正常な環境を弾く）。
**注入の成否だけが権威。**

🔴 **【最重要】MV3のバックグラウンドは30秒アイドルで終了する**

MV3 の `background.scripts` は**イベントページ**であり、無活動が続くと終了する。

**症状**: `Error: Could not establish connection. Receiving end does not exist.`
起動直後は動くのに、**しばらく操作していると急に通信できなくなる**ため原因を誤認しやすい。

**設計上の帰結**
- **数十秒〜数分かかる処理をバックグラウンドに置いてはいけない。**
  9本のチャット取得は並列3で約3.5分かかるため、これを直撃する
- 取得ループは**注入先のタブ側**（MAIN world）に置く。タブはアイドル終了しない
- **バックグラウンドは中継に徹する。** メッセージが流れ続ける限り生存が維持される
  （実測で4,252回の中継を脱落なく完走）
- 拡張機能ページ（`browser.runtime.getURL()` で開いたタブ）は `browser.scripting` /
  `browser.tabs` / `browser.permissions` を直接呼べる。**バックグラウンドを経由する必要はない**
- ⚠️ **短時間で返る処理は問題を隠す。** v2.5.x の C側経路が無事だったのは数秒で返っていたため

🔴 **【最重要】`playing` イベントでシーク完了を判定してはいけない**

`currentTime` への代入によるシークは**非同期**に進む。代入直後に `play()` を呼ぶと、
**まだ落ちていない古い `readyState`** を見て `playing` が即座に発火し、
シーク未完了のまま「完了」と誤判定する。

**症状**: 計測すると常に 0〜1ms。一見「速くて良好」に見えるため気づきにくい。
**正しい判定**: `seeked` イベント **かつ** `readyState >= 3` の両方。
差分が微小でシークが発生しない場合は `seeked` が飛ばないため、ポーリング併用で取りこぼしを防ぐ。

🔴 **プロセス間メッセージは fetch より重い**

`runtime.sendMessage` はプロセスをまたぐため構造化複製が走る。
**1メッセージあたり約120ms**（ペイロード約3KB）。fetch 自体が約100msなので**中継の方が重い。**
束ねなしで送ると全体が **×2.14** に膨れる（7-2節の束ねで実質消える）。

**細かいメッセージを大量に送る設計は避けること。**

⚠️ **並列3で測ると回線が律速（約22 req/秒）して中継コストが隠れる。**
この種の計測は必ず**逐次**で行う。

🔴 **隠して保持した取得タブでは、アドオンを更新しても旧エンジンが動き続ける**

`chat_fetcher_main.js` は `window.__syncChatEngine` で冪等化しているため、
新しいファイルを `executeScript` しても「既にある」と判断されて**差し替わらない**。
v2.6.1 で取得タブの既定が「隠したまま保持」になったので、これは常態化する。

**症状**: 修正したはずの挙動が直らない。タブを手で閉じると直る（＝最悪の形で気づく）。

**対処**: `chrome.runtime.onInstalled` で取得タブを閉じ、`storage.local` の tabId を捨てる。
次の要求で作り直される。**版数を突き合わせて差し替える設計は経路が増えるので採らない。**

⚪ **診断値は v2.6.4 で解消済み。** `__syncChatEngine.version` は注入時に受け取った
リリース版数になった（0-6節）。**タブを捨てる対処そのものは現行の仕様として維持している。**

🔴 **中継の各段は「素通し」ではない**

チャットの中継は4ホップあり、**途中の3ファイルがそれぞれ落とす条件を持っている。**
**エンジンが `post()` しているのに届かないときは、まずこの3つを順に疑う。**

| ファイル | 落とすもの | 落としたときの痕跡 |
| :--- | :--- | :--- |
| `content_yt_chat.js`（MAIN→背景） | `DROP_EV = ['config']` | 意図した除外なので警告なし。**一覧をコメントで併記** |
| `content_yt_chat.js`（背景→MAIN） | `PASS_CMD = ['CHAT_ENQUEUE','CHAT_CANCEL','CHAT_CONFIG']` | `CHAT_` 接頭辞のものだけ `console.warn` |
| `background.js` | 消費する `ev` は `idle` / `ready` の2つだけ | ログが出る（コメントで明示） |
| `content_controller.js` | `CHAT_STREAM_STATE` に無い `ev` | **必ず `console.warn`** |

⚠️ **v2.6.5 で解消したのは「気づけない」ことだけで、落ちる仕組みは残っている。**
`DROP_EV` へ足せば今も無言で消える。**新しい `ev` やフィールドを足すときは、
中継3ファイルすべてに通す作業が必要**と考えること。
同じ構造の既知バグとして、`background.js` と `content_controller.js` の
フィールド欠落（4節 `relativeSeekReport` の `diff`）がある。

⚠️ **`content_yt_chat.js` の警告は接頭辞で絞ること。** 同じ YouTube タブには
`YOUTUBE_ADD_RESULT` など他機能のメッセージも届く。絞らないと無関係な警告で埋まる。

**警告が出る場所を間違えないこと**（実測 2026-07-29）:

| 警告 | 出るコンソール |
| :--- | :--- |
| `content_controller.js` の未知 `ev` | **コントローラーのタブ**（`F12`） |
| `content_yt_chat.js` の未知命令 | **取得タブ（隠されている）**。直接開けない |

取得タブ側の警告を確認する手順（`about:debugging` → 「調査」で実行 / 実測で成功）:

```js
// ISOLATED world（world 省略）へ注入して console.warn を横取りする。MAIN では効かない。
browser.storage.local.get('chatTabId').then(st => browser.scripting.executeScript({
  target: { tabId: st.chatTabId },
  func: () => {                       // window.__syncChatRelay === true なら同じ世界
    window.__warnLog = []; const o = console.warn;
    console.warn = function () { window.__warnLog.push([].join.call(arguments, ' ')); o.apply(console, arguments); };
    return window.__syncChatRelay === true;
  }
}));
```

🔴 **IndexedDB のトランザクションは非同期処理を待つと閉じる**

圧縮・伸長は必ずトランザクションの外で行う。完了は `tx.oncomplete` で見る
（`put` の `onsuccess` はコミット前に発火する）。詳細は `/get-chat-feature-spec` 4節。

🟡 **取得タブの管理に関する制約（v2.6.1 以降）**

- 取得タブの ID は **`storage.local`** に置く。`storage.session` はアドオン再読み込みで消え、
  そのたびにタブが1枚増える。`runtime.onStartup` で捨てること
- **タブの確保は直列化する。** 9枠一括で `startChatStream` が9本同時に走ると、
  全部が「タブが無い」と判断してタブを9枚作る
- 🔴 **「隠されている／ピン留めされている」だけを再利用の条件にしてはいけない ★v2.8.4**
  （下の罠を参照。**v2.8.2 以前はこの作りで、隠せない環境でタブが無限に増えた**）
- **ピン留めしたタブは隠せない**ので `pinned:false` で作る。隠すのは `tabs.create` の**直後**
  （読み込み完了を待つと数秒だけ見えてしまう）
- **隠したタブはブラウザ再起動で復元される。** `runtime.onStartup` で
  1枚だけ残して他を閉じないと、再起動のたびに増える
- タブを閉じてよいかの最終判断は **background の保存値**で行う
  （タブ内のエンジンが古い設定を持ったままになりうるため）

🔴 **【罠】タブを隠せない環境では、取得のたびに YouTube のタブが1枚ずつ増え続ける ★v2.8.4 で修正**

**発症条件**: `tabs.hide()` が効かない環境。
`isUsableChatTab()` が「hidden でも pinned でもない」を理由に**自分で作って覚えているタブを拒否**し、
毎回タブを作り直す。**古いタブは誰も閉じないので上限が無い。**
⚠️ 目印 `?syncviewer=chat` は **YouTube が読み込み時にURLから消す**ので `findMarkedWorkerTab()` も効かない。

**対処（v2.8.4）**:

| # | 対処 |
| :-: | :--- |
| 1 | `chatTabOwnId` に**自分で作ったタブのID**を記録し、**隠せていなくても再利用する** |
| 2 | 作り直す前に**前の自分のタブを閉じる**（増加を1枚で頭打ちにする） |
| 3 | 隠せなかったときは**原因を名指しした `console.warn`** を出す |

⚠️ **タブIDはブラウザ再起動で振り直される。** `onStartup` / `onInstalled` / `onRemoved` で
所有の記録を必ず捨てる／張り直すこと。
🔴 **利用者が自分で開いた YouTube タブを乗っ取らないよう、「自分で作った」と記録した ID のときだけ
見えているタブを許すこと。** 見えているタブ全般を許してはいけない。

🔴 **Floorp `12.17.1@154.0.2` では `about:addons` に「タブを隠す」に相当する権限の項目が
見当たらなかった**（2026-09-05 実測）。**隠せない環境が実在する前提でコードを書くこと。**
⚠️ **v2.8.2 以前から潜在していた。** Floorp が `12.16.4@153.0` → `12.17.1@154.0.2` へ更新されて
顕在化した。実測では修正後 **YouTube のタブは1枚で頭打ち**（読み込み10回以上でも増えず）。
⚠️ **その1枚は普通のタブとして見えている＝隠せてはいない。** 実害はタブが1枚見えることだけ。

🟡 **MV3バックグラウンドの `console.log` はブラウザーコンソールに出ない**

`Ctrl + Shift + J` には出ない。`about:debugging` → 対象アドオンの **「調査」ボタン**から
開く開発ツールのコンソールに出る。
**検証ツールは結果を画面に描画する作りにする方が確実。**

⚠️ 「調査」を開いている間はバックグラウンドがアイドル終了しない。
終了まわりの検証は必ず調査ツールを閉じて行うこと。

🟡 **ファイルごとに改行コードが違う（重要）**

| ファイル | 改行 |
| :--- | :--- |
| `controller.html` | **LF** |
| アドオンの `.js` / `.json` | **CRLF** |

ツールで書き換えるとき、**元の改行コードを保つこと**。
動作に影響しない場合でも、差分が全行変更になり調査の妨げになる。

🟡 **Firefox は `allow="autoplay"` を無視する**

コンソールに `Feature Policy: Skipping unsupported feature name "autoplay"` が出る。
Firefox は Permissions Policy の `autoplay` ディレクティブを実装していないため、
**クロスオリジンiframeへ属性で自動再生権限を渡せない。**

代わりに**トップレベルページのサイト権限**で決まる。
設定 → プライバシーとセキュリティ → 許可設定 → 自動再生 →
`https://syanao-coder.github.io` を「音声と動画を許可」。
自動再生関連を検証する前に必ずこれを確認すること。

🟡 **バックグラウンドタブの `setTimeout` はクランプされる**

Firefox は `dom.min_background_timeout_value`（既定1000ms）で背面タブのタイマー下限を丸める。

→ 「絶対時刻を送って各所が `setTimeout` で自走する」方式は**採用不可**。
発火はフォアグラウンド確定のA側（コントローラータブ）で完結させること。
`performance.now()` ポーリングに置き換えても同じクランプを受けるため回避できない。

**ただしメッセージ配送も fetch も間引かれない。** `runtime.sendMessage` / `tabs.sendMessage` は
イベント駆動でタイマー抑制の対象外（実測で背面タブの往復 0〜7ms と前面より速い）。
fetch も同様で、背面タブで16分間走らせても最大チャンク間隔は1,055msにとどまった。
**取得ループに `setTimeout` を混ぜない限り間引かれない。**

🟡 **対応配信サイトは実質2つのみ**

`manifest.json` の注入対象が dアニメストア と Amazon のみ。Netflix等はデッドコード。
拡張する場合は `host_permissions` と `content_scripts.matches` の**両方**に追記が必要。

🟡 **manifestはFirefox専用**

`background.scripts` 形式のためFirefox専用（Chromeは `service_worker` が必要）。
**`world:'MAIN'` は Firefox 128以降**（実測環境は 153。manifest の `strict_min_version` は 140）。

⚪ **修正済みの不具合は `history_protocol.md` を見ること**（v2.3.0 の3件）。

---

## 9. テスト・検証の進め方

### 9-1. 本番環境に組み込む前に単体で検証する

いきなりコードへ統合せず、**切り分け可能な最小単位でテストする。**
2026-07-26 の取得方式検証は、**別IDの独立したテストアドオン**で全段階を通した。
本番コードに一切触れずに確認でき、現行リリースを壊すリスクがない。

段階の切り方の原則: **アドオン不要な範囲 → タブ1枚 → 注入 → 複数本 → 中継 → 定数の掃引**。
外側から1つずつ条件を足していくと、どこで壊れたかが必ず1手で分かる。

### 9-2. テスト手順書の作り方

**→ `/get-dev-workflow` 2節を参照。** 依頼のたびに新しく作ること、項目ごとに自己完結させること、
画面に出る文字列を略号でなく全文で載せることが規約になっている。

### 9-3. 計測スクリプトの「1周目」を信用しない

ループの1周目だけが極端に速い値を返す現象に、検証中**3回かかった**。
原因は1周目だけ前提条件が揃っていないこと。

- ループの前に**捨て打ち（ウォームアップ）を1回入れる**か、1周目を集計から除外する
- 集計の「幅（最大−最小）」が異常に大きいときは、**ばらつきではなく条件混在を疑う**
- 性質の違う測定を1つの集計に混ぜない

### 9-4. 「決定的なテスト」を宣言するときは慎重に

過去、iframe方式の検証で「これが決定的」と3回宣言し3回とも外した。
前提条件（実行コンテキスト、オリジン、リクエスト形式）が揃っているかを先に確認すること。

**同じ理由で、v2.6.0 で C側を即撤去しなかった。** 全段階の検証を通過しても、
実運用は検証環境より過酷なのが常なので退路を残した。撤去は v2.6.2。

### 9-5. 実測は設計案をよく否定する

**5つの版で、事前想定が合計16項目ひっくり返っている**（v2.4.3 で4件 / 取得方式検証で6件 /
段階1-F で3件 / 段階3-A で1件 / v2.7.0 で2件）。**性能・比率に関する直感は当てにならない。**

代表例:

| 事前の想定 | 実測 |
| :--- | :--- |
| 一括再生でズレる | 最大12ms。**問題は再生ではなくシークだった** |
| ローカル動画は速いので犯人ではない | **唯一の重大なばらつき源**（最大2000ms） |
| アドオンだけでは原理的に不可能 | **全段階クリア。yt-dlpより速い** |
| 並列度を上げれば速くなる | **9でも1.35倍。個別は逆に遅くなる** |
| 束ねは大きいほど良い | **100は逆に遅い。** 20で床に到達 |
| 圧縮はCPUを食うので遅い | **gzipが最速かつ最小**（v2.6.3 / 段階3-A） |
| CSSアニメに任せれば rAF より軽い | **9枠では rAF が36%速い**（v2.7.0 / `/get-danmaku-spec` 1-2節） |
| 密度6.7件/秒なら間引きが必須 | **画面サイズ次第。実測では要間引き0%**（v2.7.0） |

🔴 **条件を1つしか置かずに測ると、差が出ないまま結論を出してしまう。**
v2.7.0 の描画方式は**1枠では3方式とも頭打ちで完全に同値**、9枠で初めて36%の差が出た。
**負荷が効く軸（枠数・件数・並列度）は必ず2水準以上で測ること。**

**設計を書く前に測ること。** 詳細な実測表は `history_protocol.md` / `history_chat.md`。

### 9-6. 検証ツールは結果を画面に出す

コンソール出力に頼ると、見る場所を間違えただけで1ラウンド無駄になる（8節🟡）。
判定・数値・全文コピーボタンを持つ簡単なHTMLパネルを用意する方が結果的に速い。

### 9-7. 計測ツール自身のバグを疑う

**見分け方は「規則性があるかどうか」。** 乱れではなく規則があるなら、それは伝送の問題ではない。
詳細は `/get-chat-feature-spec` 9-6節。

---

## 10. 再生同期の実測仕様 ★v2.4.3

**プロトコルへの追加メッセージはない。** 改修は `controller.html` のみで完結する。

### 10-1. 実測値（2026-07-25 / Firefox / GitHub Pages / 1枠での単独測定）

| 経路 | 一括停止→再生 | シーク後の再生開始 | 初回再生（COLD） |
| :--- | ---: | ---: | ---: |
| ローカル動画 | 0〜2ms | **シーク自体に最大2000ms** | — |
| YouTube | 10〜12ms | **295ms**（幅4ms・固定） | 432〜618ms（幅186ms） |
| 外部動画（dアニメ） | 0〜1ms | 約1ms | — |

A→B→A の往復遅延: 前面タブ 3〜18ms / 背面タブ 0〜7ms。

### 10-2. 結論：問題は「再生」ではなく「シーク」だった

一括停止→一括再生の3経路の最大差は **12ms**（60fpsで1フレーム未満）。**対策不要。**
真因は `applySeekToAll()` が3経路へシークを投げっぱなしにして即座に戻っていたこと。

### 10-3. ローカル動画が遅い理由 ─ キーフレーム間隔

検証素材（106分）のキーフレーム間隔が **30秒**。30の倍数以外へ飛ぶと直前のキーフレームからの
デコードが必要になる。

| 目標位置 | 45s | 60s | 75s | 90s | 105s |
| :--- | ---: | ---: | ---: | ---: | ---: |
| シーク所要 | 752ms | 70ms | 1129ms | 58ms | 962ms |

75s の反復は 872 / 846 / 848ms で再現性あり。`buf待ち 0ms` / `readyState 4` であることから、
**I/Oでも先読み不足でもなくデコード時間**。根治には再エンコードが必要。

```
ffmpeg -i 入力.mp4 -c:v libx264 -preset fast -crf 20 -g 60 -keyint_min 60 -sc_threshold 0 -c:a copy 出力.mp4
```

`-g 60` は30fps時の2秒相当。**`-c:v copy` では変わらない**（映像の再エンコードが必須）。

### 10-4. 採用した設計（`applySeekToAll()`）

```
① 再生中なら全経路を停止（isPlayingRequest は落とさない＝ボタンは「一括停止」のまま）
② ローカル動画の待機を「シーク発行より先に」仕掛ける（後から登録すると seeked を取り逃す）
③ 3経路へシークを発行
④ 全ローカル動画の 'seeked' + readyState>=3 を待つ（上限3000ms）
⑤ 揃ったら経路別オフセットで再開
     t=0ms   … YouTube へ playVideo()
     t=290ms … 外部動画へ play を送信
     t=295ms … ローカル動画へ play()
```

**設計原則: 観測できないものを無理に待たず、観測できるものだけ待つ。**

| 仕掛け | 目的 |
| :--- | :--- |
| 上限3000msで強行再開 | 待ち続ける実装は、シーク失敗時に**永久に再生が始まらない**（沈黙不具合） |
| `seekSettleToken`（世代番号） | 待機中の再スキップで古い `Promise.all` が後から発火するのを防ぐ |
| `countdownOverlay` に「準備中…」 | 待機を停止と誤認させない |
| 停止中のシークは待たない | 次の一括再生で揃うため不要 |

⚠️ 完了判定に `playing` イベントを使ってはいけない（8節🔴）。

### 10-5. 定数

| 定数 | 値 | 根拠 |
| :--- | ---: | :--- |
| `YT_PLAY_LEAD_MS` | 295 | 実測 297/298/298/301ms（幅4ms） |
| `EXT_PLAY_LEAD_MS` | 5 | A→B 片道の実測 |
| `SEEK_SETTLE_TIMEOUT_MS` | 3000 | 安全弁 |

**環境（回線・PC）が変われば再測定して更新すること。**

### 10-6. ⛔ 撤回した設計 ─ 旧「プリバッファ方式（v2.5.0案）」

`prime` / `readyReport` / `play.startAt` 方式は、実測により**不要かつ一部は有害**と判明した
ため撤回した。**再提案しないこと。**

| 旧案 | 撤回理由（実測） |
| :--- | :--- |
| `getVideoLoadedFraction()` の閾値でYouTubeの読込率を判定 | **長尺動画では常に微小。** 106分の動画で 0.007→0.008 しか動かず閾値判定が原理的に成立しない |
| `play` に `startAt`（絶対時刻）を載せ各所が `setTimeout` で自走 | 背面タブのタイマークランプで**現状より悪化する**（8節🟡） |
| `startAt` の待機を `performance.now()` ポーリングで補正 | ポーリング自体が同じクランプを受けるため無効 |
| 配信サイトへ `prime`（ミュート先読み）を送る | 外部動画は 0〜1ms。**先読みの必要がない** |
| 目標を「誤差±200ms前後」とする | 保守的すぎた。実測で再生12ms・シーク後4ms幅を達成 |

### 10-7. YouTube の性質（再確認）

- **停止中はバッファリングしない。** シーク後に1.5秒待っても再生開始は295msから縮まらない。
  → 「待って温める」方式は無効。**定数先行が唯一の手段。**
- 読み込み完了の判定は `getVideoLoadedFraction()` ではなく
  **`onStateChange` の `PLAYING(1)` 到達**。
- `loadSingleYT()` には `onStateChange` ハンドラが**未登録**。COLD対策を実装する際は追加が必要。

### 10-8. COLD再生の残課題（→ 未定の「リアルタイム同時視聴」で対応）

初回再生（COLD）の 432〜618ms・幅186ms は未対応。9枠同時では帯域競合でさらに広がる。

対処案: プリロール方式（無音で一瞬走らせ `PLAYING(1)` 到達を確認 → `seekTo` で頭出しを戻す）
＋点呼で全枠を揃える。**`tabKey` 付きの点呼メッセージ追加が必要＝プロトコル変更。**

⚠️ 点呼を実装する際は、`background.js` と `content_controller.js` の**両方**に
新フィールドの転送を明示追加すること（7-4節）。

**「リアルタイム同時視聴」（未定・11節）に統合する。**（2026-10-03: 版数は v2.9.0 から外した） ライブは巻き戻しもシークもできないため、
ズレを直す手段が初回再生の同期しかなく、点呼方式がそのままライブ用の頭出し合わせに使えるため。

---

## 11. ロードマップ

**完了したVerは 0-3節（版数履歴）を見ること。** ここは未着手のものだけを持つ。
🔴 **完了した行はここから消すこと。** 残すと「まだやっていない」と読まれる。

| 版数 | 内容 | 主な対象 | ライブ素材 |
| :--- | :--- | :--- | :--: |
| **未定** | リアルタイム同時視聴対応 + **COLD再生の同期**（点呼メッセージ追加＝プロトコル変更） | 全般 | ─ |

⚪ **v2.11.0 の注記（ライブの出口3つ）は v2.11.0 / v2.11.1 で解消した。** 経緯と実測は `/get-chat-feature-spec` 1-6-7節。

#### ⚪ 取り下げた要望（再提案を止めるための記録）

| 要望 | なぜ取り下げたか |
| :--- | :--- |
| **6枠なら縦3×2 / 横2×3、8枠なら縦4×2 / 横2×4 を選べるようにしたい**（2026-09-06） | 🔴 **既存の「グリッド列数 (レイアウト)」設定で実現できる**（列数2 → 6枠が3行2列 / 列数3 → 2行3列 / 8枠は列数2で4行2列・列数4で2行4列）。利用者が設定の存在を失念していただけで、**動作を確認のうえ取り下げ**。**機能を作らないこと** |

⚠️ **開発基盤（`debug_suite.js`）の更新と本体機能の実装を同じ版に混ぜないこと。**
不合格が出たときに「本体か基盤か」の切り分けが増える。
なお**テストの追加は `debug_suite.js` だけの更新で済むので、本体の版数を切らない**（v2.7.3 で決定）。

🔴 **表へ行を足すときは、表の外に段落を挟まないこと。** 挟むなら小見出しで区切る
（2026-08-07、表の途中に段落を差し込んで `v2.9.0` の行が表から切り離され、**2版にわたって描画されなかった**）。

### メンバー限定コンテンツの前提（5-A シリーズの結論 / 2026-08-04〜07）

🔴 **2026-12-30 更新: 埋め込みではメン限を再生できなくなった**（YouTube のサーバーが埋め込みのページで `UNPLAYABLE` を返す。ログインは届いている ─ スパイク M1）。**v2.22.0 から、埋め込みが断った枠は YouTube の視聴ページで開く**（4-3節）。下の②（盾オフ）はログインを枠へ届けるために今も要る。①（HTTPS）は埋め込みの前提で、視聴ページの枠は http の 127.0.0.1 でも再生できた（8節）。以下は 2026-08 の記録。

🔴 **前提条件は2つある。**
**① HTTPS 配信であること**（`http://127.0.0.1:8080/` では必ず失敗する ─ 8節）。
**② `syanao-coder.github.io` に対して強化型トラッキング防止をサイト単位でオフにすること**
（ブラウザ全体には影響しない。`about:preferences` の変更は不要）。

⚠️ **この設定は A側から検出できない**（`Sec-Fetch-Storage-Access` はブラウザが付ける要求ヘッダーで JS からは読めない）。
**「再生が始まらなかったときに表示を出す」形にせざるを得ない。**

⚪ **ブラウザ差は無かった**（Floorp でも再生できる / 2026-08-07 実測）。
5-A5 の「Floorp では再生できない」は**誤り**だった。
⚠️ **`spike_5a.html` で再生できなかった理由は未解明。** 残る候補は
**3つのプレイヤー（うち1つは `youtube-nocookie`）を同時に埋め込むこと**。
🔴 **5-A6 は中止した。理由は「実用上不要」であって「解明した」ではない。**
⚠️ **利用者向けの案内で特定のブラウザ名を断定しないこと**（`/get-ui-spec` 2-7節）。

### 🔴 持ち越し

| # | 内容 |
| :-: | :--- |
| 1 | 🔴 **`CHAT_DISABLED`（`liveChatRenderer` 到達後）の B側判定が未検証。** 実素材が未確保で、**人工再現も成立しないことが確定した**（`/get-chat-feature-spec` 9-8節）。**v2.6.4 から4バージョン目。実素材を見つけ次第 9-8節へ登録すること** |
| 2 | **N1（ライブの同時ポーリングの負荷）が未実施**（2026-08-15）。上限を設けるかは測ってから決める方針のまま。v2.11.0 でも測れなかった（ライブ素材の都合）。**ライブ素材のある版で測る** |
| 3 | ⚪ **配信終了時の挙動は v2.11.0 の実機で分かった**: 配信が終わっても `get_live_chat` は普通の応答を返し続け、出口に来るのはずっと後（`noLc` 1回で `ENDED`）。→ v2.11.1 で2分ごとの確認を入れた。🔴 **v2.11.1 の実機確認は持ち越し10** |
| 4 | ⭐ **ライブ配信での解放の実測が未了**（2026-09-05）。v2.8.3 は**ライブ素材を使っていない。** 「配信中は取得が終わらないので、中止しないと解放できない」は**設計上の帰結として実装したが実測していない。** v2.11.0 でも未実施。**ライブ素材のある版で `D-G3` 相当をライブで1本測ること** |
| 5 | ⚪ **完了（2026-12-20・v2.20.1・Linux 版 Floorp）**: `D-C10`（非ログインでの取得）7/7・`D-C11`（重いアーカイブ）6/6（52,031件・178秒）。記録 `report_real_env.md` |
| 6 | ⚠️ **`sync_url_` のキー体系が2系統に分かれている**（2026-09-07 / 実害は未確認）。`loadSingleYT()` は **`sync_url_<cardId>`**（例 `sync_url_card_17`）へ、`resaveUrlsBasedOnOrder()` は **`sync_url_<index>`（1..N）**へ書き、**両者は同期されない。** URLを読み込んだだけでは連番キーが空のまま。🔴 **v2.8.5 の指示書はこれを取り違えており、`D-Y4` が「空欄どうしの比較」で自明に成立しかけた**（着手前照会で発覚）。**保存URLに触る版では必ず確認すること**。★2026-10-30: 再読み込みで復元に使うのは `<index>` の方。枠ごとの設定（音量・高音を抑える）は v2.18.1 からこちらに揃えた（v2.18.0 まで枠 ID で、読み直すと別の枠へ移った ─ 鉄則 #56）。★2026-12-22: **実害が見つかった** ─ `loadSession()`（マイリストの読み込み）が `<cardId>` にしか書かず、何もせず開き直すと読み込む前の枠に戻った。v2.20.3 で `loadSession()` の終わりに `resaveUrlsBasedOnOrder()` を足した（`D-B7`）。2系統のキーそのものは残っている（`<cardId>` は読み直しでは使われない） |
| 7 | ⚠️ **9枠のピン前の行トラック 299px の説明がつかない**（2026-09-07）。1fr 相当 293.33px を 5.67px 上回るが、**同じ3列3行・同じカード幅 524px の「6枠＋ピン」は 293.33px ちょうど**で矛盾する。🔴 **切り分けられなかったので「9枠はピン無しでも崩れる」とは主張しない。** スパイク 7-A で測り直すこと |
| 8 | ⚠️ **矩形の収束が同一構成・同一実行内で 100ms 対 2012ms と20倍ぶれる**（2026-09-16 / v2.8.7）。原因は未特定。`LAYOUT_SETTLE_MS` は 3000 なので時間切れではなく実際に2秒動き続けている。2026-10-02 の再測では出なかった。**版数を切らないスパイク向き** |
| 9 | ⚠️ **6枠・自動以外の構成で、ピン枠の隅の自動判定が無い**（2026-09-16 / v2.8.7）。`D-Y11` / `D-Y12` は 6枠・自動（3×3）のみ。手動2列・1列・3枠で「選べる隅が2つになる」ことは**目視のみ**。`D-Y11` に構成を足すかは未定 |
| 10 | ⚪ **解消（2026-10-24）。** v2.11.1 の配信終了の検知を v2.12.3 の測定で実機確認（30分以上止まらず・配信終了から約2分で `ENDED`）。止まったときの見出しの文言は v2.13.0 の R6 で「途切れました」（`STALLED`）を見た |
| 11 | **v2.11.2 の専用測定なし**（マイリストの再生位置・ミキサーのチャンネル名）。本物の YouTube で `getVideoData().author` がチャンネル名を返すかは**実機で確かめていない**（headless の偽プレイヤーのみ） |
| 12 | **音量メーターの 9枠での負荷**が未測定（v2.12.0 の R5 は「測れなかった」）。描画を触る版で一緒に測る（カクつきの主因はハードウェアアクセラレーションの無効と分かった ─ スパイク S1） |
| 13 | 🔴 **v2.13.0 の R6 で、ライブの取得が開始約3分で止まった**（2026-10-24・`xNpukUTVbBE`・polls 17・心拍 1,851秒前・`STALLED`）。利用者は他のタブを見ていて画面がオフになった（スリープ・ロックなし）。v2.12.3 の R6 は30分以上止まらなかった。取得タブの停止・中継の切断・エンジンの例外を A側から区別できない（`chatError` も未記録）。v2.13.1 の自動の取り直しで症状は覆うが、原因は残る。⚠️ v2.13.2 の測定（20分・`XRjTrCScZ7E`）では自然な途切れが起きず、**自動の取り直しが自然な途切れから戻すかは未確認**（見出しに「・再接続N回」が付けば効いた証拠） |
| 14 | **視聴者数の予備経路（watch HTML）が実機で未確認**（v2.13.0 は経路1 `updated_metadata` で取れた）。視聴者数が非公開の配信・メンバー限定配信での動きも未確認 |
| 15 | **Google ドライブ同期の未確認点**（v2.14.0〜v2.14.1）: OAuth 同意画面の公開ステータス「テスト」での許可の持ち時間（数日後に窓なしで取り直せるか）・2つの環境の同時書き込み（あとが勝つ設計）。`D-W7` は R1 の再読み込みでトークンが消えるとログインし直すまで判定不能（v2.14.1 の R2 で起きた）→ 次に 🎯 に入れるときは PC 不成立の文言に「📂 を開いてから」を添える |
| 16 | **ライブへの投稿の未確認点**（v2.16.0〜v2.17.0）: ログイン直後の送信（`/live_chat` の HTML の `ytcfg` を使う経路・v2.17.0 は準備まで確認）／タブへ戻ったときの自動のやり直しが `focus` と `visibilitychange` のどちらで効いたか（v2.17.0 の目視は「OK」のみ）／ 投稿できない配信（メンバー限定・登録者限定・低速モード）の実機の文言と送信時のエラーの形／チャンネルを作ったあと 🔄 で使えるようになるか（v2.20.2）／4xx で `params` を取り直して送り直す経路・打ち切りの経路（headless の偽物のみ）／`params` の有効期限／9枠で複数のライブに投稿したとき／ブランドアカウント（`X-Goog-PageId` なし）。出会ったときに記録する |
| 17 | **高音を抑える（v2.18.0）の未確認点**: 9枠すべてに入れたときの負荷／切り替えでプツッと鳴るか（用紙に回答の欄が無かった）／「少し変わる」音色の中身（境の位相の回り方か・持ち上げの打ち消しの誤差か）／`D-W10` の1回目でメーターの報告が届かなかった理由（2回目は届いた）／ローカル動画の枠（対象外） |
| 18 | **YouTube の視聴履歴（v2.19.0〜v2.19.2）の未確認点**: 取得タブが開いた直後（`ytcfg` が無い）に `/` の HTML から読む経路／ページを開いた直後に ▶ YouTube を覚えていたときの名乗り待ち／ログインしていない実機の案内（`needLogin`）／ブランドアカウント・複数アカウント（いずれも headless のみ）／9枠・薄い枠で 240px にしたときの実機の見た目（`D-Y5` / `D-Y7` は headless で合格）／v2.19.4 の自動（÷3）の実機の見た目（測定なし）・境界線のドラッグ中の横スクロールの位置（判定なし） |
| 19 | **概要欄・コメント欄（v2.20.0〜v2.20.1）の未確認点**: `D-W12` の返信の自動判定（素材の1〜2ページ目に返信が無かった・R6 の目視のみ）／コメントがオフの動画・ライブの枠（オフの案内・時刻でシークしない）／メンバー限定・ログインしていない実機／9枠で開いたときの負荷／投稿者のハート（置き場所が未確認・出していない）／v2.20.1 の並びの実機の見た目（測定なし） |
| 20 | **視聴ページの枠（v2.22.0）の未確認点**: 広告の間の動き（AdGuard で広告が出ない）／動画の終わりの 0.35秒手前で止める処理（60秒の制限）／視聴ページの枠での音量メーター・高音を抑える（点呼に答えることだけ確認）／配信中のメン限ライブ／9枠すべてを視聴ページにしたときの重さ／公開版（https）でのメン限の本番の道は④のマージのあとに測る。⚠️ `D-P6` は回線が遅いと詰め直しの途中で測って落ちる（v2.21.0 でも3本中2本 ─ 判定の待ちを詰め直しの終わりまでにするか） |

### 保留（版数を切らない）
- `relativeSeekReport` の `diff` 欠落（B側が未実装のため現時点で実害なし）
- `youtubeScrapeReport` の `activeScrapeCardId` 未設定（同上）
- 未取得範囲へのシーク挙動（実用上問題なしと判断済み）
- **枠数を減らして戻すと前の動画が復活する**（8節 / 2026-08-02 に仕様として容認）
- 「画面を横切る時間」の説明文 `（6.0秒以上はカクつきます）`（上限12秒に対し据え置き。実測に基づく値なので誤りではない / 2026-08-03）
- 「文字を縁取る」が幅420pxで折り返して独立行に見える（実害なし / 2026-08-03）
- 🔴 **`D-E1` の後始末が「ときどき」落ちる**（2026-08-15 / 3回中1回）。**v2.8.x の退行ではないことは確定**（該当経路の文字列に一切触れていない）。`resetPlayerDiagnostics()` はコードとしては正しく消す。**仮説（未検証）: 枠にプレイヤーが居るときだけ落ちる**（`onReady` の再発火など）。⚠️ **次に落ちたら、そのとき切り分けること**
- **配信開始直後のライブで取得が `error / 0秒` になった**（2026-08-15 / 開始3分半）。**再取得ボタンで成功。** 開始25分後は正常。⚠️ **ライブ素材は配信開始から10分以上たっているものを選ぶこと**
- **`liveChatPaidStickerRenderer` が整形で落ちる**（`toComment()` は `liveChatTextMessageRenderer` / `liveChatPaidMessageRenderer` しか受け取らない）。**公開・メンバー限定を問わず起きる既存挙動**（2026-08-10 発見 / v2.7.5 には含めない）
- `durationMs` 12秒での fps・CPU が未計測（**「非常識な外れ値でなければ許容する」が利用者方針** / 2026-08-03）

詳細な段階分けは `/get-chat-feature-spec` 11節を参照。

---

## 12. トップバーのメニュー構造 / 13. 再生可否の確定と枠内通知 → `/get-ui-spec` へ分離 ★2026-08-07

**どちらも A↔B の通信プロトコルではなく、A側UI（`controller.html`）の部品仕様であるため分離した**
（本スキルが 1,261行となり `/get-mgmt-guide` 4節 ─ 旧 `/get-dev-workflow` 3-7節 ─ の目安 1,200行を超えたことが直接の契機）。

| 旧 | 新 |
| :--- | :--- |
| 12節 トップバーのメニュー構造 | **`/get-ui-spec` 1節**（小見出しは 12-1 → 1-1） |
| 13節 再生可否の確定と枠内通知 | **`/get-ui-spec` 2節**（小見出しは 13-1〜13-9 → 2-1〜2-9） |

**トップバーにメニューを増やすとき、枠内に通知を出すとき、`onError` を扱うときは `/get-ui-spec` を読むこと。**
