## Summary

<!-- Brief description of what this PR does -->

## Changes

- <!-- List key changes -->

## Verification

<!-- REQUIRED: Every PR must deliver a vertical slice of observable value.
If nothing behaves differently after this merges, the work isn't sliced right.

"Observable" means ANY of:
- A user sees something new/different
- A system produces different output (new data, different API response, changed pipeline results)
- An operator sees new metrics, logs, or alerts
- A developer gets a new error message, CLI output, or DX improvement

Ask yourself: "What behaves differently after this merges?"

If your answer is "nothing, I just moved code around" — re-slice the work so this PR
includes the wiring that makes the new code actually run.

Examples:
- Pipeline: "Ran dispatch → 215 card units created in Firestore → worker processed 215/215"
- UI: Screenshot of the new component rendering real data
- API: curl showing the new endpoint response
- CI/DX: "This PR itself triggered the new verification gate (see failed run → fixed)"

PRs that only rearrange internals without changing behavior are not mergeable. -->

## Testing

- [ ] CI passes (typecheck, lint, test)
- [ ] Verification describes what behaves differently after merge
