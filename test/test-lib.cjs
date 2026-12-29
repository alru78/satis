// node test/test-lib.cjs : src/lib.js against the official NIP-44 v2 vectors (paulmillr/nip44) and BIP-340 vectors (bitcoin/bips)
const fs = require("fs"), path = require("path"), nodeCrypto = require("crypto");
const NL = require("../src/lib.js");
const V = JSON.parse(fs.readFileSync(path.join(__dirname, "vectors/nip44.vectors.json"), "utf8")).v2;
let pass = 0, fail = 0;
function ok(cond, what) { if (cond) pass++; else { fail++; if (fail < 15) console.log("FAIL", what); } }
function throws(f) { try { f(); return false; } catch (e) { return true; } }
const H = NL.hex, U = NL.unhex;

// SHA-256 / HMAC against node
for (let l = 0; l < 300; l += 7) { const m = nodeCrypto.randomBytes(l), k = nodeCrypto.randomBytes((l * 3) % 100);
  ok(H(NL.sha256(m)) === nodeCrypto.createHash("sha256").update(m).digest("hex"), "sha256 len " + l);
  ok(H(NL.hmac(k, m)) === nodeCrypto.createHmac("sha256", k).update(m).digest("hex"), "hmac len " + l); }
// ChaCha20 against node (node's chacha20 takes a 16-byte IV = 4-byte LE counter + 12-byte nonce)
for (let l of [0, 1, 63, 64, 65, 300]) { const k = nodeCrypto.randomBytes(32), n = nodeCrypto.randomBytes(12), m = nodeCrypto.randomBytes(l);
  const c = nodeCrypto.createCipheriv("chacha20", k, Buffer.concat([Buffer.alloc(4), n])); const want = Buffer.concat([c.update(m), c.final()]).toString("hex");
  ok(H(NL.chacha20(new Uint8Array(k), new Uint8Array(n), new Uint8Array(m))) === want, "chacha20 len " + l); }

// NIP-44 valid
for (const t of V.valid.get_conversation_key) ok(H(NL.convKey(U(t.sec1), t.pub2)) === t.conversation_key, "conv key " + t.sec1.slice(0, 8));
for (const t of V.valid.calc_padded_len) ok(NL.padLen(t[0]) === t[1], "pad " + t[0]);
for (const t of V.valid.get_message_keys.keys) { const k = NL.hkdfExpand(U(V.valid.get_message_keys.conversation_key), U(t.nonce), 76);
  ok(H(k.slice(0, 32)) === t.chacha_key && H(k.slice(32, 44)) === t.chacha_nonce && H(k.slice(44)) === t.hmac_key, "msg keys " + t.nonce.slice(0, 8)); }
for (const t of V.valid.encrypt_decrypt) {
  const ck = NL.convKey(U(t.sec1), H(NL.pubOf(U(t.sec2))));
  ok(H(ck) === t.conversation_key, "e/d conv key");
  ok(NL.n44enc(ck, t.plaintext, U(t.nonce)) === t.payload, "encrypt " + t.plaintext.slice(0, 12));
  ok(NL.n44dec(ck, t.payload) === t.plaintext, "decrypt " + t.plaintext.slice(0, 12)); }
for (const t of V.valid.encrypt_decrypt_long_msg) {
  const pt = t.pattern.repeat(t.repeat), ck = U(t.conversation_key);
  ok(nodeCrypto.createHash("sha256").update(pt).digest("hex") === t.plaintext_sha256, "long pt");
  const p = NL.n44enc(ck, pt, U(t.nonce)); ok(nodeCrypto.createHash("sha256").update(p).digest("hex") === t.payload_sha256, "long payload " + t.repeat);
  ok(NL.n44dec(ck, p) === pt, "long decrypt " + t.repeat); }
