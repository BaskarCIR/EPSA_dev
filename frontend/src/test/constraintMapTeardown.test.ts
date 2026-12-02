/**
 * Teardown of the constraint map's Mapbox layers and sources.
 *
 * Regression cover for the production error
 *   Source "constraint-source" cannot be removed while layer
 *   "constraint-waterBodies-layer" is using it
 * which came from a hand-maintained layer-id list falling behind the painter.
 */

import { describe, expect, it } from 'vitest';

import {
  removeAllConstraintLayers,
  removeLayersUsingSource,
  setConstraintMapLayersVisible,
} from '@/components/map/constraintMapTeardown';

type Layer = { id: string; source?: string };

/**
 * Minimal Mapbox stand-in that enforces the one rule under test: a source
 * cannot be removed while a layer still draws from it.
 */
function fakeMap(layers: Layer[], sources: string[]) {
  const state = {
    layers: [...layers],
    sources: new Set(sources),
    visibility: {} as Record<string, string>,
  };

  return {
    state,
    setLayoutProperty: (id: string, name: string, value: string) => {
      if (name === 'visibility') state.visibility[id] = value;
    },
    getStyle: () => ({
      layers: state.layers,
      sources: Object.fromEntries([...state.sources].map((id) => [id, {}])),
    }),
    getLayer: (id: string) => state.layers.find((l) => l.id === id),
    removeLayer: (id: string) => {
      state.layers = state.layers.filter((l) => l.id !== id);
    },
    getSource: (id: string) => (state.sources.has(id) ? {} : undefined),
    removeSource: (id: string) => {
      const blocking = state.layers.find((l) => l.source === id);
      if (blocking) {
        throw new Error(
          `Source "${id}" cannot be removed while layer "${blocking.id}" is using it.`,
        );
      }
      state.sources.delete(id);
    },
  };
}

/** The layers the monolithic painter attaches to `constraint-source`. */
const MONOLITHIC_LAYERS: Layer[] = [
  'constraint-buildable-layer',
  'constraint-buildable-outline',
  'constraint-wetland-layer',
  'constraint-floodland-layer',
  'constraint-buildings-layer',
  'constraint-roads-layer',
  'constraint-transmission-layer',
  'constraint-waterBodies-layer',
  'constraint-treeCanopy-layer',
  'constraint-exclusion-layer',
].map((id) => ({ id, source: 'constraint-source' }));

describe('removeLayersUsingSource', () => {
  it('clears every layer on the source so it can be removed', () => {
    const map = fakeMap(MONOLITHIC_LAYERS, ['constraint-source']);

    removeLayersUsingSource(map, 'constraint-source');

    expect(map.state.layers).toHaveLength(0);
    expect(() => map.removeSource('constraint-source')).not.toThrow();
  });

  it('removes buildable\'s outline, whichever painter named it', () => {
    // The streaming painter calls it `<layerId>-outline`; the monolithic one
    // uses `constraint-buildable-outline`. Neither name is special here.
    const map = fakeMap(
      [
        { id: 'constraint-buildable-layer', source: 'constraint-buildable-source' },
        { id: 'constraint-buildable-layer-outline', source: 'constraint-buildable-source' },
        { id: 'constraint-buildable-outline', source: 'constraint-buildable-source' },
      ],
      ['constraint-buildable-source'],
    );

    removeLayersUsingSource(map, 'constraint-buildable-source');

    expect(map.state.layers).toHaveLength(0);
    expect(() => map.removeSource('constraint-buildable-source')).not.toThrow();
  });

  it('leaves layers on other sources alone', () => {
    const map = fakeMap(
      [
        { id: 'constraint-buildable-layer', source: 'constraint-source' },
        { id: 'bess-cores-fill', source: 'bess-layout-source' },
      ],
      ['constraint-source', 'bess-layout-source'],
    );

    removeLayersUsingSource(map, 'constraint-source');

    expect(map.state.layers.map((l) => l.id)).toEqual(['bess-cores-fill']);
  });

  it('is a no-op when the style is mid-swap', () => {
    const map = {
      getStyle: () => {
        throw new Error('style is not done loading');
      },
    };
    expect(() => removeLayersUsingSource(map, 'constraint-source')).not.toThrow();
  });
});

