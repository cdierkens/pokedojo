---
title: Rate-limit paid Card Search queries across Cloud Run instances (review 1)
status: superseded
date: 2026-12-31
Supersedes: docs/specs/2026-12-31-card-search-rate-limit.md
---

# Rate-limit paid Card Search queries across Cloud Run instances (review 1)

## Source

- Ticket: https://github.com/cdierkens/pokedojo/issues/630
- Plan: `docs/plans/2026-12-31-card-search-rate-limit-review-1.md` (status active; approved 2026-12-31).
- Review report: `docs/reports/review-change-630-round-1.report.json` (fail/revise 87; F1-F4 fixed, F5 IPv6 `/64` scope decision).
- Human decision: Chris replied "Follow recommendations" on 2026-12-31 approving the IPv6 `/64` canonicalization amendment.
- Prior spec: `docs/specs/2026-12-31-card-search-rate-limit.md` (status superseded).
- Glossary and ADRs: None new.

## Change summary

Add pure IP subject canonicalization before hashing quota bucket subjects. IPv4 remains exact, IPv4-mapped IPv6 folds to IPv4, and IPv6 aggregates to its `/64` prefix. Keep all existing limits, charging, TTL, route extraction, errors, headers, and log behavior unchanged.

## Code touchpoints

### `packages/logic/src/card-function/quota.ts`

- Export `canonicalizeCardSearchQuotaIp(ip: string): string`:
  - Trim surrounding whitespace.
  - If the trimmed value is a strict IPv4 dotted-quad (four decimal octets 0..255; each octet `0` or non-zero-leading 1-3 digits, so `192.168.001.001` and `01.2.3.4` are invalid), return normalized dotted decimal (e.g. `203.0.113.9`).
  - If the trimmed value is a valid IPv6 address (supports `::` compression, upper/lower hex, and trailing dotted IPv4 form such as `::ffff:203.0.113.9` or `2001:db8::203.0.113.9`; no zone identifiers and no enclosing brackets):
    - If it is IPv4-mapped (`bytes[0..9] == 0` and `bytes[10..11] == 0xff 0xff`), return the dotted IPv4 form of bytes 12..15.
    - Otherwise return `${first four 16-bit groups as lower-case minimal hex joined by ":"}::/64`, e.g. `2001:DB8:0000:0000::1` -> `2001:db8:0:0::/64`. Host bits after the first 64 bits are ignored.
  - If the value is not a valid IPv4 or IPv6 (including `unknown`, `cli`, empty string, zone-scoped IPv6 `fe80::1%eth0`, bracketed IPv6 `[2001:db8::1]`, leading-zero IPv4 `192.168.001.001`, malformed IPv6 such as `2001:db8::1::2`, `2001:db8:1:2:3:4:5:6:7`, `2001:db8::12345`, `10000::1`, `gggg::1`, and out-of-range IPv4 `256.1.1.1`), return the trimmed input unchanged.
  - No new dependencies; pure function in logic.
- Export `canonicalizeCardSearchQuotaIp` from `packages/logic/src/card-function/index.ts` (re-exported by root logic index).

### `packages/db/src/queries/card-search-quota-firestore.ts`

- Import `canonicalizeCardSearchQuotaIp` from `@pokedojo/logic`.
- In `hashCardSearchQuotaSubject(bucket, subject)`:
  - `const canonicalSubject = bucket === "ip" ? canonicalizeCardSearchQuotaIp(subject) : subject;`
  - Compute digest with `createHash("sha256").update(`${bucket}:${canonicalSubject}`).digest("hex")`.
  - Return `${bucket}_${digest}` as before.
- Do not change collection name, document fields, `expireAt`, transaction limits, error mapping, or `hashCardSearchQuotaSubject` signature.

### Unchanged behavior

- `apps/web/app/features/card-search/quota-subject.server.ts` stays unchanged: `clientIpForQuota` still returns the final trimmed `X-Forwarded-For` token verbatim when valid, or `unknown`. Existing test `IPv6 final returns IPv6` remains valid.
- Route loader/context, 429/503 responses, route headers, log redaction, quota limits (60 uid / 600 ip), UTC window helpers, TTL resource, and CLI context stay unchanged.

## Test cases

