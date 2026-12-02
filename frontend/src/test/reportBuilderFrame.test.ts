import { describe, expect, it } from 'vitest';
import { COVER_MIN_MARGIN_M, frameContext, layerFrameBounds, NEAR_MIN_MARGIN_M, SITE_MARGIN } from '@/components/report-builder/mapLayers';
import type { MapLayer } from '@/services/reportBuilder';

const layer = (kind: MapLayer['source']['kind'], extra: Partial<MapLayer['source']> = {}, visible = true): MapLayer =>
  ({ id: kind, name: kind, visible, color: '#000000', fill: null, opacity: 1, line_width: 2, source: { kind, ...extra } }) as MapLayer;

// A ~10-acre site near Denver (about 200 m across, 330 m tall).
const site: [number, number, number, number] = [-104.7590, 39.7376, -104.7566, 39.7406];
const MILE = 1609.344;

describe('framing a figure map on the site', () => {
  it('fits a site-only map tightly, with a margin in proportion to the site', () => {
    const m = frameContext({ context_m: MILE }, [layer('project-boundary')], site);
    expect(m).not.toBeNull();
    expect(m!).toBeGreaterThan(0.3 * 330 * SITE_MARGIN);
    expect(m!).toBeLessThan(0.5 * MILE); // far tighter than the template's mile
    // Soils, hydric rating, structures, wetlands and roads are all about the site.
    expect(frameContext({ context_m: MILE }, [layer('epsa', { layer_key: 'soilData' }), layer('hydric-soils'), layer('site-structures'), layer('wetlands'), layer('road-labels'), layer('project-boundary')], site)).toBe(m);
  });

  it('frames land cover and crops on the site, with room for the 30 m cells', () => {
    // A small site: at least 400 m around it instead of the template's mile (B2) or 3 mi (B3).
    expect(frameContext({ context_m: MILE }, [layer('epsa', { layer_key: 'landCover' }), layer('project-boundary')], site)).toBe(COVER_MIN_MARGIN_M);
    expect(frameContext({ context_m: 3 * MILE }, [layer('cdl'), layer('project-boundary')], site)).toBe(COVER_MIN_MARGIN_M);
    // A large site (Vial, ~1.2 km across): in proportion to the site, never past the template's distance.
    const big: [number, number, number, number] = [-97.064, 31.951, -97.051, 31.962];
    const m = frameContext({ context_m: MILE }, [layer('nlcd-year', { layer_key: '2010' }), layer('project-boundary')], big)!;
    expect(m).toBeGreaterThan(COVER_MIN_MARGIN_M);
    expect(m).toBeLessThanOrEqual(MILE);
  });

  it('frames historic imagery, topo, flood zones and terrain on the site', () => {
    for (const l of [layer('topo-map', { layer_key: '2010' }), layer('flood-zones'), layer('slope-map'), layer('elevation-profile', { layer_key: 'ns' })]) {
      expect(frameContext({ context_m: MILE }, [l, layer('project-boundary')], site)).toBe(NEAR_MIN_MARGIN_M);
    }
    // Historical imagery: aerial photos close in; a 30 m Landsat scene (or one not yet known) keeps its mile.
    const imagery = [layer('historical-imagery', { layer_key: '2015' }), layer('project-boundary')];
    expect(frameContext({ context_m: MILE }, imagery, site, 'USDA NAIP aerial photography, Sep 2015 (1 m)')).toBe(NEAR_MIN_MARGIN_M);
    expect(frameContext({ context_m: MILE }, imagery, site, 'USGS Landsat 5 satellite image, 1 Feb 1985 (30 m)')).toBe(MILE);
    expect(frameContext({ context_m: MILE }, imagery, site)).toBe(MILE);
    // Wetland Delineation C2 (3DEP contours) and E2 (NHD hydrography); Phase I E1 on the topo base keeps its mile.
    expect(frameContext({ context_m: 400 }, [layer('epsa', { layer_key: 'contours' }), layer('project-boundary')], site)).toBe(NEAR_MIN_MARGIN_M);
    expect(frameContext({ context_m: 400 }, [layer('hydrography'), layer('project-boundary')], site)).toBe(NEAR_MIN_MARGIN_M);
    expect(frameContext({ context_m: MILE }, [layer('epsa', { layer_key: 'usgsTopo' }), layer('hydrography'), layer('project-boundary')], site)).toBe(MILE);
    // Never wider than the template asks (D6: a quarter mile).
    expect(frameContext({ context_m: 200 }, [layer('slope-map'), layer('project-boundary')], site)).toBe(200);
  });

  it('keeps the surrounding ground for maps about the surroundings', () => {
    expect(frameContext({ context_m: 3 * MILE }, [layer('geology'), layer('project-boundary')], site)).toBe(3 * MILE);
    expect(frameContext({ context_m: MILE }, [layer('water-wells', { distance_m: MILE }), layer('project-boundary')], site)).toBe(MILE);
    expect(frameContext({ context_m: 5 * MILE }, [layer('aquifers'), layer('project-boundary')], site)).toBe(5 * MILE);
    expect(frameContext({ context_m: null }, [layer('project-buffer', { distance_m: MILE }), layer('project-boundary')], site)).toBeNull();
  });

  it('ignores hidden layers', () => {
    const m = frameContext({ context_m: MILE }, [layer('geology', {}, false), layer('project-boundary')], site);
    expect(m).toBeLessThan(MILE / 2);
  });
});