describe('removeAllConstraintLayers', () => {
  it('drops the monolithic stack without the waterBodies error', () => {
    const map = fakeMap(MONOLITHIC_LAYERS, ['constraint-source']);

    expect(() => removeAllConstraintLayers(map)).not.toThrow();

    expect(map.state.layers).toHaveLength(0);
    expect(map.state.sources.size).toBe(0);
  });

  it('drops the streaming per-type sources and buildable in one pass', () => {
    const types = [
      'federalWetlands',
      'localWetlands',
      'floodlands',
      'waterBodies',
      'buildings',
      'roads',
      'transmission',
      'treeCanopy',
      'exclusion',
    ];
    const layers: Layer[] = types.map((t) => ({
      id: `constraint-${t}-layer`,
      source: `constraint-${t}-source`,
    }));
    layers.push(
      { id: 'constraint-buildable-layer', source: 'constraint-buildable-source' },
      { id: 'constraint-buildable-layer-outline', source: 'constraint-buildable-source' },
    );
    const sources = [...types.map((t) => `constraint-${t}-source`), 'constraint-buildable-source'];

    const map = fakeMap(layers, sources);

    expect(() => removeAllConstraintLayers(map)).not.toThrow();

    expect(map.state.layers).toHaveLength(0);
    expect(map.state.sources.size).toBe(0);
  });

  it('clears a mixed monolithic and streaming stack', () => {
    const map = fakeMap(
      [
        ...MONOLITHIC_LAYERS,
        { id: 'constraint-waterBodies-layer-stream', source: 'constraint-waterBodies-source' },
      ],
      ['constraint-source', 'constraint-waterBodies-source'],
    );

    expect(() => removeAllConstraintLayers(map)).not.toThrow();
    expect(map.state.sources.size).toBe(0);
  });

  it('leaves non-constraint layers and sources untouched', () => {
    const map = fakeMap(
      [
        { id: 'constraint-buildable-layer', source: 'constraint-source' },
        { id: 'bess-cores-fill', source: 'bess-layout-source' },
        { id: 'gl-draw-polygon-fill', source: 'mapbox-gl-draw-cold' },
      ],
      ['constraint-source', 'bess-layout-source', 'mapbox-gl-draw-cold'],
    );

    removeAllConstraintLayers(map);

    expect(map.state.layers.map((l) => l.id)).toEqual([
      'bess-cores-fill',
      'gl-draw-polygon-fill',
    ]);
    expect([...map.state.sources]).toEqual(['bess-layout-source', 'mapbox-gl-draw-cold']);
  });

  it('keeps going when one removal throws', () => {
    const map = fakeMap(MONOLITHIC_LAYERS, ['constraint-source']);
    const realRemoveLayer = map.removeLayer;
    map.removeLayer = (id: string) => {
      if (id === 'constraint-roads-layer') throw new Error('style may be mid-update');
      realRemoveLayer(id);
    };

    expect(() => removeAllConstraintLayers(map)).not.toThrow();
    // The one that threw is still attached, so its source survives - but every
    // other layer came off rather than the teardown aborting at the first error.
    expect(map.state.layers.map((l) => l.id)).toEqual(['constraint-roads-layer']);
  });

  it('is a no-op for a missing map or mid-swap style', () => {
    expect(() => removeAllConstraintLayers(null)).not.toThrow();
    expect(() => removeAllConstraintLayers(undefined)).not.toThrow();
    expect(() =>
      removeAllConstraintLayers({
        getStyle: () => {
          throw new Error('style is not done loading');
        },
      }),
    ).not.toThrow();
  });
});

describe('setConstraintMapLayersVisible', () => {
  it('hides every constraint layer when the wizard leaves the step', () => {
    const map = fakeMap(MONOLITHIC_LAYERS, ['constraint-source']);

    setConstraintMapLayersVisible(map, false);

    expect(Object.values(map.state.visibility)).toHaveLength(MONOLITHIC_LAYERS.length);
    expect(
      Object.values(map.state.visibility).every((v) => v === 'none'),
    ).toBe(true);
  });

  it('shows them again on the way back', () => {
    const map = fakeMap(MONOLITHIC_LAYERS, ['constraint-source']);

    setConstraintMapLayersVisible(map, false);
    setConstraintMapLayersVisible(map, true);

    expect(
      Object.values(map.state.visibility).every((v) => v === 'visible'),
    ).toBe(true);
  });

  it('keeps the layers and sources attached, so stepping back is free', () => {
    const map = fakeMap(MONOLITHIC_LAYERS, ['constraint-source']);

    setConstraintMapLayersVisible(map, false);

    expect(map.state.layers).toHaveLength(MONOLITHIC_LAYERS.length);
    expect(map.state.sources.size).toBe(1);
  });

  it('covers streaming layers too', () => {
    const map = fakeMap(
      [
        { id: 'constraint-waterBodies-layer', source: 'constraint-waterBodies-source' },
        { id: 'constraint-buildable-layer-outline', source: 'constraint-buildable-source' },
      ],
      ['constraint-waterBodies-source', 'constraint-buildable-source'],
    );

    setConstraintMapLayersVisible(map, false);

    expect(map.state.visibility).toEqual({
      'constraint-waterBodies-layer': 'none',
      'constraint-buildable-layer-outline': 'none',
    });
  });

  it('does not touch other overlays', () => {
    const map = fakeMap(
      [
        { id: 'constraint-buildable-layer', source: 'constraint-source' },
        { id: 'bess-cores-fill', source: 'bess-layout-source' },
        { id: 'gl-draw-polygon-fill', source: 'mapbox-gl-draw-cold' },
      ],
      ['constraint-source', 'bess-layout-source', 'mapbox-gl-draw-cold'],
    );

    setConstraintMapLayersVisible(map, false);

    expect(Object.keys(map.state.visibility)).toEqual(['constraint-buildable-layer']);
  });

  it('is a no-op for a missing map or mid-swap style', () => {
    expect(() => setConstraintMapLayersVisible(null, false)).not.toThrow();
    expect(() =>
      setConstraintMapLayersVisible(
        {
          getStyle: () => {
            throw new Error('style is not done loading');
          },
        },
        false,
      ),
    ).not.toThrow();
  });
});
