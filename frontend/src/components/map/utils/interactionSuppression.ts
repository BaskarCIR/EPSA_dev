let suppressed = false;

export function setInteractionsSuppressed(value: boolean) {
  suppressed = !!value;
  try {
    const evt = new CustomEvent('epsa:interaction-suppressed', { detail: { suppressed } });
    window.dispatchEvent(evt);
  } catch {
    // no-op if CustomEvent/window not available
  }
}

export function areInteractionsSuppressed(): boolean {
  return suppressed;
}