describe('refitting a report\'s maps', () => {
  it('clears saved views of site maps only', async () => {
    const { refitMaps } = await import('@/components/report-builder/documentOps');
    const fig = (id: string, view: Record<string, unknown>, mode = 'live') => ({ figure_id: id, map: { mode, layers: [], view: { basemap: 'google-satellite', ...view } } });
    const doc = {
      figures: [
        fig('B1', { center: [-104.75, 39.73], zoom: 16 }),
        fig('B6', { center: [-104.75, 39.73], zoom: 12, fit_to: 'ring3mi' }),
        fig('C4.2', { center: [-104.75, 39.73], zoom: 13 }),
        fig('D1', { center: [-104.75, 39.73], zoom: 12 }, 'image'),
        fig('D3', { center: null, zoom: null }),
      ],
    } as never;
    expect(refitMaps(doc)).toBe(3); // B1, B6 (search rings) and C4.2; not the uploaded picture
    const views = (doc as { figures: { map: { view: { center: unknown; fit_to?: string } } }[] }).figures.map((f) => f.map.view.center);
    expect(views).toEqual([null, null, null, [-104.75, 39.73], null]);
  });
});

describe('framing a search-ring figure', () => {
  // The 1 mi ring around a small site near Aurora, CO: about 3.4 km across.
  const ring: [number, number, number, number] = [-104.778, 39.724, -104.738, 39.754];
  const widthKm = (b: [number, number, number, number]) => ((b[2] - b[0]) * 111.32 * Math.cos((39.74 * Math.PI) / 180));
  it('frames the ring closely when the search found records within it', () => {
    const b = layerFrameBounds({ context_m: 4 * MILE }, ring, { recordsWithin: true });
    expect(widthKm(b)).toBeLessThan(4.2); // ~8% each side, not 4 mi
  });
  it('reaches just far enough to show the nearest record when none is within', () => {
    // Old Aurora Landfill, a little west of the ring (F2).
    const b = layerFrameBounds({ context_m: 4 * MILE }, ring, { recordsWithin: false, nearestRecord: [-104.785, 39.74] });
    expect(b[0]).toBeLessThan(-104.785);
    expect(widthKm(b)).toBeLessThan(5);
    // Vial F3: the nearest RCRA sites ~4 mi away in Hillsboro still show (within the template's reach).
    const far = layerFrameBounds({ context_m: 4 * MILE }, ring, { recordsWithin: false, nearestRecord: [-104.83, 39.74] });
    expect(far[0]).toBeLessThan(-104.83);
  });
  it('frames the ring when the nearest record is out of reach (F1: NPL ~7 mi away)', () => {
    const tight = layerFrameBounds({ context_m: 4 * MILE }, ring, { recordsWithin: false, nearestRecord: [-104.9, 39.74] });
    expect(widthKm(tight)).toBeLessThan(4.2);
    expect(widthKm(layerFrameBounds({ context_m: 4 * MILE }, ring, { recordsWithin: false }))).toBeLessThan(4.2);
  });
  it('keeps the template frame for layers that are not a search (state, county)', () => {
    expect(widthKm(layerFrameBounds({ context_m: 4 * MILE }, ring, {}))).toBeGreaterThan(15);
    expect(layerFrameBounds({ context_m: null }, ring, {})).toEqual(ring);
  });
});
