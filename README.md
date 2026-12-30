# Satis

*sat cito, si sat bene.*

Every month, 200,000 sats for people who build and help: a Nostr project, other open-source
work that needs hosting or development time, or people who help others in need.

Live at **https://satis.ruxit.tech** (an [nsite](https://nsite.lol): static files on Blossom servers,
listed in a signed Nostr manifest, served by an nsite gateway). Applications are open: 12 monthly rounds
from January 2027, apply until the 20th, 23:59 CET.

## How it works underneath

Satis has no server and no database of its own. The public page is static files on Blossom servers.
An application is a NIP-17 private message to the admin. Each decision the admin makes is another NIP-17
message, with a copy sent to the admin, and those copies are the only record. The admin page reads them
back from the relays and rebuilds its state from them.

Three keys are involved:

- the **applicant's** key, in their own signer;
- the **admin's** key (A Rux), in a signer extension or bunker;
- the **Satis** key, `npub18u64vztfk4pqt2zgynx4p7cny07kz55ytg9lgvzcxxgflk6zmj8qus4a9c`. It signs the
  site and sends receipts, but it can't read applications.

### Layers

| # | Layer | What's used |
|---|---|---|
| 7 | Payment | Lightning address (LUD-16) → LNURL-pay (LUD-06) invoice for 200,000,000 msat → the BOLT11 amount is checked before paying → paid from the admin's Core Lightning node |
| 6 | Checks (admin page, live) | NIP-05 again · web of trust from kind 3 (admin's follows → who of them follows the applicant) · account age (oldest event) · NIP-39 GitHub identity → own commits · GitHub stars and last push · proof link fetched again · LNURL min/max |
| 5 | Satis protocol | a `["satis", JSON]` tag on the message: `application`, `vouch`, `team`, `notify`, `vote`, `decision`, `paid`; readable text in `content` too |
| 4 | Private messages | NIP-17: kind 14 rumor (unsigned) → kind 13 seal (NIP-44 v2, signed by the sender) → kind 1059 gift wrap (NIP-59, one-time key, time set up to 2 days back) · kind 10050 inbox relays of the recipient · a copy wrapped to the sender |
| 3 | Relays | public relays from each recipient's kind 10050 (fallback: primal, nos.lol, damus) · NIP-42 AUTH (kind 22242) when reading |
| 2 | Identity and signing | NIP-07 extension, NIP-46 bunker or nostrconnect QR (kind 24133) · no private key in any page · every event's id and BIP-340 signature checked in the page · NIP-05 required for applicants and vouchers |
| 1 | Hosting | nsite manifest (kind 15128, signed by Satis) + Blossom blobs · a copy on the FIPS mesh · the admin page is built from this repo but served only on the admin's local network and the mesh, never on the nsite |
| 0 | Paths | clearnet HTTPS / WSS · FIPS mesh (`.fips` names) |

### Relays

Satis runs no relay of its own for messages. Everything goes to public relays, and every event read back is
checked (id + signature) before it is used.

| what | relays |
|---|---|
| Application, vouch, team → admin | the admin's kind 10050 inbox relays, read live; fallback `relay.primal.net`, `nos.lol`, `relay.damus.io` |
| Notify → Satis, receipts from Satis | Satis's kind 10050: `relay.primal.net`, `nos.lol`, `offchain.pub` (all accept messages from strangers) |
| Copy to the sender, results to applicants | the recipient's own kind 10050, else the same fallback |
| Finding profiles and 10050 lists | `relay.primal.net`, `purplepag.es`, `nos.lol`, `relay.btcforplebs.com`, `nostr.ln.ruxit.tech` |
| Web of trust (kind 3), admin page | `relay.primal.net`, `purplepag.es` |
| Account age, admin page | `relay.primal.net`, `relay.damus.io` |
| nostrconnect QR sign-in (NIP-46) | `relay.nsec.app`, `relay.primal.net` |
| nsite manifest (kind 15128) | `nostr.ln.ruxit.tech`, `relay.primal.net`, `relay.btcforplebs.com` |

A relay in the 10050 list has to accept gift wraps from unknown senders. Relays that only take posts from known
or authenticated users refuse applications, so they don't help in an inbox list.

### Who sends what to whom

```mermaid
sequenceDiagram
    actor A as Applicant
    actor V as Voucher / team member
    participant R as Public relays
    participant S as Satis bot
    participant P as Admin page
    participant W as Winner's wallet
    A->>R: 1. application, gift-wrapped to the admin (+ copy to self)
    A->>R: notify, gift-wrapped to Satis (application id only)
    A-->>V: 2. shares the confirm link
    V->>R: own signed vouch or team message to the admin
    R->>S: notify
    S->>R: 3. receipt to the sender, once
    P->>R: 4. fetch kind 1059 for the admin (NIP-42 AUTH)
    Note over P: signer decrypts. Checks: NIP-05, web of trust,<br/>account age, GitHub, proof, Lightning address
    P->>R: 5. shortlist = vote note to the admin only
    P->>R: 6. after the 20th: selected / rejected to every applicant<br/>(+ confirmed team), copy to the admin
    R->>A: result
    P->>W: 7. LNURL-pay: invoice for 200,000 sats
    W-->>P: BOLT11 invoice (amount checked)
    Note over P,W: paid from the admin's Core Lightning node
    P->>R: paid message
```

### One round, step by step

1. **Apply (1st to 20th, 23:59 CET).** The applicant logs in with their signer. The page reads their profile
   (kind 0), checks their NIP-05, and checks that their Lightning address can receive 200,000 sats. It then sends
   the application as NIP-17 to the admin, with a copy to the applicant. A second, tiny wrap goes to Satis:
   `satis/notify`, which carries the application id only.
2. **Vouch and team.** The applicant gets a `#confirm=` link that holds the round, the application id, the
   applicant and the project. A voucher or team member opens it, logs in, and sends their own signed `satis/vouch`
   or `satis/team` message to the admin. Vouchers need a NIP-05 and can't be on the team.
3. **Receipt.** The Satis bot unwraps the notify messages with the Satis key and answers each sender once with a
   NIP-17 receipt. It never sees the application itself.
4. **Read and check.** The admin page fetches kind 1059 `#p` admin from the admin's inbox relays (with NIP-42
   AUTH) and has the signer decrypt them. It keeps only messages with a `satis` tag and checks everything again
   live.
