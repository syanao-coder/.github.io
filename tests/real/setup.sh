#!/bin/bash
# 実機テストの道具をリポジトリの外（既定 ~/work/syanao-github-io-tools）に入れる。sudo 不要・入れ済みのものは飛ばす。
# 版を上げるときは URL とハッシュ（GitHub のリリース / addons.mozilla.org の表示値）を一緒に書き換える。
set -euo pipefail
D=$(cd "$(dirname "$0")" && pwd); T=${SYNC_TOOLS:-$HOME/work/syanao-github-io-tools}; export SYNC_TOOLS=$T
mkdir -p "$T"/{dl,deb,ext}; cd "$T"
get() { [ -f "$1" ] || curl -fsSL -o "$1" "$2"; echo "$3  $1" | sha256sum -c -; }
get dl/floorp.tar.xz https://github.com/Floorp-Projects/Floorp/releases/download/v12.21.6/floorp-linux-x86_64.tar.xz 831699e2a04b7a1eefac12740f7b696536b78b32e314daa24c58fe9a81d212e3
get dl/gecko.tar.gz https://github.com/mozilla/geckodriver/releases/download/v0.37.1/geckodriver-v0.37.1-linux64.tar.gz e815130ea95983e162ae91843b48d3a3ce991735635fce83a647afde21e09f7e
get ext/adguard.xpi https://addons.mozilla.org/firefox/downloads/file/5401430/adguard_adblocker-5.6.3.12.xpi c649a62e0ee01dae12d26db42b8e4bd19eb9ffed975050a1cd19a6bd737dc652
[ -x floorp/floorp/floorp ] || { mkdir -p floorp; tar -xJf dl/floorp.tar.xz -C floorp; }
[ -x gecko/geckodriver ] || { mkdir -p gecko; tar -xzf dl/gecko.tar.gz -C gecko; }
# 仮想画面と仮想の音声出力。apt で入れず、公式パッケージを展開して使う
if [ ! -x xvfb/usr/bin/Xvfb ] || [ ! -x pulse/usr/bin/pulseaudio ]; then
  (cd deb && apt-get download xvfb pulseaudio libsoxr0 libspeexdsp1)
  dpkg -x deb/xvfb_*.deb xvfb
  for p in pulseaudio_ libsoxr0_ libspeexdsp1_; do dpkg -x deb/$p*.deb pulse; done
fi
# H.264（libavcodec）。無いとライブ配信が「エラーコード: 5」で再生できない。ESM（契約者向け）の版は取れないので通常の版を指定する
if [ ! -d av ]; then
  for p in libavcodec62 libavutil60 libswresample6 libcodec2-1.2 libdav1d7 libgsm1 librav1e0.8 libshine3 libsoxr0 libsvtav1enc2 \
           libva-x11-2 libva2 libva-drm2 libvdpau1 libvpl2 libx264-165 libx265-215 libxvidcore4 libzvbi0t64; do
    v=$(apt-cache madison $p | grep -v esm | head -1 | awk '{print $3}')
    (cd deb && apt-get download "$p=$v"); dpkg -x deb/${p}_*.deb av
  done
fi
[ -f package.json ] || npm init -y >/dev/null
[ -d node_modules/selenium-webdriver ] || npm i selenium-webdriver
[ -d node_modules/web-ext ] || npm i web-ext@10.10.0   # アドオンセンターへの提出（tools/amo.js・2026-12-23）
[ -d profile-base ] || node "$D/make_base.js"
echo "準備できました: $T"
