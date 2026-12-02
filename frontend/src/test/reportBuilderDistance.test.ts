import { describe, expect, it } from 'vitest';
import { distance, nearestPointOnLine, polygonToLine } from '@turf/turf';
import type { Feature, LineString, Polygon } from 'geojson';
import { distanceToSite, type Area } from '@/components/report-builder/surfaceWater';

const box = (w: number, s: number, e: number, n: number): Area => ({
  type: 'Feature',
  properties: {},
  geometry: { type: 'Polygon', coordinates: [[[w, s], [e, s], [e, n], [w, n], [w, s]]] },
});

describe('distance from a feature to the site', () => {
  // A site near Grand Junction, CO.
  const site = [box(-108.6, 39.06, -108.59, 39.07)];

  it('matches turf (geodesic) to well under 0.1% within a few miles', () => {
    const pond = box(-108.57, 39.075, -108.565, 39.08);
    const { metres, at } = distanceToSite(pond, site);
    // Reference: the site's north-east corner to the pond's outline, geodesically.
    const outline = polygonToLine(pond as Feature<Polygon>) as Feature<LineString>;
    const near = nearestPointOnLine(outline, [-108.59, 39.07]);
    const reference = distance([-108.59, 39.07], near, { units: 'meters' });
    expect(Math.abs(metres - reference) / reference).toBeLessThan(0.001);
    expect(at[0]).toBeCloseTo(-108.57, 4);
    expect(at[1]).toBeCloseTo(39.075, 4);
  });

  it('measures to a long edge facing the site, not only to its points', () => {
    // A line whose two ends are far away but which passes 0.001° north of the site.
    const line: Feature<LineString> = { type: 'Feature', properties: {}, geometry: { type: 'LineString', coordinates: [[-108.7, 39.071], [-108.5, 39.071]] } };
    expect(distanceToSite(line, site).metres).toBeCloseTo(110.5, 0);
  });

  it('handles a 150,000-point river polygon quickly', () => {
    const ring: [number, number][] = [];
    for (let i = 0; i < 150_000; i++) {
      const t = (i / 150_000) * 2 * Math.PI;
      ring.push([-108.55 + 0.03 * Math.cos(t), 39.065 + 0.01 * Math.sin(t)]);
    }
    ring.push(ring[0]);
    const river: Area = { type: 'Feature', properties: {}, geometry: { type: 'Polygon', coordinates: [ring] } };
    const t = performance.now();
    const { metres } = distanceToSite(river, site);
    expect(performance.now() - t).toBeLessThan(1500); // was about 25 s with turf
    expect(metres).toBeGreaterThan(0);
  });
});
