#!/bin/sh
# Build Satis: satis.c -> satis.wasm with FTLC (wasm32-wasi), then inline it into the page.
#   ./build.sh         -> dist/       full version (local preview)
#   ./build.sh soon    -> dist-soon/  "applications open soon" version
#   ./build.sh live    -> dist-live/  applications open: the form without the preview banner (published since 2027 round 1)
set -e
cd "$(dirname "$0")"
#   ./build.sh admin   -> dist-admin/ the admin page: LOCAL ONLY, never published (run ./admin.sh)
if [ "${1:-}" = admin ]; then
  mkdir -p dist-admin
  python3 -I - <<'PY'
import base64, hashlib, re
s = open("src/admin.html").read()
lib = open("src/lib.js").read(); qr = open("src/vendor/qrcode-generator-1.4.4.js").read()
assert "</script" not in lib and "</script" not in qr
assert s.count("/*__LIB__*/") == 1 and s.count("/*__QR__*/") == 1 and s.count("__CSP__") == 1
s = s.replace("/*__LIB__*/", lib).replace("/*__QR__*/",
    "/* qrcode-generator 1.4.4, Copyright (c) 2009 Kazuhiko Arase, MIT license (src/vendor) */\n" + qr)
# only these exact inline scripts may run (applicant text is untrusted: a slip in escaping must not run code next to the signer)
hs = ["'sha256-%s'" % base64.b64encode(hashlib.sha256(x.encode()).digest()).decode() for x in re.findall(r"<script>(.*?)</script>", s, flags=re.S)]
assert len(hs) == 3
csp = ("default-src 'none'; script-src %s chrome-extension: moz-extension: safari-web-extension:; style-src 'unsafe-inline'; "
       "img-src 'self' https: data:; connect-src https: wss:; base-uri 'none'; form-action 'none'") % " ".join(hs)
s = s.replace("__CSP__", csp)
open("dist-admin/admin.html", "w").write(s)
PY
  # syntax check of every inline script (a broken one makes the buttons silently do nothing)
  if command -v node >/dev/null; then
    t=$(mktemp -d)
    python3 -I -c 'import re,sys; [open("%s/s%d.js"%(sys.argv[1],i),"w").write(x) for i,x in enumerate(re.findall(r"<script>(.*?)</script>",open("dist-admin/admin.html").read(),re.S))]' "$t"
    for f in "$t"/s*.js; do node --check "$f" || { rm -rf "$t" dist-admin/admin.html; echo "syntax error in the admin page: not built"; exit 1; }; done
    rm -rf "$t"
  else echo "node not found: inline scripts not syntax-checked"; fi
  cp src/favicon.svg dist-admin/
  echo "built dist-admin/admin.html ($(wc -c < dist-admin/admin.html | tr -d ' ') bytes): local only, do not publish"
  exit 0
fi
MODE=${1:-full}; OUT=dist; [ "$MODE" = soon ] && OUT=dist-soon; [ "$MODE" = live ] && OUT=dist-live
mkdir -p $OUT
tools/ftlc-wasm32-wasi -O3 src/satis.c -o $OUT/satis.wasm
MODE=$MODE OUT=$OUT python3 -I - <<'PY'
import base64, os, re
mode, out = os.environ["MODE"], os.environ["OUT"]
w = base64.b64encode(open(out + "/satis.wasm", "rb").read()).decode()
s = open("src/index.html").read()
assert s.count("__WASM_B64__") == 1 and s.count("__SOON__") == 1
s = s.replace("__WASM_B64__", w)
lib = open("src/lib.js").read()
qr = open("src/vendor/qrcode-generator-1.4.4.js").read()
assert "</script" not in lib and "</script" not in qr
assert s.count("/*__LIB__*/") == 1 and s.count("/*__QR__*/") == 1
s = s.replace("/*__LIB__*/", lib).replace("/*__QR__*/",
    "/* qrcode-generator 1.4.4, Copyright (c) 2009 Kazuhiko Arase, MIT license (src/vendor) */\n" + qr)
if mode == "soon":
    s = s.replace("__SOON__", "true")
    s = re.sub(r"\s*<!--PREVIEW-->.*?<!--/PREVIEW-->", "", s, flags=re.S)
    s = re.sub(r"<!--APPLY-->.*?<!--/APPLY-->",
        '<p class="lead" style="margin:0 0 8px">Applications open soon.</p>'
        '<p>Follow <a href="https://njump.me/npub1sdu5mlj362e8vqvf079hxk477zhurhgf290e0f07yqevrervvcmqkwq2gl" target="_blank" rel="noopener">A Rux on Nostr</a> to hear when the first round opens.</p>',
        s, flags=re.S)
    assert "<form" not in s and "Local preview" not in s
elif mode == "live":
    s = s.replace("__SOON__", "false")
    s = re.sub(r"\s*<!--PREVIEW-->.*?<!--/PREVIEW-->", "", s, flags=re.S)
    s = s.replace("<!--APPLY-->", "").replace("<!--/APPLY-->", "")
    assert "Local preview" not in s and "<form" in s
else:
    s = s.replace("__SOON__", "false").replace("<!--PREVIEW-->", "").replace("<!--/PREVIEW-->", "")
    s = s.replace("<!--APPLY-->", "").replace("<!--/APPLY-->", "")
open(out + "/index.html", "w").write(s)
PY
cp src/favicon.svg src/icons/favicon-32.png src/icons/apple-touch-icon.png src/icons/avatar-512.png $OUT/
rm -f $OUT/satis.wasm   # inlined into index.html, not published separately
echo "built $OUT/index.html ($(wc -c < $OUT/index.html | tr -d ' ') bytes)"
