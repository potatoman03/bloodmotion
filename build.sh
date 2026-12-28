#!/bin/sh
set -eu
cd "$(dirname "$0")"
mkdir -p build
prefix=${X264_DIR:-/usr}
cp "$prefix/lib/$(gcc -dumpmachine)/libx264.a" build/libencoder.a
xxd -i vendor/Geist.ttf > build/font.h
cc -O3 -Wall -I"$prefix/include" -c canvas.c -o build/canvas.o
ar rcs build/libcanvas.a build/canvas.o
blood build --release -o bloodmotion
strip bloodmotion
