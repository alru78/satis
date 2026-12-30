#!/bin/sh
# Satis admin page on this computer only: http://127.0.0.1:8790/admin.html (Ctrl-C stops it).
# Fixed port: the browser keeps the decrypted cache per address, so it survives restarts.
set -e
cd "$(dirname "$0")"
./build.sh admin
echo "open http://127.0.0.1:8790/admin.html"
exec python3 -m http.server 8790 --bind 127.0.0.1 --directory dist-admin
