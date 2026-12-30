#!/bin/sh
# Satis admin page, never published.
#   ./admin.sh      -> serve it on this computer only: http://127.0.0.1:8790/admin.html (Ctrl-C stops it).
#                      Fixed port: the browser keeps the decrypted cache per address, so it survives restarts.
#   ./admin.sh pi   -> copy it to ruxal: https://satis-admin.ruxit.tech/admin.html (home, Caddy + Pi-hole) and the FIPS mesh
#                      http://npub1jdcsal4f6x6qye55q9au3axhsaawma3zy3sptxj7d7wszjwq07tscqf7xt.fips/admin.html (ufw: 80/tcp on fips0 per device)
set -e
cd "$(dirname "$0")"
./build.sh admin
if [ "${1:-}" = pi ]; then
  scp -q dist-admin/admin.html dist-admin/favicon.svg ruxal:docker-stack/satis/admin-www/
  echo "copied to ruxal: https://satis-admin.ruxit.tech/admin.html (home) and http://npub1jdcsal4f6x6qye55q9au3axhsaawma3zy3sptxj7d7wszjwq07tscqf7xt.fips/admin.html (mesh)"
  exit 0
fi
echo "open http://127.0.0.1:8790/admin.html"
exec python3 -m http.server 8790 --bind 127.0.0.1 --directory dist-admin
