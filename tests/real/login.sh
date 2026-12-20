#!/bin/bash
# ログインが要る判定のための Floorp を、利用者の画面に普通に開く（自動操作なし）。🔴 ログインは利用者が行う。終わったら窓を閉じる。
# 使い方: login.sh [画面（既定 $DISPLAY、無ければ :1）]
T=${SYNC_TOOLS:-$HOME/work/syanao-github-io-tools}
[ -d "$T/profile" ] || { cp -r "$T/profile-base" "$T/profile" && chmod 700 "$T/profile"; }
DISPLAY=${1:-${DISPLAY:-:1}} exec "$T/floorp/floorp/floorp" -no-remote -profile "$T/profile" https://www.youtube.com/