1. `packages/logic/src/card-function/quota.test.ts` add canonicalization cases:
   - IPv4 exact `203.0.113.9` unchanged and whitespace trimmed.
   - IPv4-mapped `::ffff:203.0.113.9` and hex form `::ffff:cb00:7109` canonicalize to `203.0.113.9`; uppercase mapped too.
   - Two IPv6 addresses in same `/64` (`2001:db8:1:2::1`, `2001:db8:1:2:ffff:1234:5678:9abc`) both return `2001:db8:1:2::/64`.
   - Different `/64` (`2001:db8:1:3::1`) returns different canonical string.
   - Uppercase/uncompressed IPv6 (`2001:DB8:0000:0000::1`) canonicalizes to `2001:db8:0:0::/64`; trailing IPv4 form `2001:db8::203.0.113.9` returns `2001:db8:0:0::/64`; valid high-hextet `9999::1` returns `9999:0:0:0::/64`.
   - `unknown`, `cli`, empty, whitespace-only, `192.168.001.001` / `01.2.3.4`, `256.1.1.1`, `1.2.3`, `fe80::1%eth0`, `[2001:db8::1]`, `2001:db8::1::2`, `2001:db8:1:2:3:4:5:6:7`, `2001:db8::12345`, `10000::1`, and `gggg::1` return the trimmed input unchanged (e.g. `"  unknown  "` -> `"unknown"`; `" 192.168.001.001 "` -> `"192.168.001.001"`).
2. `packages/db/src/queries/card-search-quota-firestore.emulator.test.ts` add:
   - Hash identity and unchanged legacy digests: exact digest assertions `hashCardSearchQuotaSubject("uid", "raw-uid") === "uid_8f8c3e3578e2f3c62dbf3938812bb5ee16683941918bf3b267edecb9de1ed52e"`, `hashCardSearchQuotaSubject("ip", "203.0.113.9") === "ip_c22db0284eb367261a5817173dc93d13d025906eea0d5268877045392e124049"`, and `hashCardSearchQuotaSubject("uid", "::ffff:203.0.113.9") === "uid_836a18f7457edf65b890dc86e1f8fcaa4eaba14c685ca1e33706c9c8f7fffe1d"` proving uid hashing is not canonicalized. `hashCardSearchQuotaSubject("ip", "2001:db8:1:2::1")` equals same for `"2001:db8:1:2::9999"`, `"2001:DB8:0001:0002::1"`, and `"2001:db8:1:2::203.0.113.9"`; `hashCardSearchQuotaSubject("ip", "203.0.113.9")` equals same for `"::ffff:203.0.113.9"` and `"::ffff:cb00:7109"`; two different IPv4 addresses have different doc IDs; two IPv6 addresses in different `/64` have different doc IDs.
   - Store shared `/64` limit: seed the hashed `/64` document with count 599 for current window; consume `ipA = 2001:db8:1:2::1` -> allowed and count 600; consume `ipB = 2001:db8:1:2::abcd` -> fails `CardSearchQuotaExceededError` bucket `ip`, count stays 600.
   - Store IPv4 separation and mapped folding: consume IPv4 `203.0.113.9` and mapped `::ffff:203.0.113.9` both into one bucket count 2; separate IPv4 `203.0.113.10` creates separate bucket count 1.
3. Existing tests remain passing: quota-subject route extraction including verbatim IPv6, route 429/503/headers/count=1/log redaction, CardFunctionSearch charging/error propagation, logic quota contract, emulator existing 10 tests.
4. Existing F1-F4 fixes remain intact (dual-bucket IP limit, IP window reset, top-level ruleset error, TTL comment placement).

## Verification commands

- `pnpm --filter @pokedojo/logic test` -> all logic tests pass including canonicalization.
- `pnpm --filter @pokedojo/db exec vitest run src/queries/card-function-search-live.test.ts src/queries/card-function-search.integration.test.ts` -> 49 pass.
- `pnpm --filter @pokedojo/db test` -> all db unit tests pass.
- `bash scripts/with-firebase-emulators.sh pnpm --filter @pokedojo/db test:integration` -> emulator tests including new IPv6 `/64` shared-bucket and IPv4/mapped cases pass.
- `pnpm --filter web exec vitest run app/features/card-search/quota-subject.server.test.ts app/features/card-search/card-search-route.test.ts app/features/card-search/card-search-route-response.test.ts` -> 30 pass.
- `pnpm --filter @pokedojo/scripts typecheck`, `pnpm --filter infra typecheck`, `pnpm lint`, `pnpm typecheck`, `pnpm test` -> pass.
- `git diff --check` clean; scope diff only expected logic/db/tests/docs files.

## Docs and generated updates

- Active plan review-1 and spec review-1; base plan/spec marked superseded. Ticket #630 records decision/fix and next review round. No generated files.

## Rollback and stop points

- Revert canonicalization commits; IPv4 behavior and all other quota behavior remain intact.
- Stop if IPv4 hashing changes, uid hashing changes, route `clientIpForQuota` test breaks, or emulator tests show `/64` addresses land in separate documents or `::ffff:` mapped addresses create a separate bucket.

## Open gaps

None.
