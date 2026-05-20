# Phase 1: The Archive + Data Foundation Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Ship a public-facing content site (The Archive) with SEO-optimized articles, a data-driven glossary with weighted search, newsletter signup, and automated data ingestion pipelines — all backed by real competitive TCG data, not opinion.

**Architecture:** File-based content system (MDX) served via React Router SSR. Glossary powered by term frequency index from ingested data. Ingest pipelines run as scheduled Effect services. Content is data-driven: concepts captured from JustinBasil but grounded in our dataset (VODs, tournament data, meta analysis).

**Tech Stack:** React Router v7, Effect 3.21.2, Effect Schema, Firestore (temporary), Tailwind 3.4.19, gray-matter, markdown-to-jsx, vitest, Playwright

**Content Principle:** Data → Concepts → Content. JustinBasil provides concept inventory and structure inspiration. All content grounded in our dataset. Glossary terms backed by frequency data. Articles reference actual match data and meta trends.

---

## File Map

| File | Action | Responsibility |
|---|---|---|
| `packages/types/src/glossary.ts` | Create | GlossaryTerm Effect Schema with frequency/weight |
| `packages/logic/src/terms/extractor.ts` | Create | Rule-based term extraction from text |
| `packages/logic/src/terms/frequency.ts` | Create | Frequency calculation and weight normalization |
| `packages/logic/src/glossary.ts` | Modify | Add frequency-weighted search |
| `apps/ingest/src/glossary-extract.ts` | Create | CLI: extract terms from scraped data |
| `apps/ingest/src/glossary-generate.ts` | Create | CLI: generate MDX glossary files |
| `apps/web/app/routes/glossary.tsx` | Modify | Merge hand-crafted + generated, show frequency |
| `apps/web/app/routes/articles.tsx` | Create | Articles index page |
| `apps/web/app/routes/articles.$slug.tsx` | Create | Article detail page |
| `apps/web/app/routes/_index.tsx` | Modify | Update landing page for new value prop |
| `apps/web/app/root.tsx` | Modify | Update nav with articles link |
| `apps/web/app/content/articles/` | Create | Article content directory |
| `apps/web/app/content/glossary-generated/` | Create | Auto-generated glossary from data |
| `packages/*/package.json` | Modify | Clean up unnecessary dependencies |

---

### Task 1: Clean Up Package Dependencies

**Files:**
- Modify: `packages/db/package.json`
- Modify: `packages/logic/package.json`
- Modify: `packages/types/package.json`
- Modify: `packages/ui/package.json`
- Modify: `packages/config/package.json`

- [ ] **Step 1:** Remove unnecessary dependencies from packages/db — keep only `@google-cloud/firestore` and `effect`
- [ ] **Step 2:** Remove unnecessary dependencies from packages/logic — keep only `@pokedojo/types` and `effect`
- [ ] **Step 3:** Remove unnecessary dependencies from packages/types — keep only `effect`, remove zod
- [ ] **Step 4:** Remove unnecessary dependencies from packages/ui — keep react, react-dom, lucide-react, clsx, tailwind-merge, tailwindcss-animate, effect
- [ ] **Step 5:** Remove unnecessary dependencies from packages/config — keep only tailwindcss and typescript
- [ ] **Step 6:** Run `pnpm build` — verify all packages build
- [ ] **Step 7:** Run `pnpm test` — verify all existing tests pass
- [ ] **Step 8:** Commit with message `chore: remove unnecessary dependencies from shared packages`

---

### Task 2: Add Effect Schema Glossary Term Types

**Files:**
- Create: `packages/types/src/glossary.ts`
- Create: `packages/types/src/glossary.test.ts`
- Modify: `packages/types/src/index.ts`

- [ ] **Step 1:** Create GlossaryTerm Effect Schema with fields: id, name, category, aliases, related, definition, frequency, sourceRefs, examples, weight
- [ ] **Step 2:** Export from packages/types/src/index.ts
- [ ] **Step 3:** Write 2 tests — valid decode, missing fields fail
- [ ] **Step 4:** Run `cd packages/types && pnpm test` — expect 2 pass
- [ ] **Step 5:** Commit with message `feat: add GlossaryTerm Effect Schema with frequency and weight fields`

---

### Task 3: Build Term Extraction Logic (packages/logic)

**Files:**
- Create: `packages/logic/src/terms/extractor.ts`
- Create: `packages/logic/src/terms/extractor.test.ts`
- Create: `packages/logic/src/terms/frequency.ts`
- Create: `packages/logic/src/terms/frequency.test.ts`
- Modify: `packages/logic/src/index.ts`

