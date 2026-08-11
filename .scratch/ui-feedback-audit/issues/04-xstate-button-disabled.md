# 04 — Disable XState answer buttons after first tap

**What to build:** All answer/action buttons in the four Dojo player components disable immediately on first click to prevent duplicate XState events. Uses the native `disabled` attribute (no Button component dependency since these are raw buttons). After the first tap, no subsequent clicks can fire `ANSWER` or other XState events until the machine transitions to a new state.

**Blocked by:** None — can start immediately.

**Status:** ready-for-agent

- [ ] `TrueFalsePlayer.tsx` — True/False answer buttons disable after click
- [ ] `QuizPlayer.tsx` — quiz choice buttons disable after a choice is made
- [ ] `SequencingPlayer.tsx` — Place/Remove/Submit buttons disable appropriately during transitions
- [ ] `GymLeaderPlayer.tsx` — action choice buttons disable after click
- [ ] Buttons re-enable when machine transitions back to a state where input is expected
- [ ] Visual: disabled state matches existing `disabled:opacity-50 disabled:cursor-not-allowed` pattern