5. **Shortlist.** ☆ sends a `satis/vote` note to the admin only. Votes are counted per npub, so a jury can be
   added later without a new format.
6. **Results (after the 20th).** The admin picks one application, checks the texts, and confirms once. The page
   then sends a `satis/decision` message: "selected" to the winner and the confirmed team, "rejected" to everyone
   else in the round. Each message is also copied to the admin.
7. **Pay.** The page asks the winner's Lightning address for an invoice (comment "Satis 2027-01") and checks the
   amount in it. The invoice is paid from the admin's Core Lightning node, and the page then sends `satis/paid`.

### Messages

Each message is a kind 14 rumor. The readable text is in `content`, and the machine-readable part is in a
`["satis", JSON]` tag with `v: 1`.

| type | from → to | main fields | who acts on it |
|---|---|---|---|
| `satis/application` | applicant → admin (+ copy) | id, round, via (mesh / nsite / web), project, reference {type, link, role}, description, why, proof {link \| vouch \| other}, team [npubs], lightning_address, NIP-05 and its state at sending | admin page |
| `satis/vouch` | voucher → admin | round, app, applicant, project, note, NIP-05 + state | admin page (doesn't count if self or team) |
| `satis/team` | team member → admin | same as vouch | admin page: member counts as confirmed |
| `satis/notify` | sender → Satis | for (application / vouch / team), round, app | Satis bot → receipt |
| `satis/vote` | admin → admin | round, app, applicant, vote (star / none) | admin page (admin or listed reviewers only) |
| `satis/decision` | admin → applicant + confirmed team (+ copy) | round, app, applicant, decision (selected / rejected) | admin page (only from the admin) |
| `satis/paid` | admin → winner + team, or admin only | round, app, applicant, sats, to, notified, paid_at | admin page (only from the admin) |

### NIPs and other specs

| spec | used for |
|---|---|
| NIP-01 | events, ids, filters; every event's id and BIP-340 signature is checked before use |
| NIP-05 | required identity check for applicants and vouchers; checked again live in the admin page |
| NIP-07 · NIP-46 | sign in with an extension, a bunker, or a nostrconnect QR (kind 24133) |
| NIP-17 · NIP-44 v2 · NIP-59 | private messages: kind 14 rumor, kind 13 seal, kind 1059 gift wrap; kind 10050 inbox relays |
| NIP-42 | AUTH (kind 22242) on relays that only hand out DMs to the recipient |
| NIP-02 (kind 3) | web of trust: the admin's follows, then which of them follow the applicant |
| NIP-39 | GitHub identity in the profile → count the applicant's own commits |
| NIP-34 | a repo announcement naming the npub counts as proof |
| nsite · Blossom (BUD-01/02) | static site: blobs by sha256, manifest kind 15128 signed by Satis |
| LUD-06 · LUD-16 · BOLT11 | Lightning address → invoice; the amount is read from the invoice before paying |

### Who can see what

- **Relays** see a kind 1059 wrap addressed to the admin, from a one-time key, dated up to 2 days back. They
  don't see who applied, what was written, or the result.
- **The Satis key** knows *that* someone sent something (the notify), not what. It sends no decisions: results
  come from the admin's own npub. If it were lost, the site and receipts would be at risk, but not the
  applications.
- **The admin page** runs on its own origin, separate from satis.ruxit.tech, so it shares no localStorage and no
  signer permission with the public page. Its code is public here and holds nothing secret: access depends on the
  admin's signer, and the page refuses any other npub. A Content-Security-Policy built from the hashes of the
  page's own scripts lets only those scripts run. Applicant text is shown as text only, and only https links
  are allowed.
- **Applicants** keep their key in their signer. They get a copy of what they sent, a receipt, and the result.
  Nothing about them is published unless they are selected.

### Later

- A jury: listed reviewers whose votes count too. The form would also wrap each application to every reviewer,
  so the privacy text changes first.
- Nominating someone (shown on the page as "comes later").
- An own relay on the mesh, for applicants who don't want to use clearnet relays.

## Files

- `src/index.html` - the public page and the form. No framework, no external scripts.
- `src/lib.js` - the Nostr code shared by both pages: SHA-256, HMAC, HKDF, ChaCha20, secp256k1 / BIP-340, NIP-44 v2,
  NIP-59 wrap and unwrap, NIP-46, relay requests and publishing. `test/test-lib.cjs` checks it against the official
  NIP-44 and BIP-340 test vectors.
- `src/satis.c` - the Satdate clock (days since the genesis block @ .beats, as on
  [ruxit.tech/satdate](https://ruxit.tech/satdate)) and the constellation in the background:
  drifting stars that link up, and zaps that jump along the links. Compiled to WebAssembly with
  [FTLC](https://rysana.com/ftlc), the Faster Than Light Compiler, and inlined into the page.
  The page's JavaScript only draws what the module computes.
- `src/admin.html` - the admin page (see above). `./build.sh admin` builds `dist-admin/`, and `./admin.sh` serves
  it on `127.0.0.1:8790`. It is never published to the nsite.
- `build.sh` - `./build.sh` builds the full version into `dist/` (local preview), `./build.sh live` the published
  version into `dist-live/`, and `./build.sh soon` the earlier "applications open soon" version into `dist-soon/`.
  Needs FTLC's wasm32-wasi compiler at `tools/ftlc-wasm32-wasi` (not in this repo).

## Rules

Satis is for people: bots and AI agents can't apply or vouch. Applicants need a working NIP-05. Teams link their
members through signed confirmations. A reference project is required: code, a community, or helping people.

Applicants show they are part of the project in one of two ways:

- the project names their npub (README, website, NIP-05 on its domain, or a NIP-34 repo);
- one or two people vouch for them on Nostr with a signed event. Each voucher needs a working NIP-05 and can't be
  on the team.

The selected project is paid over Lightning and published on the page, and every applicant gets an encrypted
Nostr message with the result.

## Maintainer

A Rux on Nostr: `alru@ruxit.tech` (NIP-05) ·
[npub1sdu5mlj362e8vqvf079hxk477zhurhgf290e0f07yqevrervvcmqkwq2gl](https://njump.me/npub1sdu5mlj362e8vqvf079hxk477zhurhgf290e0f07yqevrervvcmqkwq2gl)
