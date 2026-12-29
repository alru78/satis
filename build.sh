#!/bin/sh
# Build Satis: satis.c -> satis.wasm with FTLC (wasm32-wasi), then inline it into the page.
#   ./build.sh         -> dist/       full version (local preview)
#   ./build.sh soon    -> dist-soon/  "applications open soon" version (published)
set -e
cd "$(dirname "$0")"
MODE=${1:-full}; OUT=dist; [ "$MODE" = soon ] && OUT=dist-soon
mkdir -p $OUT
tools/ftlc-wasm32-wasi -O3 src/satis.c -o $OUT/satis.wasm
MODE=$MODE OUT=$OUT python3 -I - <<'PY'
import base64, os, re
mode, out = os.environ["MODE"], os.environ["OUT"]
w = base64.b64encode(open(out + "/satis.wasm", "rb").read()).decode()
s = open("src/index.html").read()
assert s.count("__WASM_B64__") == 1 and s.count("__SOON__") == 1
s = s.replace("__WASM_B64__", w)
if mode == "soon":
    s = s.replace("__SOON__", "true")
    s = re.sub(r"\s*<!--PREVIEW-->.*?<!--/PREVIEW-->", "", s, flags=re.S)
    s = re.sub(r"<!--APPLY-->.*?<!--/APPLY-->",
        '<p class="lead" style="margin:0 0 8px">Applications open soon.</p>'
        '<p>Follow <a href="https://njump.me/npub1sdu5mlj362e8vqvf079hxk477zhurhgf290e0f07yqevrervvcmqkwq2gl" target="_blank" rel="noopener">A Rux on Nostr</a> to hear when the first round opens.</p>',
        s, flags=re.S)
    assert "<form" not in s and "Local preview" not in s
else:
    s = s.replace("__SOON__", "false").replace("<!--PREVIEW-->", "").replace("<!--/PREVIEW-->", "")
    s = s.replace("<!--APPLY-->", "").replace("<!--/APPLY-->", "")
open(out + "/index.html", "w").write(s)
PY
cp src/favicon.svg src/icons/favicon-32.png src/icons/apple-touch-icon.png $OUT/
rm -f $OUT/satis.wasm   # inlined into index.html, not published separately
echo "built $OUT/index.html ($(wc -c < $OUT/index.html | tr -d ' ') bytes)"
