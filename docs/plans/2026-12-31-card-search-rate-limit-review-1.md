---
title: Rate-limit paid Card Search queries across Cloud Run instances (review 1 plan amendment)
status: superseded
date: 2026-12-31
Supersedes: docs/plans/2026-12-31-card-search-rate-limit.md
---

# Rate-limit paid Card Search queries across Cloud Run instances (review 1 plan amendment)

## Ticket

- Ticket: https://github.com/cdierkens/pokedojo/issues/630
- Worktree branch: `fix/630-card-search-rate-limit`
- Worktree path: `.worktrees/fix-630-card-search-rate-limit`
- Prior plan: `docs/plans/2026-12-31-card-search-rate-limit.md` (status superseded; approved 2026-12-31).
- Review report: `docs/reports/review-change-630-round-1.report.json` (fail/revise, confidence 87, accepted F1-F5).
- Human decision: Chris approved the IPv6 quota fix on 2026-12-31 in response to the F5 decision overview ("Follow recommendations").
- Problem: The base plan's IP bucket hashes the exact validated client IP. That survives IPv4 abuse and simple IPv4 spoofing, but IPv6 clients normally control a routed `/64` or larger prefix. Rotating source addresses inside one `/64` creates a fresh `ip_<hash>` bucket per address, so the 600/hour IP ceiling never trips and fresh anonymous uids can also mint uid buckets. The production and dev sites resolve AAAA records, so IPv6 ingress is live. Review round 1 accepted this as a plan/spec scope decision because the base spec required returning IPv6 verbatim.

## Intended outcome

- Canonicalize IP quota subjects before hashing: IPv4 stays exact, IPv4-mapped IPv6 folds to its IPv4 form, and IPv6 aggregates to its `/64` prefix.
- Keep the approved quota limits, charging points, UTC windows, TTL, uid precedence, fail-closed behavior, 429/503 handling, headers, logging redaction, and route IP extraction contract unchanged.
- Cover the IPv6 `/64` sharing and IPv4 separation with pure logic tests and Firestore emulator tests.

## Done criteria

- `packages/logic/src/card-function/quota.ts` exports `canonicalizeCardSearchQuotaIp(ip: string): string` with IPv4 exact, IPv6 `/64`, IPv4-mapped folding, and unchanged fallback for non-IP values such as `unknown` or `cli`.
- `packages/db/src/queries/card-search-quota-firestore.ts` hashes `bucket === "ip"` subjects after `canonicalizeCardSearchQuotaIp`; uid hashing is unchanged.
- Two IPv6 addresses in one `/64` share one quota document and limit; two IPv4 addresses remain separate; IPv4-mapped IPv6 and plain IPv4 share one quota document.
- Existing `clientIpForQuota` still returns the final validated `X-Forwarded-For` token verbatim (including IPv6); route tests keep that contract. Canonicalization happens at quota subject hashing, not in request parsing.
- `pnpm --filter @pokedojo/logic test`, targeted db tests, emulator quota tests, targeted web tests, `pnpm lint`, `pnpm typecheck`, `pnpm test`, scripts/infra typecheck pass.

## Scope and non-goals

In scope:

- Pure IP canonicalization helper in `packages/logic/src/card-function/quota.ts` plus exports and tests.
- Hash/subject canonicalization in `packages/db/src/queries/card-search-quota-firestore.ts` plus emulator coverage for `/64` sharing and IPv4 separation.
- Plan/spec amendment records and ticket updates.

Non-goals:

- Changing IPv4 limits, uid limits, window length, TTL retention, Firestore collection/schema, route `clientIpForQuota` return shape, 429/503 behavior, headers, logging, or paid-call charging rules.
- Prefix aggregation for IPv4 (no `/24` or NAT aggregation).
- IPv6 addresses beyond `/64` aggregation, zone identifiers, or firewall/edge changes.
- Changing route extraction to discard the validated raw IP before the context; hashing canonicalizes after extraction.

## Behavior and systems model

1. The route still extracts only the final `X-Forwarded-For` token, validates it with `node:net` `isIP`, and passes the validated value (or `unknown`) in `CardSearchQuotaContext.ip`.
2. The Firestore quota store still computes the IP doc ID with `hashCardSearchQuotaSubject("ip", ip)`. That function now canonicalizes the subject via `canonicalizeCardSearchQuotaIp(ip)` before hashing `${bucket}:${canonical}`.
3. IPv4 canonicalization returns the normalized dotted decimal address. IPv4-mapped IPv6 (`::ffff:a.b.c.d` or equivalent hex groups) returns that IPv4 form. Other valid IPv6 returns the first four 16-bit groups as lower-case minimal hex joined with `:` plus `::/64` (for example `2001:db8:0:0::/64`). Invalid/non-IP values plus `unknown` and `cli` return the trimmed input unchanged.
4. The uid bucket still hashes raw uid strings. The Firestore transaction, limits, retry calculation, TTL field, and route behavior are unchanged.
5. Two different host addresses in one `/64` therefore map to one `ip_<hash>` document and share one 600/hour limit; distinct IPv4 addresses and distinct `/64` prefixes remain distinct buckets.

