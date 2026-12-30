#!/bin/sh
# Satis admin page, never published.
#   ./admin.sh      -> serve it on this computer only: http://127.0.0.1:8790/admin.html (Ctrl-C stops it).
#                      Fixed port: the browser keeps the decrypted cache per address, so it survives restarts.
#   ./admin.sh pi   -> copy it to ruxal: https://satis-admin.ruxit.tech/admin.html (home network only, Caddy + Pi-hole)
set -e
cd "$(dirname "$0")"
./build.sh admin
if [ "${1:-}" = pi ]; then
  scp -q dist-admin/admin.html dist-admin/favicon.svg ruxal:docker-stack/satis/admin-www/
  echo "copied to ruxal: https://satis-admin.ruxit.tech/admin.html"
  exit 0
fi
echo "open http://127.0.0.1:8790/admin.html"
exec python3 -m http.server 8790 --bind 127.0.0.1 --directory dist-admin
