# Battle-log capture stays on the Export→clipboard pipeline

> **Moved (2026-10-12):** the capture app now lives in [cdierkens/ptcgl-battle-log-capture](https://github.com/cdierkens/ptcgl-battle-log-capture). This document is history; that repo's specs and ADRs are current.

**Status:** accepted · amended by `0013-battle-log-capture-overlay-no-automation.md` (player-driven paste overlay replaces the pasteboard-listener hardening item)

PTCG Live's macOS client renders battle logs from an in-memory tree and exposes them to the
system clipboard via its Export button — there is no disk log, no server-side store, and no
queryable match history. We evaluated every alternative capture plane (wire MITM incl.
per-process `mitmdump --mode local` with a trusted root CA, in-process attach/DYLD/modding,
non-prod updater-channel/dev builds) and all but the clipboard path are closed or unsuitable:
wire is research-only (root-CA install, network-extension approval, likely ToS), and the
process is locked down by hardened runtime. Decision: ship battle-log capture as the
game's Export→clipboard flow observed by a sidecar app, and harden that pipeline (passive
pasteboard listener + template bundles regenerated from the 227 shipped `blog_loc_*` keys).
Full evidence: `docs/research/ptcgl-battle-data-capture.md`.