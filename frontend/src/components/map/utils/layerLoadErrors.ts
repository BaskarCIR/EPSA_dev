import { toast } from 'sonner';

const lastToastAtByLayer: Record<string, number> = {};
const TOAST_COOLDOWN_MS = 12_000;

/** User-visible feedback for WFS/layer fetch failures (debounced per layer). */
export function notifyLayerLoadError(layerLabel: string, error: unknown): void {
  if (error instanceof DOMException && error.name === 'AbortError') return;
  const now = Date.now();
  if (lastToastAtByLayer[layerLabel] && now - lastToastAtByLayer[layerLabel] < TOAST_COOLDOWN_MS) {
    return;
  }
  lastToastAtByLayer[layerLabel] = now;
  toast.error(`Could not load ${layerLabel} layer data`);
}
