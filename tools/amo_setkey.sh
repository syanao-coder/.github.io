#!/usr/bin/env bash
# アドオンセンター（AMO）の API 鍵を鍵のファイルへ保存する（★2026-12-23 新設・利用者が1回だけ自分で実行する）
#   bash tools/amo_setkey.sh
# 入力は画面に出さない（read -s）。保存先は ~/.config/amo/credentials.env（このユーザーだけが読める 600）。
# 🔴 Claude はこのファイルの中身を表示しない・記録しない。鍵は AMO の「API 認証情報」の画面でいつでも取り消せる。
set -eu
F="${AMO_CREDENTIALS:-$HOME/.config/amo/credentials.env}"
umask 077
mkdir -p "$(dirname "$F")"
chmod 700 "$(dirname "$F")"
printf 'JWT 発行者（user:… の形）を貼り付けて Enter（画面には出ません）: '
read -rs KEY; echo
printf 'JWT 秘密鍵を貼り付けて Enter（画面には出ません）: '
read -rs SECRET; echo
KEY="$(printf '%s' "$KEY" | tr -d '[:space:]')"
# 見出しなどが一緒にコピーされても user:数字:数字 の部分だけを取る（2026-12-23 初回に見出しの文字が 21 字付いて「Unknown JWT iss」になった）
K2="$(printf '%s' "$KEY" | grep -oE 'user:[0-9]+:[0-9]+' | head -1 || true)"
[ -n "$K2" ] && KEY="$K2"
SECRET="$(printf '%s' "$SECRET" | tr -d '[:space:]')"
if [ -z "$KEY" ] || [ -z "$SECRET" ]; then echo "✗ どちらかが空でした。保存していません。"; exit 2; fi
case "$KEY" in user:*) ;; *) echo "⚠ JWT 発行者が user: で始まっていません（発行者と秘密鍵を取り違えていないか確かめてください）。";; esac
printf 'WEB_EXT_API_KEY=%s\nWEB_EXT_API_SECRET=%s\n' "$KEY" "$SECRET" > "$F"
chmod 600 "$F"
unset KEY SECRET
echo "⚪ 保存しました: $F（このユーザーだけが読めます）。Claude に「保存した」と伝えてください。"
