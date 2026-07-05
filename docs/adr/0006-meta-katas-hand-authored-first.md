# ADR 0006: Meta Katas Hand-Authored Before Generation Pipeline

Meta-focused Katas (universal staples, tech pieces, archetype signatures) will be hand-authored as TypeScript seed files under `packages/db/src/seed/katas/`, following the existing scenario seed pattern. A future `kata-generator` transformer pipeline (mirroring `archetype-profiler`) is planned but explicitly deferred until the study loop is validated.

The alternative was to build the LLM-based generation pipeline first — the established pattern for content in this repo (`archetype-profiler`, `deck-identity-radar`, `play-like-a-pro-v2` all generate via LLM at transform time). We rejected building it first because: (1) the pipeline is ~2-3 weeks before a single Kata is playable, (2) we don't yet know which Kata shapes actually stick with the user, (3) hand-authoring 50 Katas takes ~10 focused hours and produces a validation signal, (4) authoring targets will be selected by a data-driven meta analysis script that is itself the first half of the future generation pipeline — so nothing built now is throwaway.

Trade-off accepted: manual authoring does not scale past ~100 Katas or survive weekly meta shifts without effort. Explicit trigger to build the generation pipeline: when hand-authoring becomes the bottleneck to keeping content current with tournament results.
