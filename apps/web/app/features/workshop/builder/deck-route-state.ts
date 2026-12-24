export interface DiscardPlan {
  readonly applyDraft: boolean;
  readonly clearPendingContinue: boolean;
  readonly clearPendingDiscardTab: boolean;
  readonly clearPendingTab: boolean;
  readonly navigateTab: "build" | "track" | null;
  readonly resetBlockedBlocker: boolean;
}

export function planDiscardDuringSave(input: {
  readonly isSaving: boolean;
  readonly pendingTab: "build" | "track" | null;
}): DiscardPlan {
  if (input.isSaving) {
    return {
      applyDraft: false,
      clearPendingContinue: true,
      clearPendingDiscardTab: true,
      clearPendingTab: true,
      navigateTab: null,
      resetBlockedBlocker: true,
    };
  }
  return {
    applyDraft: true,
    clearPendingContinue: true,
    clearPendingDiscardTab: false,
    clearPendingTab: true,
    navigateTab: input.pendingTab,
    resetBlockedBlocker: false,
  };
}
