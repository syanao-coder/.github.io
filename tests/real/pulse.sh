#!/bin/bash
# 仮想の音声出力（音は出ない）。使い方: pulse.sh <道具の置き場所> <実行時フォルダ>   前面で動き続ける
T=$1; shift; L=$T/pulse/usr/lib/x86_64-linux-gnu
unset DISPLAY; export DBUS_SESSION_BUS_ADDRESS=unix:path=$1/no-bus   # 名前の取り合いを避ける（複数を同時に立てるため）
M=$(ls -d $T/pulse/usr/lib/pulse-*/modules); export LD_LIBRARY_PATH=$M:$L/pulseaudio:$L XDG_RUNTIME_DIR=$1 HOME=$1 PULSE_RUNTIME_PATH=$1
exec "$T/pulse/usr/bin/pulseaudio" -n --daemonize=no --exit-idle-time=-1 --use-pid-file=no --disable-shm=yes -p "$M" \
  -L "module-null-sink sink_name=sync" -L "module-native-protocol-unix auth-anonymous=1 socket=$1/native"
