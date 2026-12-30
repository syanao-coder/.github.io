#!/bin/bash
# ログインが要る判定のための Floorp を、利用者の画面に普通に開く（自動操作なし）。🔴 ログインは利用者が行う。終わったら窓を閉じる。
# 使い方: login.sh [画面（既定 $DISPLAY、無ければ :1）]
#   SYNC_PROFILE=profile-main login.sh … テスト用アカウントとは別のプロファイル（2026-12-30: 利用者が自分から申し出たメインアカウントでのメン限の確かめ。終わったら消す）
T=${SYNC_TOOLS:-$HOME/work/syanao-github-io-tools}
P="$T/${SYNC_PROFILE:-profile}"
[ -d "$P" ] || { cp -r "$T/profile-base" "$P" && chmod 700 "$P"; }
DISPLAY=${1:-${DISPLAY:-:1}} exec "$T/floorp/floorp/floorp" -no-remote -profile "$P" https://www.youtube.com/