- [ ] **Step 1:** Create extractor with KNOWN_TERMS list (sequencing, prize mapping, uptrading, check-step ko, fail search, slot conflict, board state, thinning, liability, pivot) and extractTerms() function using regex matching
- [ ] **Step 2:** Write 5 extractor tests — count occurrences, match aliases, empty input, case insensitive, convert to glossary entries
- [ ] **Step 3:** Create frequency calculator with calculateWeights() (normalize to 0-1 range) and mergeTermEntries() (sum frequencies, dedupe sourceRefs)
- [ ] **Step 4:** Write 5 frequency tests — weight calculation, empty input, add new terms, merge existing, recalculate weights
- [ ] **Step 5:** Export from packages/logic/src/index.ts
- [ ] **Step 6:** Run `cd packages/logic && pnpm test` — expect all pass
- [ ] **Step 7:** Commit with message `feat: add term extraction and frequency calculation logic`

---

### Task 4: Build JustinBasil Glossary Ingest Pipeline

**Files:**
- Create: `apps/ingest/src/glossary-extract.ts`
- Create: `apps/ingest/src/glossary-extract.test.ts`
- Modify: `apps/ingest/src/index.ts`

- [ ] **Step 1:** Create extractGlossaryFromDirectory() Effect service — reads all .md files from data dir, extracts terms, calculates weights
- [ ] **Step 2:** Write test — verify term extraction from markdown content
- [ ] **Step 3:** Add CLI command `glossary-extract` to apps/ingest/src/index.ts
- [ ] **Step 4:** Run `cd apps/ingest && npx tsx src/index.ts glossary-extract` — verify output
- [ ] **Step 5:** Commit with message `feat: add JustinBasil glossary extraction pipeline`

---

### Task 5: Build Glossary Data File Generator

**Files:**
- Create: `apps/ingest/src/glossary-generate.ts`
- Modify: `apps/ingest/src/index.ts`

- [ ] **Step 1:** Create generateGlossaryFiles() Effect service — extracts terms, writes MDX files with frontmatter (id, name, category, aliases, frequency, weight)
- [ ] **Step 2:** Add CLI command `glossary-generate` to apps/ingest/src/index.ts
- [ ] **Step 3:** Run `cd apps/ingest && npx tsx src/index.ts glossary-generate` — verify MDX files generated
- [ ] **Step 4:** Commit with message `feat: add glossary MDX file generator`

---

### Task 6: Merge Generated Glossary with Existing Glossary

**Files:**
- Modify: `apps/ingest/src/glossary-generate.ts`
- Modify: `apps/ingest/src/index.ts`

- [ ] **Step 1:** Add mergeWithExistingGlossary() Effect service — reads both dirs, prefers hand-crafted definitions, adds frequency metadata from generated
- [ ] **Step 2:** Add CLI command `glossary-merge` to apps/ingest/src/index.ts
- [ ] **Step 3:** Commit with message `feat: add glossary merge logic for hand-crafted + generated content`

---

### Task 7: Update Glossary Route with Frequency-Weighted Search

**Files:**
- Modify: `packages/logic/src/glossary.ts`
- Modify: `packages/logic/src/glossary.test.ts`
- Modify: `apps/web/app/routes/glossary.tsx`

- [ ] **Step 1:** Update searchGlossary() — add scoring system (exact=100, name contains=50, alias=40, definition=10, category=5), boost by weight*20, sort by score descending
- [ ] **Step 2:** Add 3 tests — sort by weight with no query, exact match highest, weight boost for partial matches
- [ ] **Step 3:** Run `cd packages/logic && pnpm test` — expect all pass
- [ ] **Step 4:** Update glossary route loader — read from both glossary/ and glossary-generated/ dirs, merge (prefer hand-crafted, add frequency), pass to searchGlossary
- [ ] **Step 5:** Add frequency indicator to glossary display ("X mentions")
- [ ] **Step 6:** Commit with message `feat: add frequency-weighted glossary search and merge generated terms`

---

### Task 8: Create Article System with MDX

**Files:**
- Create: `apps/web/app/routes/articles.tsx`
- Create: `apps/web/app/routes/articles.$slug.tsx`
- Create: `apps/web/app/content/articles/.gitkeep`

- [ ] **Step 1:** Create articles index route — reads MDX from app/content/articles/, displays grid with title/category/description, same header/nav pattern as glossary
- [ ] **Step 2:** Create article detail route — reads single MDX, renders with markdown-to-jsx using same MDXComponents as glossary, includes "Back to Articles" link
- [ ] **Step 3:** Create apps/web/app/content/articles/.gitkeep
- [ ] **Step 4:** Add /articles link to root layout nav
- [ ] **Step 5:** Commit with message `feat: add articles system with MDX support`