// NIP-44 invalid
for (const l of V.invalid.encrypt_msg_lengths) ok(throws(() => NL.n44enc(NL.sha256("k"), "x".repeat(l))), "msg length " + l);
for (const t of V.invalid.get_conversation_key) ok(throws(() => NL.convKey(U(t.sec1), t.pub2)), "bad conv key: " + t.note);
for (const t of V.invalid.decrypt) ok(throws(() => NL.n44dec(U(t.conversation_key), t.payload)), "bad decrypt: " + t.note);

// BIP-340
const rows = fs.readFileSync(path.join(__dirname, "vectors/bip340.csv"), "utf8").trim().split("\n").slice(1).map(l => l.split(","));
for (const [i, sk, pk, aux, msg, sig, res] of rows) {
  if (sk) { ok(H(NL.pubOf(U(sk.toLowerCase()))) === pk.toLowerCase(), "bip340 pub " + i);
    ok(H(NL.sign(U(sk.toLowerCase()), U(msg.toLowerCase()), U(aux.toLowerCase()))) === sig.toLowerCase(), "bip340 sign " + i); }
  let pkb; try { pkb = U(pk.toLowerCase()); } catch (e) { pkb = new Uint8Array(0); }
  ok(NL.verify(U(sig.toLowerCase()), U(msg.toLowerCase()), pkb) === (res === "TRUE"), "bip340 verify " + i); }

// events, bech32, gift wrap round trip with local test signers
const sk = NL.newKey(), e = NL.signEv(sk, { kind: 1, content: "hi ✓", tags: [["t", "x"]] });
ok(NL.evOK(e) && !NL.evOK(Object.assign({}, e, { content: "hi" })), "event sign/verify");
const np = NL.npub(e.pubkey); ok(NL.npubHex(np) === e.pubkey && NL.npubHex(np.slice(0, -1) + (np.endsWith("q") ? "p" : "q")) === null, "npub round trip + checksum");
ok(NL.npubHex("npub1sdu5mlj362e8vqvf079hxk477zhurhgf290e0f07yqevrervvcmqkwq2gl") === "83794dfe51d2b27601897f8b735abef0afc1dd09515f97a5fe2032c1e46c6636", "known npub");
function localSigner(k) { const pub = H(NL.pubOf(k)); return { pub,
  sign: async (ev) => NL.signEv(k, ev), enc: async (p, t) => NL.n44enc(NL.convKey(k, p), t), dec: async (p, c) => NL.n44dec(NL.convKey(k, p), c) }; }
(async () => {
  const alice = localSigner(NL.newKey()), bob = localSigner(NL.newKey()), eve = localSigner(NL.newKey());
  const w = await NL.wrapFor({ kind: 14, tags: [["p", bob.pub]], content: '{"type":"satis/application"}' }, bob.pub, alice);
  ok(w.kind === 1059 && w.pubkey !== alice.pub && NL.evOK(w) && w.tags[0][1] === bob.pub, "wrap shape (one-time key)");
  ok(w.created_at <= NL.now() && w.created_at > NL.now() - 172801, "wrap time randomised into the past");
  const o = await NL.unwrap(w, bob); ok(o.from === alice.pub && o.rumor.content.includes("satis") && !("sig" in o.rumor), "unwrap by recipient");
  ok(await NL.unwrap(w, eve).then(() => false, () => true), "others cannot unwrap");
  // forged rumor pubkey inside an honest seal must be rejected
  const r = { pubkey: eve.pub, created_at: NL.now(), kind: 14, tags: [], content: "fake" }; r.id = NL.evId(r);
  const seal = NL.signEv(NL.newKey(), { kind: 13, content: "x" });
  const fakeSeal = await alice.sign({ kind: 13, tags: [], content: await alice.enc(bob.pub, JSON.stringify(r)) });
  const ek = NL.newKey(), fw = NL.signEv(ek, { kind: 1059, tags: [["p", bob.pub]], content: NL.n44enc(NL.convKey(ek, bob.pub), JSON.stringify(fakeSeal)) });
  ok(await NL.unwrap(fw, bob).then(() => false, () => true), "rumor author must equal seal author");
  console.log(`${pass} passed, ${fail} failed`); process.exit(fail ? 1 : 0);
})();
