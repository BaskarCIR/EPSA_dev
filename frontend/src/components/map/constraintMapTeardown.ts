/**
 * Take constraint-map layers and sources off the Mapbox style.
 *
 * Mapbox refuses to drop a source while any layer still references it, and the
 * constraint layers are created in three different places: the monolithic
 * repaint, the per-type streaming painter, and buildable's extra outline (which
 * the two painters even name differently). Every teardown here reads the layer
 * set off the live style instead of a list maintained by hand, because a list
 * that falls behind the painter throws and aborts the rest of the teardown.
 */

type AnyMap = {
  getStyle?: () => { layers?: Array<{ id: string; source?: unknown }>; sources?: Record<string, unknown> } | undefined;
  getLayer?: (id: string) => unknown;
  removeLayer?: (id: string) => void;
  getSource?: (id: string) => unknown;
  removeSource?: (id: string) => void;
  // Narrowed to the one property this module sets: mapbox-gl types this
  // generically over the layout spec, and a looser signature here is not
  // assignable from the real Map.
  setLayoutProperty?: (id: string, name: 'visibility', value: 'visible' | 'none') => unknown;
};

const CONSTRAINT_PREFIX = 'constraint-';

function readStyle(map: AnyMap | null | undefined) {
  if (!map?.getStyle) return undefined;
  try {
    return map.getStyle();
  } catch {
    // Style is mid-swap; nothing is attached yet.
    return undefined;
  }
}

/** A layer belongs to the constraint map if it or its source is one of ours. */
function isConstraintLayer(layer: { id: string; source?: unknown }): boolean {
  return (
    layer.id?.startsWith(CONSTRAINT_PREFIX) ||
    (typeof layer.source === 'string' && layer.source.startsWith(CONSTRAINT_PREFIX))
  );
}

function removeLayerSafe(map: AnyMap, layerId: string): void {
  try {
    if (map.getLayer?.(layerId)) map.removeLayer?.(layerId);
  } catch {
    // style may be mid-update
  }
}

function removeSourceSafe(map: AnyMap, sourceId: string): void {
  try {
    if (map.getSource?.(sourceId)) map.removeSource?.(sourceId);
  } catch {
    // style may be mid-update
  }
}

/** Remove every layer currently drawing from `sourceId`, so it can be dropped. */
export function removeLayersUsingSource(map: AnyMap | null | undefined, sourceId: string): void {
  const style = readStyle(map);
  if (!style || !map) return;

  for (const layer of style.layers ?? []) {
    if (layer.source !== sourceId) continue;
    removeLayerSafe(map, layer.id);
  }
}

/**
 * Take the whole constraint map off the style: the monolithic stack, the
 * per-type streaming sources and buildable's separate source, in one pass.
 */
export function removeAllConstraintLayers(map: AnyMap | null | undefined): void {
  const style = readStyle(map);
  if (!style || !map) return;

  for (const layer of style.layers ?? []) {
    if (!isConstraintLayer(layer)) continue;
    removeLayerSafe(map, layer.id);
  }

  for (const sourceId of Object.keys(style.sources ?? {})) {
    if (!sourceId.startsWith(CONSTRAINT_PREFIX)) continue;
    removeSourceSafe(map, sourceId);
  }
}

/**
 * Show or hide the constraint map without detaching it.
 *
 * The constraint layers belong to the Constraint Map step; the later wizard
 * steps draw their own geometry and should not have the constraints sitting
 * underneath. Toggling visibility rather than removing keeps the sources in
 * place, so stepping back does not have to refetch or repaint.
 */
export function setConstraintMapLayersVisible(
  map: AnyMap | null | undefined,
  visible: boolean,
): void {
  const style = readStyle(map);
  if (!style || !map) return;

  const visibility = visible ? 'visible' : 'none';
  for (const layer of style.layers ?? []) {
    if (!isConstraintLayer(layer)) continue;
    try {
      if (map.getLayer?.(layer.id)) {
        map.setLayoutProperty?.(layer.id, 'visibility', visibility);
      }
    } catch {
      // style may be mid-update
    }
  }
}