## Approach and tradeoffs

Chosen approach: canonicalize IP subjects in the pure logic quota helper and apply it inside the db hash function before hashing. This makes every caller of `hashCardSearchQuotaSubject` and `makeFirestoreCardSearchQuotaStore` consistent, including tests and direct store use, while keeping request parsing and logging untouched.

Why it fits:

- The quota bucket identity is a policy concern; keeping canonicalization in `packages/logic` makes the key rule pure and independently testable.
- Hashing canonical subjects in `packages/db` ensures no caller can accidentally create per-address IPv6 buckets.
- IPv4-mapped IPv6 folding prevents a caller presenting a mapped form from bypassing the IPv4 bucket match.
- Leaving `clientIpForQuota` unchanged preserves the reviewed route extraction contract and existing XFF spoof mitigation.

Tradeoffs and risks:

- IPv6 clients sharing one `/64` (typically one subscriber or site) share the 600/hour bucket; this is the intended practical bound, lower than per-address buckets for large routed prefixes but still generous for normal interactive use.
- Zone-scoped IPv6 link-local forms are not valid public XFF inputs and fall back unchanged; they are not expected on Cloud Run.
- Canonicalization occurs after route validation; direct store callers with invalid IPs keep old behavior.

## Decisions

- Human-approved 2026-12-31: fix F5 IPv6 quota bypass before release by canonicalizing IP subjects to IPv6 `/64` and folding IPv4-mapped IPv6 to IPv4; supersedes the base spec's verbatim IPv6 subject behavior for hashing while preserving verbatim `clientIpForQuota` extraction.
- Routine agent decisions: implement pure `canonicalizeCardSearchQuotaIp` in logic; use it inside `hashCardSearchQuotaSubject` for bucket `ip` only; return trimmed input unchanged for non-IPv4/IPv6 values; keep all limits and route behavior unchanged.

## Rejected alternatives

- **Accept IPv6 exact-address limitation:** rejected because production/dev resolve AAAA and rotating a `/64` defeats both IP and uid bounds.
- **Aggregate IPv4 to `/24` too:** not requested; risks over-limiting shared networks and changes approved IPv4 behavior.
- **Canonicalize inside `clientIpForQuota` only:** leaves direct store/hash callers and emulator tests able to create per-address buckets; policy belongs in shared logic plus db hash.
- **Add a new IP-parsing dependency:** unnecessary; small pure IPv6 parser with tests has no dependency cost.
- **Change Firestore collection or TTL schema:** not needed; only the hashed doc IDs change for IPv6 subjects.

## Repo facts

- `apps/web/app/features/card-search/quota-subject.server.ts:5-13` validates only the final XFF token with `node:net` `isIP` and returns it verbatim (existing test expects `2001:DB8::1`).
- `packages/db/src/queries/card-search-quota-firestore.ts:22-28` hashes `${bucket}:${subject}` for doc IDs.
- `docs/reports/review-change-630-round-1.report.json` records F5 medium/escalate with confidence 70 and the IPv6 `/64` rotation path.
- `pokedojo.pro` and `dev.pokedojo.pro` resolve AAAA records (2001:4860:4802:... and Google Hosted AAAA).
- Current quota tests pass at head `f9333a6`: logic 679, db unit 372, db emulator 81 including 10 quota-store tests.

## Planning lenses

- **Lenses:** Data only (quota bucket identity/hash key canonicalization and emulator transaction behavior). No API shape, UI, or request extraction change; route `clientIpForQuota` remains verbatim validated final token.
- **Reused pieces:** `CardSearchQuotaContext`/quota constants/errors in `packages/logic/src/card-function/quota.ts`; `hashCardSearchQuotaSubject` and transactional quota store in `packages/db/src/queries/card-search-quota-firestore.ts`; existing emulator harness `scripts/with-firebase-emulators.sh`; existing web XFF extraction helper and tests unchanged.
- **Missing shared pieces:** no IP canonicalization helper exists. Add pure `canonicalizeCardSearchQuotaIp` in logic and apply it to `bucket === "ip"` inside the db hash function; this is mapped to the first implementation step in the review-1 spec. No shared helper for tracker or other callers is added because there is no second caller.

## Rollback and stop points

- Revert the canonicalization commits if a prefix-handling defect appears; existing IPv4/IPv6 exact hash documents remain valid for IPv4 and just stop matching newly hashed IPv6 docs (TTL removes old docs).
- Stop if canonicalization changes IPv4 identity, changes uid hashing, breaks existing route XFF extraction tests, or emulator tests show `/64` addresses do not share a transaction bucket.

## Open gaps

None.
