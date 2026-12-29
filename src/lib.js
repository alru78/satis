/* Satis lib: small, dependency-free Nostr crypto for the browser (also runs in Node for the tests in test/).
   SHA-256, HMAC, HKDF, ChaCha20 (RFC 8439), secp256k1 with BigInt, BIP-340 sign/verify, NIP-01 event ids,
   NIP-19 bech32, NIP-44 v2, NIP-59 gift wrap (used for NIP-17 private messages), relay REQ/EVENT helpers, signers.
   Works without crypto.subtle (plain-http pages such as the FIPS mesh copy); crypto.getRandomValues is enough.
   Local signing is only used for one-time keys (gift-wrap layer, NIP-46 client key); user keys stay in the signer. */
var NL = (function () {
"use strict";
var enc = new TextEncoder(), dec = new TextDecoder();
function u8(x) { return x instanceof Uint8Array ? x : typeof x === "string" ? enc.encode(x) : new Uint8Array(x); }
function hex(b) { b = u8(b); var s = ""; for (var i = 0; i < b.length; i++) s += (b[i] < 16 ? "0" : "") + b[i].toString(16); return s; }
function unhex(h) {
  if (typeof h !== "string" || h.length % 2 || !/^[0-9a-fA-F]*$/.test(h)) throw Error("bad hex");
  var a = new Uint8Array(h.length / 2); for (var i = 0; i < a.length; i++) a[i] = parseInt(h.substr(2 * i, 2), 16); return a;
}
function cat() {
  var n = 0, i, p = 0; for (i = 0; i < arguments.length; i++) n += arguments[i].length;
  var o = new Uint8Array(n); for (i = 0; i < arguments.length; i++) { o.set(arguments[i], p); p += arguments[i].length; } return o;
}
function rand(n) { var a = new Uint8Array(n); crypto.getRandomValues(a); return a; }
function b64(b) { var s = ""; for (var i = 0; i < b.length; i++) s += String.fromCharCode(b[i]); return btoa(s); }
function unb64(s) { var r = atob(s), a = new Uint8Array(r.length); for (var i = 0; i < r.length; i++) a[i] = r.charCodeAt(i); return a; }

/* ---------- SHA-256, HMAC, HKDF ---------- */
var SHK = [], SHI = [];
(function () { var n = 2, c = 0; while (c < 64) { for (var d = 2; d * d <= n; d++) if (n % d === 0) break;
  if (d * d > n) { if (c < 8) SHI[c] = (Math.pow(n, 1 / 2) % 1) * 4294967296 | 0; SHK[c++] = (Math.pow(n, 1 / 3) % 1) * 4294967296 | 0; } n++; } })();
function sha256(m) {
  m = u8(m); var l = m.length, n = (l + 72) >> 6 << 6, p = new Uint8Array(n), v = new DataView(p.buffer), w = new Int32Array(64), h = SHI.slice(), i, j;
  p.set(m); p[l] = 0x80; v.setUint32(n - 8, Math.floor(l / 536870912)); v.setUint32(n - 4, (l * 8) >>> 0);
  for (i = 0; i < n; i += 64) {
    for (j = 0; j < 16; j++) w[j] = v.getInt32(i + 4 * j);
    for (j = 16; j < 64; j++) { var x = w[j - 15], y = w[j - 2];
      w[j] = (((x >>> 7 | x << 25) ^ (x >>> 18 | x << 14) ^ (x >>> 3)) + w[j - 7] + ((y >>> 17 | y << 15) ^ (y >>> 19 | y << 13) ^ (y >>> 10)) + w[j - 16]) | 0; }
    var a = h[0], b = h[1], c = h[2], d = h[3], e = h[4], f = h[5], g = h[6], k = h[7];
    for (j = 0; j < 64; j++) {
      var t1 = (k + ((e >>> 6 | e << 26) ^ (e >>> 11 | e << 21) ^ (e >>> 25 | e << 7)) + ((e & f) ^ (~e & g)) + SHK[j] + w[j]) | 0,
        t2 = (((a >>> 2 | a << 30) ^ (a >>> 13 | a << 19) ^ (a >>> 22 | a << 10)) + ((a & b) ^ (a & c) ^ (b & c))) | 0;
      k = g; g = f; f = e; e = (d + t1) | 0; d = c; c = b; b = a; a = (t1 + t2) | 0; }
    h[0] = h[0] + a | 0; h[1] = h[1] + b | 0; h[2] = h[2] + c | 0; h[3] = h[3] + d | 0; h[4] = h[4] + e | 0; h[5] = h[5] + f | 0; h[6] = h[6] + g | 0; h[7] = h[7] + k | 0;
  }
  var o = new Uint8Array(32), ov = new DataView(o.buffer); for (j = 0; j < 8; j++) ov.setInt32(4 * j, h[j]); return o;
}
function hmac(key, msg) {
  key = u8(key); if (key.length > 64) key = sha256(key);
  var ip = new Uint8Array(64), op = new Uint8Array(64);
  for (var i = 0; i < 64; i++) { var b = i < key.length ? key[i] : 0; ip[i] = b ^ 0x36; op[i] = b ^ 0x5c; }
  return sha256(cat(op, sha256(cat(ip, u8(msg)))));
}
function hkdfExpand(prk, info, L) {
  var out = new Uint8Array(L), t = new Uint8Array(0), p = 0, c = 1;
  while (p < L) { t = hmac(prk, cat(t, u8(info), new Uint8Array([c++]))); out.set(t.subarray(0, Math.min(32, L - p)), p); p += 32; }
  return out;
}

/* ---------- ChaCha20 (RFC 8439, counter starts at 0 as NIP-44 requires) ---------- */
function rotl(v, c) { return (v << c) | (v >>> (32 - c)); }
function qr(x, a, b, c, d) {
  x[a] += x[b]; x[d] = rotl(x[d] ^ x[a], 16); x[c] += x[d]; x[b] = rotl(x[b] ^ x[c], 12);
  x[a] += x[b]; x[d] = rotl(x[d] ^ x[a], 8); x[c] += x[d]; x[b] = rotl(x[b] ^ x[c], 7);
}
function chacha20(key, nonce, data) {
  var kv = new DataView(key.buffer, key.byteOffset, 32), nv = new DataView(nonce.buffer, nonce.byteOffset, 12);
  var s = new Uint32Array(16), x = new Uint32Array(16), out = new Uint8Array(data.length), blk = new Uint8Array(64), bv = new DataView(blk.buffer), ctr = 0, i, j;
  for (var pos = 0; pos < data.length; pos += 64) {
    s[0] = 0x61707865; s[1] = 0x3320646e; s[2] = 0x79622d32; s[3] = 0x6b206574;
    for (i = 0; i < 8; i++) s[4 + i] = kv.getUint32(4 * i, true);
    s[12] = ctr++; for (i = 0; i < 3; i++) s[13 + i] = nv.getUint32(4 * i, true);
    x.set(s);
    for (i = 0; i < 10; i++) { qr(x, 0, 4, 8, 12); qr(x, 1, 5, 9, 13); qr(x, 2, 6, 10, 14); qr(x, 3, 7, 11, 15);
      qr(x, 0, 5, 10, 15); qr(x, 1, 6, 11, 12); qr(x, 2, 7, 8, 13); qr(x, 3, 4, 9, 14); }
    for (i = 0; i < 16; i++) bv.setUint32(4 * i, (x[i] + s[i]) >>> 0, true);
    for (j = 0; j < 64 && pos + j < data.length; j++) out[pos + j] = data[pos + j] ^ blk[j];
  }
  return out;
}

/* ---------- secp256k1 (Jacobian points, BigInt) and BIP-340 ---------- */
var SP = 0xfffffffffffffffffffffffffffffffffffffffffffffffffffffffefffffc2fn, SN = 0xfffffffffffffffffffffffffffffffebaaedce6af48a03bbfd25e8cd0364141n;
var G = [0x79be667ef9dcbbac55a06295ce870b07029bfcdb2dce28d959f2815b16f81798n, 0x483ada7726a3c4655da4fbfc0e1108a8fd17b448a68554199c47d08ffb10d4b8n, 1n];
function md(a, m) { var r = a % m; return r < 0n ? r + m : r; }
function pw(b, e, m) { var r = 1n; b = md(b, m); while (e > 0n) { if (e & 1n) r = r * b % m; b = b * b % m; e >>= 1n; } return r; }
function dbl(P) {
  var X1 = P[0], Y = P[1], Z = P[2]; if (Z === 0n || Y === 0n) return [0n, 1n, 0n];
  var A = X1 * X1 % SP, B = Y * Y % SP, C = B * B % SP, D = md(2n * (md((X1 + B) * (X1 + B) - A - C, SP)), SP), E = 3n * A % SP, F = E * E % SP, X3 = md(F - 2n * D, SP);
  return [X3, md(E * md(D - X3, SP) - 8n * C, SP), 2n * Y * Z % SP];
}
function add(P, Q) {
  if (P[2] === 0n) return Q; if (Q[2] === 0n) return P;
  var Z1Z1 = P[2] * P[2] % SP, Z2Z2 = Q[2] * Q[2] % SP, U1 = P[0] * Z2Z2 % SP, U2 = Q[0] * Z1Z1 % SP, S1 = P[1] * Q[2] % SP * Z2Z2 % SP, S2 = Q[1] * P[2] % SP * Z1Z1 % SP;
  var H = md(U2 - U1, SP), r = md(2n * (S2 - S1), SP); if (H === 0n) return r === 0n ? dbl(P) : [0n, 1n, 0n];
  var I = 4n * H * H % SP, J = H * I % SP, V = U1 * I % SP, X3 = md(r * r - J - 2n * V, SP);
  return [X3, md(r * md(V - X3, SP) - 2n * S1 * J, SP), md((P[2] + Q[2]) * (P[2] + Q[2]) - Z1Z1 - Z2Z2, SP) * H % SP];
}
function mul(k, P) { var R = [0n, 1n, 0n]; for (var i = 255; i >= 0; i--) { R = dbl(R); if ((k >> BigInt(i)) & 1n) R = add(R, P); } return R; }
function aff(P) { var zi = pw(P[2], SP - 2n, SP); return [P[0] * zi % SP * zi % SP, P[1] * pw(zi, 3n, SP) % SP]; }
function liftX(x) { if (x >= SP) return null; var c = md(x * x % SP * x + 7n, SP), y = pw(c, (SP + 1n) / 4n, SP); if (y * y % SP !== c) return null; return [x, y % 2n === 0n ? y : SP - y, 1n]; }
function b2n(b) { b = u8(b); return b.length ? BigInt("0x" + hex(b)) : 0n; }
function n2b(n) { return unhex(n.toString(16).padStart(64, "0")); }
function tagged(tag, msg) { var t = sha256(tag); return sha256(cat(t, t, u8(msg))); }
function secret(sk) { var d = b2n(sk); if (d <= 0n || d >= SN) throw Error("invalid secret key"); return d; }
function pubOf(sk) { return n2b(aff(mul(secret(sk), G))[0]); }
function newKey() { for (;;) { var k = rand(32), d = b2n(k); if (d > 0n && d < SN) return k; } }
function sign(sk, msg, aux) {
  var d0 = secret(sk), P = aff(mul(d0, G)), d = P[1] % 2n === 0n ? d0 : SN - d0, px = n2b(P[0]);
  var t = n2b(d ^ b2n(tagged("BIP0340/aux", aux || rand(32))));
  var k0 = md(b2n(tagged("BIP0340/nonce", cat(t, px, u8(msg)))), SN); if (k0 === 0n) throw Error("nonce");
  var R = aff(mul(k0, G)), k = R[1] % 2n === 0n ? k0 : SN - k0, rx = n2b(R[0]);
  var e = md(b2n(tagged("BIP0340/challenge", cat(rx, px, u8(msg)))), SN);
  return cat(rx, n2b(md(k + e * d, SN)));
}
function verify(sig, msg, pub) {
  try {
    sig = u8(sig); pub = u8(pub); if (sig.length !== 64 || pub.length !== 32) return false;
    var P = liftX(b2n(pub)), r = b2n(sig.subarray(0, 32)), s = b2n(sig.subarray(32)); if (!P || r >= SP || s >= SN) return false;
    var e = md(b2n(tagged("BIP0340/challenge", cat(sig.subarray(0, 32), pub, u8(msg)))), SN);
    var R = add(mul(s, G), mul(md(SN - e, SN), P)); if (R[2] === 0n) return false;
    var a = aff(R); return a[1] % 2n === 0n && a[0] === r;
  } catch (e) { return false; }
}

/* ---------- NIP-01 events ---------- */
var H64 = /^[0-9a-f]{64}$/, H128 = /^[0-9a-f]{128}$/;
function now() { return Math.floor(Date.now() / 1000); }
function evId(e) { return hex(sha256(JSON.stringify([0, e.pubkey, e.created_at, e.kind, e.tags, e.content]))); }
function signEv(sk, e) {
  var o = { pubkey: hex(pubOf(sk)), created_at: e.created_at || now(), kind: e.kind, tags: e.tags || [], content: e.content || "" };
  o.id = evId(o); o.sig = hex(sign(sk, unhex(o.id))); return o;
}
function evOK(e, pub) {
  if (!e || typeof e !== "object" || typeof e.pubkey !== "string" || !H64.test(e.pubkey) || (pub && e.pubkey !== pub) ||
      typeof e.id !== "string" || !H64.test(e.id) || typeof e.sig !== "string" || !H128.test(e.sig) || typeof e.content !== "string" ||
      !Number.isInteger(e.kind) || !Number.isInteger(e.created_at) || e.created_at > now() + 600 || !Array.isArray(e.tags) ||
      !e.tags.every(function (t) { return Array.isArray(t) && t.every(function (x) { return typeof x === "string"; }); })) return false;
  return evId(e) === e.id && verify(unhex(e.sig), unhex(e.id), unhex(e.pubkey));
}

/* ---------- NIP-19 bech32 (npub / nsec / note: 32-byte payloads) ---------- */
var CH = "qpzry9x8gf2tvdw0s3jn54khce6mua7l";
function polymod(v) { var g = [0x3b6a57b2, 0x26508e6d, 0x1ea119fa, 0x3d4233dd, 0x2a1462b3], c = 1;
  for (var i = 0; i < v.length; i++) { var b = c >> 25; c = ((c & 0x1ffffff) << 5) ^ v[i]; for (var j = 0; j < 5; j++) if ((b >> j) & 1) c ^= g[j]; } return c; }
function hrpx(h) { var r = [], i; for (i = 0; i < h.length; i++) r.push(h.charCodeAt(i) >> 5); r.push(0); for (i = 0; i < h.length; i++) r.push(h.charCodeAt(i) & 31); return r; }
function bech(hrp, hx) {
  var d = [], acc = 0, bits = 0; unhex(hx).forEach(function (b) { acc = (acc << 8) | b; bits += 8; while (bits >= 5) { bits -= 5; d.push((acc >> bits) & 31); } });
  if (bits) d.push((acc << (5 - bits)) & 31);
  var pm = polymod(hrpx(hrp).concat(d, [0, 0, 0, 0, 0, 0])) ^ 1, cs = []; for (var i = 0; i < 6; i++) cs.push((pm >> (5 * (5 - i))) & 31);
  return hrp + "1" + d.concat(cs).map(function (x) { return CH[x]; }).join("");
}
function unbech(s, hrp) {
  s = String(s || "").trim().toLowerCase(); var i = s.lastIndexOf("1");
  if (i < 1 || s.slice(0, i) !== hrp || s.length - i - 1 < 6) return null;
  var d = s.slice(i + 1).split("").map(function (c) { return CH.indexOf(c); }); if (d.indexOf(-1) >= 0 || polymod(hrpx(hrp).concat(d)) !== 1) return null;
  d = d.slice(0, -6); var acc = 0, bits = 0, out = []; d.forEach(function (v) { acc = (acc << 5) | v; bits += 5; if (bits >= 8) { bits -= 8; out.push((acc >> bits) & 255); } });
  return out.length === 32 ? hex(out) : null;
}
function npub(hx) { return bech("npub", hx); }
function npubHex(s) { return unbech(s, "npub"); }

/* ---------- NIP-44 v2 ---------- */
function convKey(sk, pubHex) {
  var P = liftX(b2n(unhex(pubHex))); if (!P) throw Error("invalid public key");
  return hmac(enc.encode("nip44-v2"), n2b(aff(mul(secret(sk), P))[0]));   // HKDF-extract(salt "nip44-v2", shared x)
}
function padLen(l) {
  if (l <= 32) return 32;
  var np = Math.pow(2, Math.floor(Math.log2(l - 1)) + 1), ch = np <= 256 ? 32 : np / 8;
  return ch * (Math.floor((l - 1) / ch) + 1);
}
function msgKeys(ck, nonce) { var k = hkdfExpand(ck, nonce, 76); return { k: k.slice(0, 32), n: k.slice(32, 44), h: k.slice(44, 76) }; }
function n44enc(ck, text, nonce) {
  nonce = nonce || rand(32); var m = enc.encode(text); if (m.length < 1 || m.length > 65535) throw Error("message length");
  var p = new Uint8Array(2 + padLen(m.length)); p[0] = m.length >> 8; p[1] = m.length & 255; p.set(m, 2);
  var k = msgKeys(ck, nonce), ct = chacha20(k.k, k.n, p);
  return b64(cat(new Uint8Array([2]), nonce, ct, hmac(k.h, cat(nonce, ct))));
}
function n44dec(ck, payload) {
  if (typeof payload !== "string" || payload.length < 132 || payload.length > 87472 || payload[0] === "#") throw Error("unknown version or length");
  var d = unb64(payload); if (d.length < 99 || d.length > 65603 || d[0] !== 2) throw Error("unknown version");
  var nonce = d.slice(1, 33), ct = d.slice(33, d.length - 32), mac = d.slice(d.length - 32), k = msgKeys(ck, nonce), m2 = hmac(k.h, cat(nonce, ct)), diff = 0;
  for (var i = 0; i < 32; i++) diff |= m2[i] ^ mac[i]; if (diff) throw Error("invalid MAC");
  var p = chacha20(k.k, k.n, ct), l = (p[0] << 8) | p[1];
  if (l < 1 || p.length !== 2 + padLen(l)) throw Error("invalid padding");
  return dec.decode(p.slice(2, 2 + l));
}

/* ---------- signers: NIP-07 extension, NIP-46 remote signer (bunker://) ---------- */
function nip07() {
  var n = typeof window !== "undefined" && window.nostr;
  if (!n || typeof n.getPublicKey !== "function") return Promise.reject(Error("No Nostr signer extension found."));
  if (!n.nip44 || typeof n.nip44.encrypt !== "function") return Promise.reject(Error("Your signer has no NIP-44 encryption, which private messages need. Try another signer or a remote signer."));
  return Promise.resolve(n.getPublicKey()).then(function (pub) {
    if (!H64.test(pub)) throw Error("Signer returned no valid public key.");
    return { kind: "extension", pub: pub,
      sign: function (e) { return Promise.resolve(n.signEvent(Object.assign({ tags: [], content: "", created_at: now() }, e))); },
      enc: function (peer, text) { return Promise.resolve(n.nip44.encrypt(peer, text)); },
      dec: function (peer, c) { return Promise.resolve(n.nip44.decrypt(peer, c)); } };
  });
}
/* NIP-46 remote signer session over kind 24133 (NIP-44). Used by the bunker:// link and the nostrconnect:// QR code. */
function rsession(relays, rpub, onFirst, onAuthUrl) {
  var ck = newKey(), cpub = hex(pubOf(ck)), conv = rpub ? convKey(ck, rpub) : null, pending = {}, socks = [];
  function call(method, params) {
    var id = Math.random().toString(36).slice(2, 12);
    var ev = signEv(ck, { kind: 24133, tags: [["p", rpub]], content: n44enc(conv, JSON.stringify({ id: id, method: method, params: params })) });
    return new Promise(function (res, rej) {
      pending[id] = { res: res, rej: rej }; socks.forEach(function (ws) { if (ws.readyState === 1) ws.send(JSON.stringify(["EVENT", ev])); });
      setTimeout(function () { if (pending[id]) { delete pending[id]; rej(Error("Remote signer did not answer (" + method + ").")); } }, 120000);
    });
  }
  var opened = new Promise(function (ready, fail) {
    var open = 0;
    relays.forEach(function (u) {
      var ws; try { ws = new WebSocket(u); } catch (e) { return; } socks.push(ws);
      ws.onopen = function () { ws.send(JSON.stringify(["REQ", "nip46", { kinds: [24133], "#p": [cpub], since: now() - 10 }])); if (++open === 1) ready(); };
      ws.onmessage = function (msg) {
        var d; try { d = JSON.parse(msg.data); } catch (e) { return; }
        if (d[0] !== "EVENT" || !d[2] || d[2].kind !== 24133 || (rpub && d[2].pubkey !== rpub) || !evOK(d[2])) return;
        var c = conv || convKey(ck, d[2].pubkey), r; try { r = JSON.parse(n44dec(c, d[2].content)); } catch (e) { return; }
        if (!rpub) { if (onFirst && onFirst(r)) { rpub = d[2].pubkey; conv = c; onFirst = null; } return; }
        if (r.result === "auth_url" && r.error) { if (onAuthUrl) onAuthUrl(r.error); return; }
        var p = pending[r.id]; if (!p) return; delete pending[r.id];
        if (r.error) p.rej(Error(String(r.error).slice(0, 200))); else p.res(r.result);
      };
    });
    setTimeout(function () { if (!open) fail(Error("Could not reach the signer relays.")); }, 8000);
  });
  return { cpub: cpub, call: call, opened: opened, rpub: function () { return rpub; },
    close: function () { socks.forEach(function (ws) { try { ws.close(); } catch (e) {} }); } };
}
function remoteSigner(se) {
  return se.call("get_public_key", []).then(function (pub) {
    if (!H64.test(pub)) throw Error("Remote signer returned no valid public key.");
    return { kind: "remote", pub: pub, close: se.close,
      sign: function (e) { return se.call("sign_event", [JSON.stringify(Object.assign({ tags: [], content: "", created_at: now() }, e))]).then(JSON.parse); },
      enc: function (peer, text) { return se.call("nip44_encrypt", [peer, text]); },
      dec: function (peer, c) { return se.call("nip44_decrypt", [peer, c]); } };
  });
}
/* bunker://<remote-signer-pubkey>?relay=wss://...&secret=... (pasted by the user) */
function nip46(uri, onAuthUrl) {
  var m = /^bunker:\/\/([0-9a-f]{64})\?(.+)$/.exec(String(uri || "").trim());
  if (!m) return Promise.reject(Error("Paste a bunker:// link from your remote signer."));
  var q = new URLSearchParams(m[2]), relays = q.getAll("relay").filter(function (u) { return /^wss:\/\//.test(u); }).slice(0, 4);
  if (!relays.length) return Promise.reject(Error("The bunker link has no wss:// relay."));
  var se = rsession(relays, m[1], null, onAuthUrl);
  return se.opened.then(function () { return se.call("connect", [m[1], q.get("secret") || ""]); }).then(function () { return remoteSigner(se); });
}
/* nostrconnect:// — the page shows this as a QR code (or a link on the same phone); the signer app connects back.
   onUri(uri) is called right away; the promise resolves once the signer answered with our secret. */
function nostrconnect(relays, name, onUri, onAuthUrl) {
  var secret = hex(rand(12)), done, fail, se;
  var connected = new Promise(function (res, rej) { done = res; fail = rej; });
  se = rsession(relays, null, function (r) { if (r.result === secret || r.result === "ack") { done(); return true; } return false; }, onAuthUrl);
  var uri = "nostrconnect://" + se.cpub + "?" + relays.map(function (u) { return "relay=" + encodeURIComponent(u); }).join("&") +
    "&secret=" + secret + "&name=" + encodeURIComponent(name || "Satis") +
    (typeof location !== "undefined" && /^https?:/.test(location.protocol) ? "&url=" + encodeURIComponent(location.origin) : "") +
    "&perms=" + encodeURIComponent("sign_event:13,sign_event:22242,nip44_encrypt,nip44_decrypt");
  se.opened.then(function () { onUri(uri); }, fail);
  var t = setTimeout(function () { fail(Error("No signer connected within 5 minutes. Try again.")); se.close(); }, 300000);
  return connected.then(function () { clearTimeout(t); return remoteSigner(se); });
}

/* ---------- NIP-59 gift wrap (NIP-17 private messages) ---------- */
function past() { return now() - Math.floor(Math.random() * 172800); }   // up to 2 days back, as NIP-59 suggests
function wrapFor(rumor, toHex, signer) {
  var r = { pubkey: signer.pub, created_at: rumor.created_at || now(), kind: rumor.kind, tags: rumor.tags || [], content: rumor.content || "" };
  r.id = evId(r);
  return signer.enc(toHex, JSON.stringify(r))
    .then(function (c) { return signer.sign({ kind: 13, tags: [], content: c, created_at: past() }); })
    .then(function (seal) {
      if (!evOK(seal, signer.pub)) throw Error("Signer returned an invalid seal.");
      var ek = newKey();
      return signEv(ek, { kind: 1059, tags: [["p", toHex]], content: n44enc(convKey(ek, toHex), JSON.stringify(seal)), created_at: past() });
    });
}
/* open a gift wrap addressed to signer: returns {from, rumor} after checking the seal signature and that rumor.pubkey = seal author */
function unwrap(wrap, signer) {
  if (!evOK(wrap) || wrap.kind !== 1059) return Promise.reject(Error("not a valid gift wrap"));
  return signer.dec(wrap.pubkey, wrap.content).then(function (s) {
    var seal = JSON.parse(s); if (!evOK(seal) || seal.kind !== 13) throw Error("invalid seal");
    return signer.dec(seal.pubkey, seal.content).then(function (t) {
      var r = JSON.parse(t); if (!r || r.pubkey !== seal.pubkey || evId(r) !== r.id) throw Error("rumor does not match its seal");
      return { from: seal.pubkey, rumor: r, wrap: wrap };
    });
  });
}

/* ---------- relays ---------- */
/* REQ on several relays, events de-duplicated by id (caller verifies). opts.auth = signer for NIP-42 (e.g. reading DM relays). */
function req(relays, filter, ms, auth) {
  ms = ms || 5000;
  return new Promise(function (done) {
    var evs = {}, left = relays.length, fin = false;
    function finish() { if (!fin) { fin = true; done(Object.keys(evs).map(function (k) { return evs[k]; })); } }
    if (!left) return finish();
    setTimeout(finish, ms);
    relays.forEach(function (u) {
      var ws, closed = false, sub = "s" + Math.random().toString(36).slice(2, 8), authed = false;
      function end() { if (closed) return; closed = true; try { ws.close(); } catch (e) {} if (--left === 0) finish(); }
      try { ws = new WebSocket(u); } catch (e) { closed = true; if (--left === 0) finish(); return; }
      ws.onopen = function () { ws.send(JSON.stringify(["REQ", sub, filter])); };
      ws.onmessage = function (m) {
        var d; try { d = JSON.parse(m.data); } catch (e) { return; }
        if (d[0] === "EVENT" && d[1] === sub && d[2] && typeof d[2].id === "string") evs[d[2].id] = d[2];
        else if (d[0] === "AUTH" && auth && !authed && typeof d[1] === "string") {
          authed = true;
          auth.sign({ kind: 22242, tags: [["relay", u], ["challenge", d[1]]], content: "" }).then(function (a) {
            ws.send(JSON.stringify(["AUTH", a])); setTimeout(function () { if (!closed) ws.send(JSON.stringify(["REQ", sub, filter])); }, 400);
          }).catch(function () {});
        } else if (d[0] === "EOSE" && d[1] === sub) end();
        else if (d[0] === "CLOSED" && d[1] === sub && !(auth && /auth-required/.test(String(d[2])))) end();
      };
      ws.onerror = end; ws.onclose = end; setTimeout(end, ms - 100);
    });
  });
}
function publish(relays, ev, ms) {
  return Promise.all(relays.map(function (u) {
    return new Promise(function (res) {
      var ws, fin = false; function done(v) { if (fin) return; fin = true; try { ws.close(); } catch (e) {} res([u, v]); }
      try { ws = new WebSocket(u); } catch (e) { return done("error"); }
      ws.onopen = function () { ws.send(JSON.stringify(["EVENT", ev])); };
      ws.onmessage = function (m) { var d; try { d = JSON.parse(m.data); } catch (e) { return; }
        if (d[0] === "OK" && d[1] === ev.id) done(d[2] ? "ok" : String(d[3] || "rejected").slice(0, 100)); };
      ws.onerror = function () { done("error"); }; setTimeout(function () { done("timeout"); }, ms || 7000);
    });
  })).then(function (a) { var o = {}; a.forEach(function (x) { o[x[0]] = x[1]; }); return o; });
}
/* relays from a kind-10050 (DM inbox) list, else fallback */
function inboxRelays(pub, lookup, fallback) {
  return req(lookup, { kinds: [10050], authors: [pub], limit: 2 }, 4000).then(function (evs) {
    var e = evs.filter(function (x) { return evOK(x, pub); }).sort(function (a, b) { return b.created_at - a.created_at; })[0];
    var r = e ? e.tags.filter(function (t) { return t[0] === "relay" && /^wss:\/\//.test(t[1]); }).map(function (t) { return t[1]; }) : [];
    return r.length ? r.slice(0, 5) : fallback;
  });
}
/* NIP-17 message: kind-14 rumor to `to`, plus a copy to the sender (so it shows up in their own DM client) */
function sendDM(signer, toHex, content, tags, lookup, fallback) {
  var rumor = { kind: 14, tags: [["p", toHex]].concat(tags || []), content: content, created_at: now() };
  return Promise.all([inboxRelays(toHex, lookup, fallback), inboxRelays(signer.pub, lookup, fallback)]).then(function (rr) {
    return wrapFor(rumor, toHex, signer).then(function (w1) {
      return publish(rr[0], w1).then(function (res1) {
        var okN = Object.keys(res1).filter(function (k) { return res1[k] === "ok"; }).length;
        if (!okN) throw Error("No relay accepted the message: " + Object.keys(res1).map(function (k) { return k.replace("wss://", "") + " " + res1[k]; }).join(", "));
        var copy = signer.pub === toHex ? Promise.resolve(null) :
          wrapFor(rumor, signer.pub, signer).then(function (w2) { return publish(rr[1], w2); }).catch(function () { return null; });
        return copy.then(function (res2) { return { relays: res1, copy: res2, ok: okN }; });
      });
    });
  });
}

return { hex: hex, unhex: unhex, sha256: sha256, hmac: hmac, hkdfExpand: hkdfExpand, chacha20: chacha20, pubOf: pubOf, newKey: newKey,
  sign: sign, verify: verify, evId: evId, signEv: signEv, evOK: evOK, npub: npub, npubHex: npubHex, bech: bech, unbech: unbech,
  convKey: convKey, padLen: padLen, n44enc: n44enc, n44dec: n44dec, nip07: nip07, nip46: nip46, nostrconnect: nostrconnect, wrapFor: wrapFor, unwrap: unwrap,
  req: req, publish: publish, inboxRelays: inboxRelays, sendDM: sendDM, now: now };
})();
if (typeof module !== "undefined") module.exports = NL;
