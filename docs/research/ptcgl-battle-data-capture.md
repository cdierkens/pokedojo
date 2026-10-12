# PTCG Live Battle-Data Capture — What We Learned

> **Moved (2026-10-12):** the capture app now lives in [cdierkens/ptcgl-battle-log-capture](https://github.com/cdierkens/ptcgl-battle-log-capture). This document is history; that repo's specs and ADRs are current.

How Pokémon TCG Live (macOS desktop client) produces, stores, transmits, and can be made
to expose battle-log data. The process avenue is closed on the shipped build; the wire is
**open to a local TLS-intercepting proxy** and carries the complete structured match
stream. Written from a hands-on investigation (Oct 2026), not from secondary write-ups:
each claim below was verified directly against the installed client
(`~/Library/Application Support/com.pokemon.pokemontcgl`,
`/Applications/Pokemon TCG Live.app`), live captures of real matches (pcap and decrypted
mitmproxy flows), and decompiled game assemblies.

Last updated: 2026-10-06

Confidence legend: **[verified]** = fetched/observed directly this session · **[inferred]** = strong
evidence from decompiled code, not a first-party statement · **[unverified]** = plausible, not checked.

---

## TL;DR

- **The battle-log *text* is assembled in-memory on the client and is never transmitted.**
  The game's `BattleLogExporter.ExportBattleLog` serialises an in-memory tree
  (`BattleLog { Phase[] { MainEntry[] { SubEntry[] } } }`) to the clipboard on demand. There is
  **no server-side battle-log gallery** and no client query for match history/replays.
  **[verified — decompiled]**
- **The wire carries the complete structured match stream, and it is interceptable.** Every
  match operation, board delta, card definition, and the final winner flow over one TLS
  WebSocket as gzip+base64 JSON inside STOMP frames. The client does **no certificate
  pinning**; Unity's TLS accepts any CA with keychain trust settings. A decrypted capture of
  a full ranked match was obtained with `mitmdump --mode local:"Pokemon TCG Live"` and a
  System-keychain-trusted mitmproxy CA. **[verified — live decrypted capture]**
- **The match stream includes both full decklists** (opponent's too) in `MatchCreated` at
  match start — see §2.5. **[verified]**
- **Correction:** an earlier revision of this doc concluded the client "refuses certificates
  from any CA ... even when the CA is trusted by the macOS keychain". That test was invalid —
  the mitmproxy CA had been imported into the login keychain with **no trust settings**
  (`security dump-trust-settings` → "No Trust Settings were found"), so it was simply untrusted.
- **The process is a dead end on macOS.** The client is a Developer ID-signed, **hardened
  runtime** app with **no `get-task-allow` entitlement, no DYLD insertion allowance, and no
  Mono soft-debugger plumbing**. Debugger attach is denied by taskgated. The in-process mod
  route (MelonLoader-style, proven on Windows by IronTracks) is not available on this build.
  **[verified — codesign + entitlements + attach attempt]**
- **The shipped release build compiled out its own debug knobs.** Env selection
  (`serverEnvironment=` CLI arg, `SetActiveEnv`), the `LOCAL` / `IDE` / `LOCAL_HTTP` dev
  stages, and `restAddr`/`wsAddr` PlayerPrefs overrides exist in the source as **empty stubs or
  write-only leftovers**. `LOCAL_HTTP` (plain-HTTP TLS-off localdev target) is unreachable.
  **[verified — decompiled]**
- **Two capture paths exist, with different audiences.** (1) The game's own
  Export→clipboard flow observed by a sidecar app — the only path suitable to ship to
  players. It now ships as a player-driven overlay — a paste tab plus a Continue shield, with
  no game automation (ADR 0013) — alongside **parser templates regenerated from the 227
  `blog_loc_*` keys in the localization cache**.
  (2) Local wire capture — complete and automatic, but requires a user-trusted root CA plus
  an approved network extension, and intercepting game traffic is likely a ToS problem.
  Suitable for personal/research use, not for distribution.

---

## 1. Where the battle log actually lives

### 1.1 The in-memory tree (source of truth)

`TPCI.RainierClient.dll` (decompiled) contains the live log model:

- `MatchManager.BattleLogState` / `BattleLogExportData` (`MonoSingleton<MatchManager>`)
  lazily create and expose a `BattleLog` instance.
- `BattleLog : IBattleLogCompositionRecorder, IBattleLogStateProvider, IEnumerable<IBattleLogData>`
  holds `List<PhaseDataModel> _topLevelPhaseList` where each phase holds
  `MainEntryData` → `SubEntryData`. **[verified — decompiled]**
- The tree is fed **live during the match** by `BattleLogTranslationPipelineBuilder`,
  subscribing to `HierarchyChangedEventSystem.OnPhaseAdded / OnPhaseUpdated /
  OnMainEntriesAdded / OnSubEntryAdded`. **[verified — decompiled]**
- `BattleLogExporter.ExportBattleLog(IEnumerable<IBattleLogData>)` walks that tree and writes
  the exact text format this repo's battle-log parser already
  inverts (phases → main entries → `- ` sub entries → `   • ` sub-strings, blank lines
  between phases). It exposes a static `event Action<string> OnExport`. **[verified — decompiled]**

=> The repo's parser is an exact inverse of the real exporter; no invented semantics.

### 1.2 Local disk: nothing useful

- `~/Library/Logs/pokemon/Pokemon TCG Live/Player.log` and the per-session
  `Game*.log` files under `~/Library/Application Support/com.pokemon.pokemontcgl` contain
  **only Unity engine exception noise** — no match data. **[verified — grepped]**
  - Why: `MatchService` logs every received match message via
    `RainierServiceLogger.Log(recvMessage.Print())` at `LOG` level, and the client does enable
    `LOG`, but the sink (`NetworkManager.RainierSdkLog`) is an **empty lambda** in the release
    build. Nothing reaches disk. **[verified — decompiled]**
- `config-cache/` (fetched from TPCi servers) includes `actionsTable_0.0.json` (a binary
  actionId/actionIndex/cardId table) and **227 `blog_loc_*` localization templates** used to
  render the log across locales. The parser's template-matcher can be grounded in these
  shipped keys. **[verified]**

### 1.3 One-way telemetry (not retrieval)

- Feature flag `Analytics_SendMatchOperationEvent: true` confirms the client **uploads**
  match-operation telemetry to Firebase (`project: pokemon-tcglive-release`) and Datadog.
  That stream flows *out* — it is not a source we can read from. **[verified]**

---

## 2. The wire (all observations live during real matches)

### 2.1 Endpoint map [verified — lsof + pcap]

| Role | Endpoint | Notes |
|---|---|---|
| API / match socket | `api.us-east-1.studio-prod.pokemon.com` (100.57.107.142, 34.237.132.170) | **single persistent TLS connection for the whole ~720s match** |
| Content CDN | `cdn.studio-prod.pokemon.com` (3.160.5.95, CloudFront) | bursts, persistent |
| Auth / WAF | `access.pokemon.com` (45.60.122.49, Imperva) | short-lived |
| Telemetry | `*.api.datadoghq.com` (3.233.158.x) + Firebase/Google | one-way |

### 2.2 Transport [verified — pcap + decrypted capture + decompiled]

- All peers are TLS 1.2/1.3 on 443. Certificates are **public PKI** (Amazon RSA 2048, GlobalSign).
- **No certificate pinning.** The only custom validation callback in managed code
  (`HttpLayer.DisableCertValidation`) *disables* checks, and only for the `IDE` dev stage
  (`AwsStage.VerifySslCert => true`). Unity's TLS (`UnityPlayer.dylib`, unitytls) builds its
  default CA set from `SystemRootCertificates.keychain` plus keychain trust settings
  (`kSecTrustSettingsResult`), so a CA with admin trust settings is accepted.
- REST: `POST /gameserver/v1/external/query` etc. Bodies are a small FlatBuffer envelope
  (query name) wrapping plain JSON (`{"query":"get-active-match-id",...}`).
- Match socket: `ClientWebSocket` → `wss://…/home10/v1/external/connect`, speaking **STOMP 1.2**.
  Each frame has a `pay:` header naming the FlatBuffer contract (`PlayerMessage`,
  `GameMessage`, `QueryMessage`, `HeartbeatPayload`, …).

### 2.3 System proxy: ignored [verified]

Pointing the macOS system HTTP/HTTPS proxy at mitmproxy and restarting the game produced
**zero** proxied flows from the game — its raw-socket/`ClientWebSocket` path bypasses
`networksetup` proxy settings. Symptom in-game: "no network connection can be found".

### 2.4 Per-process local capture: works [verified]

mitmproxy ≥ 10 on macOS can redirect a single process's traffic via a network extension,
avoiding both the proxy bypass and `/etc/hosts` edits:

```sh
sudo security add-trusted-cert -d -r trustRoot -k /Library/Keychains/System.keychain \
  ~/.mitmproxy/mitmproxy-ca-cert.pem
mitmdump --mode local:"Pokemon TCG Live" -w ~/ptcgl-local.flows
# approve "Mitmproxy Redirector" in System Settings → General → Login Items & Extensions →
# Network Extensions; then (re)launch the game
```

Result: every studio-prod REST call and the match WebSocket decrypt cleanly.
Gotchas: `systemextensionsctl list` must show `[activated enabled]` (not `waiting for user`);
`-w` only writes a WebSocket flow when it **closes** (quit the game), so stream live with a
`websocket_message` addon instead. Revert with
`sudo security delete-certificate -c mitmproxy /Library/Keychains/System.keychain`.

An earlier `/etc/hosts` + `mitmdump --mode reverse` attempt failed with "client does not
trust the proxy's certificate" — because the CA had **no trust settings**, not because of
client-side rejection (see TL;DR correction).

### 2.5 Match stream contents [verified — decoded live ranked match]

`PlayerMessage`/`GameMessage` frames carry a `ServerMessage` JSON:
`{messageID, messageType, matchID, accountID, operationID, messageIndex, compressedValue}`.
`compressedValue` is base64 of **gzip'd JSON** (`SharedSDKUtils.Compression`, `GZipStream`),
serialised by Newtonsoft with `$type` hints (e.g. `MatchLogic.SetMetaDataModification, MatchLogic`).
`messageType` is `SharedSDKUtils.MessageType`; it is absent on operation-result frames.

| messageType | Name | Contents |
|---|---|---|
| 9 | MatchCreated | players (`playerName`, `deckInfo`), `matchLogicVersion`, card/game data build dates |
| 8 | GameData | `gameRules`, `gameActions` |
| 7 | CardCache | one entry per distinct card across both decks: `cardSourceID` (e.g. `mee_14`), `cardName`, typing, stage |
| (none) | operation result | `playerOperation` (who/what/target), `actionModifications[]` (typed board deltas), `updatedEntities[]` (full entity snapshots incl. per-player `battleFlagCounts`), clocks |
| 16 / 11 | OPMatchInput / MatchInput | selection prompts and the player's/opponent's choices |
| 44 / 45 | MatchRequestReady / MatchSendReady | ready handshake |

**Both players' full decklists arrive at match start.** `MatchCreated.players[].deckInfo`
holds `cards` (`{cardSourceID: count}`, 60 total), `deckName`, `creationSource`, and
cosmetics (deck box, coin, sleeve) — for the **opponent as well as the local player**,
before turn one. The outgoing `BeginMatchmaking` carries only the local `deckID`. This is
hidden information delivered to the client: reading it mid-match would be cheating, which
further rules out shipping wire capture to players. Recorded post-match, it gives exact
opponent lists for archetype/meta analysis. **[verified — decoded live ranked match]**

The final operation carries `winner`, `GameEndReason`, and `win/lossGameEndReasonLocID`
(e.g. `match_results_victory_reason_opponent_concede`); the server then pushes a
`QueryMessage` `set-end-game-stats` — a clean match-over signal. This stream is the input the
client's `BattleLogTranslationPipelineBuilder` renders into the exported text, so the text log
should be reconstructable from it (and the stream is strictly richer). **[inferred — not yet
round-tripped against an exported log]**

=> **Verdict: the wire is fully readable with a locally trusted CA + per-process redirect.
Not shippable to players (root-CA install, network-extension approval, likely ToS issue),
but a complete, zero-click capture for personal/research use.**

---

## 3. The process (in-process capture)

### 3.1 The data is unquestionably reachable in-memory (if you were inside)

`MatchLogic.dll` + `TPCI.RainierClient.dll` decompile cleanly and expose the exact object graph:
`MatchEntity`, `MatchAction`, `MatchEvent`, `MatchOperation.DataObjects`, `BattleLog`, plus a
static `BattleLogExporter.OnExport` event — the natural hook point. IronTracks (Windows,
MelonLoader, GPL) proves the approach on the Windows build.

### 3.2 macOS build locked out every injection vector [verified]

- **Debugger attach**: `lldb -b -o "process attach ..."` → `attach failed (Not allowed to attach
  to process ...)`. taskgated denial.
- **Entitlements** (`codesign -d --entitlements`): only
  `com.apple.security.cs.disable-executable-page-protection` and `device.camera`. **No
  `get-task-allow`** (debugger), **no `allow-dyld-environment-variables`** (DYLD injection),
  **no `disable-library-validation`** (foreign dylib load).
- **Mono soft-debugger**: the bundled `libmonobdwgc-2.0.dylib` exports the debugger-agent
  symbols, but the executable has no `MONO_ENV_OPTIONS` / `--debugger-agent` plumbing to open a
  socket (`strings` on the binary → nothing).
- Signature: Developer ID Application (THE POKEMON COMPANY INTERNATIONAL, INC.),
  `flags=0x10000(runtime)` = **hardened runtime**.

To mount in-process capture on macOS you would have to **re-sign the app to add
`get-task-allow`** — i.e. doctor the game binary. That is (a) the very thing the project does
not want to distribute, (b) exactly what IronTracks does on Windows, and (c) a per-update
maintenance burden. **[verified — codesign + attach attempt + strings]**

### 3.3 Shipped debug knobs are dead in the release build [verified — decompiled]

| Knob (exists in source) | Release-build state |
|---|---|
| `CommandLineOptionsProvider.ReadCommandLineArguments()` (`serverEnvironment=` etc.) | **empty method** |
| `GameVersionInfo.SetActiveEnv(...)` | **empty stub** |
| `PlayerPrefs "restAddr" / "wsAddr"` (written by `ModifyRestAddr/ModifyWSAddr`) | **write-only** — no reader anywhere |
| DebugLayover `Server/Server Environment` | only `Use Mock for Matches` (→ mock client, not localdev) |
| `Stages.LOCAL_HTTP` / `IDE_HTTP` (plain HTTP, TLS off) | unreachable — no `envName` maps to them; `LOCAL`→`LOCAL_HTTPS` |
| `env_redirect_*` keys in remote `GameSettings.json` | live, but TPCi-controlled over HTTPS — not editable, and even `LOCAL` selects HTTPS |
| `HdgRemoteDebugRuntime.dll` (Unity remote inspector, TCP/UDP 12000) | compiled in and registered as a script, but never instantiated — nothing listens on 12000 |

---

## 4. Conclusions for PokeDojo

1. **Keep the Export→clipboard capture as the shipped path.** It is the only player-shareable
   source of battle logs on the macOS client, and it is already the least-invasive design
   (sidecar app, no game-file contact, no system trust changes).
2. **Player-driven capture overlay (supersedes the pasteboard-listener idea).** The app no
   longer clicks anything in the game (ToS §3(iii)). A capture tab anchored to the game window
   takes a pasted log, and a Continue shield — raised by read-only OCR of the results screen —
   covers Continue until the log is saved or skipped. See
   `docs/specs/battle-log-capture-overlay.md` and
   `docs/adr/0013-battle-log-capture-overlay-no-automation.md`.
3. **Hardening path B — template grounding.** Extract the 227 shipped `blog_loc_*` keys from
   `localization-cache/` into a template bundle for the battle-log parser, so locale additions
   and patch re-phrasings are verified against game-shipped data instead of hand-maintained
   regexes. (The bundle now ships inside `@dierkens.dev/ptcgl-battle-log-parser`; PokeDojo's
   own copy and its extraction tooling were retired in ADR 0014.)
4. **Wire capture is viable for personal/research use only.** Per-process mitmproxy capture
   (§2.4) yields the full structured match stream with zero clicks and a clean match-end
   signal. It is a poor fit to ship: it needs a user-installed root CA and network-extension
   approval, and intercepting game traffic is likely a ToS issue.
5. **Do not pursue** process attach, DYLD injection, or stage-redirect on the macOS build:
   each is closed at the OS/client layer, and every one breaks the "shareable with players,
   no game-file touching" requirement.

---

## 5. Dev-build / updater-channel hunt [verified — Oct 2026]

Q: is there a non-prod (dev/QA/beta) client build out there that plays like prod but skips the
CA-trust step? Short answer: **the infrastructure exists and is real, but every door to a
binary is access-controlled; no dev build is obtainable through the update channel.**

- **Updater is its own Unity Mono app** (`Updater.app`, versioned dirs `1.4.3/1.5.0`), takes
  real CLI args including `--manifestUrl` (not compiled out). Its baked config points at a
  **dev S3 bucket**: `https://s3-us-west-2.amazonaws.com/tpci-studio-dev-rainier/rainier/updater/StandaloneOSX/Manifest.json`. **[verified — decompiled]**
- **That dev-bucket manifest is `AccessDenied`** (403), and bucket listing is denied. Prod
  parallel `tpci-studio-prod-rainier` is 403 too (exists, locked).
- **Prod updater manifest IS public**: `https://cdn.studio-prod.pokemon.com/rainier/updater/StandaloneOSX/Manifest.json` → 200, pointing at
  `Contents.zip` (~210 MB, the updater's compressed client artifact). Non-prod paths
  (`rainier/updater/...Manifest.json` on `cdn.studio-dev/test/stable/sandbox/int.pokemon.biz`)
  all → **403** (CloudFront exists, objects locked).
- **No beta/PTB variant of the manifest path exists** (probed `Beta/`, `PTB/`, `publictest/`,
  `Manifest-Beta.json` on both prod CDN and dev S3 — all 403).
- Non-prod CDNs resolve to real CloudFront dists (`studio-dev` → `d11d0hi6362mqx.cloudfront.net`,
  `studio-test`, `studio-stable`, `studio-sandbox`, `studio-int`), confirming the environments
  physically exist — but every content object 403s without TPCi auth.

=> Even if a dev artifact were obtained, non-prod stages keep `VerifySslCert => true`
(`AwsStage`), so a QA client would still require CA trust for wire capture; only the
unreachable `LOCAL_HTTP`/`IDE_HTTP` stages are TLS-off. Conclusion: the "no-CA dev build"
does not exist in an obtainable form; the CA-trusted `mitmdump --mode local` capture remains
the personal/research wire option, and the player-shareable path stays the Export→clipboard
sidecar.

---

## Appendix — reproducibility

- Endpoint map: `lsof -nP -i -a -c "Pokemon TCG Live"`; pcap via
  `sudo tcpdump -i any -s 0 -nn -w ~/ptcgl-trace2.pcap`.
- Cert chains: parsed from full-snaplen pcap with a small pcapng/TLS reassembler
  (`pip`-free, hand-rolled); verified with `openssl x509`.
- Decompile: `dotnet tool install -g ilspycmd` + `ilspycmd <dll>.dll` against the installed
  assemblies in `/Applications/Pokemon TCG Live.app/Contents/Resources/Data/Managed/`
  (Homebrew dotnet needs `DOTNET_ROOT=$(brew --prefix dotnet)/libexec`). Key assemblies:
  `ClientNetworking`, `RainierClientSDK`, `SharedLogicUtils`, `MatchLogic`.
- Decrypted capture: see §2.4. Decode a saved flow with a `mitmdump -nr <flows> -s <addon>`
  `websocket_end` hook: strip the STOMP headers, cut the JSON object, base64-decode +
  gunzip `compressedValue`.
- Entitlements: `codesign -d --entitlements - /Applications/Pokemon TCG Live.app`.