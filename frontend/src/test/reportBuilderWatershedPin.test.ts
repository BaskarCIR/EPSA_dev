import { describe, expect, it } from 'vitest';
import type { Feature, FeatureCollection } from 'geojson';
import { placeWatersheds, SITE_HUC_COLOURS, watershedLayers, watershedLegend } from '@/components/report-builder/watershed';
import { projectLocation } from '@/components/report-builder/mapRender';
import type { MapLayer } from '@/services/reportBuilder';

const box = (w: number, s: number, e: number, n: number) => [[[w, s], [e, s], [e, n], [w, n], [w, s]]];
const huc = (code: string, name: string, w: number, e: number): Feature => ({
  type: 'Feature',
  properties: { huc12: code, name },
  geometry: { type: 'Polygon', coordinates: box(w, 39.0, e, 39.1) },
});
// The site straddles the divide at -108.55: about 60% west, 40% east.
const site: FeatureCollection = { type: 'FeatureCollection', features: [{ type: 'Feature', properties: {}, geometry: { type: 'Polygon', coordinates: box(-108.556, 39.04, -108.546, 39.05) } }] };
const view: [number, number, number, number] = [-108.7, 38.95, -108.4, 39.15];

describe('E3 watersheds', () => {
  const placed = placeWatersheds([huc('140100050601', 'West Creek', -108.7, -108.55), huc('140100050602', 'East Creek', -108.55, -108.4)], site, view);

  it('gives each watershed the site lies in its own colour, in the legend too', () => {
    expect(placed.atSite.map((u) => u.name)).toEqual(['West Creek', 'East Creek']);
    const legend = watershedLegend(placed, { color: '#C03BC0', fill: '#F5B3F0' });
    expect(legend.map((r) => r.fill)).toEqual(['#F5B3F0', SITE_HUC_COLOURS[1].fill]);
    expect(legend[0].fill).not.toBe(legend[1].fill);
    const index = (code: string) => placed.features.features.find((f) => f.properties?.huc === code && f.properties?.cls === 'huc')?.properties?.site_index;
    expect([index('140100050601'), index('140100050602')]).toEqual([0, 1]);
  });

  it('always shows the label (name and code) of every watershed the site lies in', () => {
    const layers = watershedLayers('w', { color: '#C03BC0', fill: '#F5B3F0', opacity: 0.5, line_width: 2.5, visible: true } as MapLayer) as unknown as { id: string; layout: Record<string, unknown> }[];
    const siteLabels = layers.find((l) => l.id === 'w-site-label')!;
    expect(siteLabels.layout['text-variable-anchor']).toContain('bottom');
    expect(placed.features.features.filter((f) => f.properties?.cls === 'label' && f.properties?.site).map((f) => f.properties?.label)).toEqual([
      'West Creek\nHUC 140100050601',
      'East Creek\nHUC 140100050602',
    ]);
  });
});

describe('A1 project pin', () => {
  it('sits at the centre of the project boundary', () => {
    const [pin] = projectLocation(site).features;
    expect(pin.geometry.type).toBe('Point');
    const [lng, lat] = (pin.geometry as { coordinates: number[] }).coordinates;
    expect(lng).toBeCloseTo(-108.551, 2);
    expect(lat).toBeCloseTo(39.045, 2);
    expect(projectLocation(null).features).toEqual([]);
  });
});
