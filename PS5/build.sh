#!/bin/sh
# build.sh <CHRM00000.zip> : makes build/VOYG00001 (README.md, Build).
cd "$(dirname "$0")" && python3 app/build.py "$1" assets/icon0.png build
