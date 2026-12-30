# Satis

*sat cito, si sat bene.*

Every month, 200,000 sats for people who build and help: a Nostr project, other open-source
work that needs hosting or development time, or people who help others in need.

Live at **https://satis.ruxit.tech** (an [nsite](https://nsite.lol): static files on Blossom servers,
listed in a signed Nostr manifest, served by an nsite gateway). Applications open soon.

## How it's built

- `src/index.html` - the page. No framework, no external scripts. Profiles are read from Nostr relays
  in the browser and every event is checked (event id + BIP-340 Schnorr signature) before it is shown.
- `src/satis.c` - the Satdate clock (days since the genesis block @ .beats, as on
  [ruxit.tech/satdate](https://ruxit.tech/satdate)) and the constellation in the background:
  drifting stars that link up, and zaps that jump along the links. Compiled to WebAssembly with
  [FTLC](https://rysana.com/ftlc), the Faster Than Light Compiler, and inlined into the page.
  The page's JavaScript only draws what the module computes.
- `build.sh` - `./build.sh` builds the full version into `dist/` (local preview),
  `./build.sh soon` the published "applications open soon" version into `dist-soon/`.
  Needs FTLC's wasm32-wasi compiler at `tools/ftlc-wasm32-wasi` (not in this repo).
- `src/admin.html` - the admin page, run on the admin's own computer only (`./admin.sh` builds
  `dist-admin/` and serves it on `127.0.0.1:8790`; it is never published). Log in with the admin's
  signer; the page fetches the gift wraps sent to the admin, lets the signer decrypt them, and shows each round:
  application, how it arrived (mesh, nsite, web), NIP-05 and Lightning address checked again live, vouches and team
  confirmations, web-of-trust distance and account age, GitHub activity. Decisions and payments are sent as
  NIP-17 messages from the admin's npub, with a copy to the admin, which is how the page remembers them.
  The invoice comes from the winner's Lightning address and its amount is checked before the QR code is shown.
  A strict Content-Security-Policy lets only the page's own scripts run (applicant text is untrusted).

## Plan

Applications are encrypted to the Satis admin (NIP-17), so only the admin can read them. Logins
are with Nostr signers only (NIP-07 / NIP-46); the page never sees a private key. Satis is for people:
bots and AI agents can't apply or vouch. Applicants need a working NIP-05; teams link their members through signed confirmations; a reference project
(code, community or helping people) is required. Applicants show they are part of the project: the project
names their npub (README, website, NIP-05 on its domain, NIP-34 repo), or one or two people vouch on
Nostr (signed event; voucher needs a working NIP-05, not on the team). The admin page shows each
applicant's and voucher's web-of-trust distance to the admin and the account age. The selected project is paid over Lightning and
published here; everyone gets an encrypted Nostr message with the result.

## Maintainer

A Rux on Nostr: `alru@ruxit.tech` (NIP-05) ·
[npub1sdu5mlj362e8vqvf079hxk477zhurhgf290e0f07yqevrervvcmqkwq2gl](https://njump.me/npub1sdu5mlj362e8vqvf079hxk477zhurhgf290e0f07yqevrervvcmqkwq2gl)