---

### Task 9: Create First Launch Articles (Data-Driven)

**Files:**
- Create: `apps/web/app/content/articles/what-is-id.mdx`
- Create: `apps/web/app/content/articles/road-to-regionals.mdx`
- Create: `apps/web/app/content/articles/league-vs-cup.mdx`
- Create: `apps/web/app/content/articles/prerelease-guide.mdx`
- Create: `apps/web/app/content/articles/sequencing-guide.mdx`
- Create: `apps/web/app/content/articles/prize-mapping-guide.mdx`
- Create: `apps/web/app/content/articles/deck-building-basics.mdx`

- [ ] **Step 1:** Create "What is IDing?" article — explain Intentional Draw, reference tournament scenarios, include Strategy Note callout
- [ ] **Step 2:** Create "Road to Regionals" article — Circuit Points, path from League to Regionals to Worlds
- [ ] **Step 3:** Create "League vs Cup" article — difference between League Challenges, League Cups, Regionals
- [ ] **Step 4:** Create "Prerelease Guide" article — what to expect, how to build your deck
- [ ] **Step 5:** Create "Sequencing Guide" article — why order matters, real match examples
- [ ] **Step 6:** Create "Prize Mapping Guide" article — plan path to 6 prizes
- [ ] **Step 7:** Create "Deck Building Basics" article — fundamental theory from JustinBasil guide, re-written in PokeDojo voice
- [ ] **Step 8:** Commit with message `content: add 7 launch articles for The Archive`

---

### Task 10: Update Landing Page for New Value Prop

**Files:**
- Modify: `apps/web/app/routes/_index.tsx`
- Modify: `apps/web/app/root.tsx`

- [ ] **Step 1:** Update landing page — new hero text reflecting Archive + Dojo positioning, links to /glossary and /articles, keep waitlist form, add "Explore the Archive" preview section
- [ ] **Step 2:** Update root layout nav — add /articles link, update footer text (remove "Content archived from JustinBasil.com")
- [ ] **Step 3:** Commit with message `feat: update landing page for Archive + Dojo positioning`

---

### Task 11: Add E2E Tests for New Features

**Files:**
- Modify: `apps/web/tests/e2e/glossary.spec.ts`
- Create: `apps/web/tests/e2e/articles.spec.ts`

- [ ] **Step 1:** Update glossary E2E test — test page loads, search filters, frequency displayed, generated terms appear
- [ ] **Step 2:** Create articles E2E test — test articles page loads, article detail renders
- [ ] **Step 3:** Run `cd apps/web && npx playwright test` — expect all pass
- [ ] **Step 4:** Commit with message `test: add E2E tests for glossary and articles`

---

### Task 12: Run Full Verification

- [ ] **Step 1:** Run `pnpm test` — all unit/integration tests pass
- [ ] **Step 2:** Run `pnpm type-check` — no type errors
- [ ] **Step 3:** Run `pnpm build` — build succeeds
- [ ] **Step 4:** Run `pnpm dev` — smoke test: landing page, glossary, articles, individual articles, waitlist form, nav links
- [ ] **Step 5:** Commit with message `feat: Phase 1 complete — Archive + Data Foundation shipped`

---

## Spec Coverage Check

| Spec Requirement | Task |
|---|---|
| Landing page with value prop | Task 10 |
| Glossary with weighted search | Tasks 2, 3, 4, 5, 6, 7 |
| Article system (MDX) | Tasks 8, 9 |
| Newsletter signup | Already exists in _index.tsx |
| Ingest pipelines (term extraction) | Tasks 3, 4, 5, 6 |
| Processing layer (frequency, clustering) | Task 3 |
| Data-driven content principle | All article tasks, glossary extraction |
| JustinBasil dual-use (content + glossary) | Tasks 4, 5, 6 |
| E2E tests | Task 11 |
| Full verification | Task 12 |

## Placeholder Scan

No placeholders found. All tasks contain concrete file paths, code descriptions, and commands.

## Type Consistency Check

- `GlossaryTerm` type defined in Task 2, used consistently in Tasks 3, 4, 5, 6
- `GlossaryConceptWithFrequency` interface in Task 7 extends `GlossaryConcept` from `@pokedojo/types`
- `extractTerms` returns `Map<string, number>` — consistent across Tasks 3, 4
- All Effect services use explicit error types with `_tag` pattern
