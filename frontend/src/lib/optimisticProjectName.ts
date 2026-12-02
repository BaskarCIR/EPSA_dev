/**
 * Captures the server-truth name before an optimistic UI update.
 * Used by debounced Firebase saves so rollback restores the prior value.
 */
export function captureNameBeforeOptimisticUpdate(
  currentName: string,
  nextName: string
): { optimisticName: string; previousName: string } {
  return {
    optimisticName: nextName,
    previousName: currentName,
  };
}

/** Restores project name after a failed Firebase save (see ReportPage). */
export function rollbackProjectNameOnSaveFailure<T extends { projectName: string }>(
  data: T | null,
  previousName: string
): T | null {
  return data ? { ...data, projectName: previousName } : null;
}
