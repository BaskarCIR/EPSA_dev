import { describe, expect, it } from 'vitest';
import type { Feature, FeatureCollection, Position } from 'geojson';

import { placeWatersheds, watershedLegend, watershedNote, watershedSource } from '@/components/report-builder/watershed';
import { placeWetlands, wetlandLegend, wetlandsNote } from '@/components/report-builder/wetlands';
import { communityName, floodClass, floodLegend, floodNote, placeFloodZones, zoneWords, type FloodContext } from '@/components/report-builder/floodZones';
import { constraintsNote, downstreamNamer } from '@/components/report-builder/waterConstraints';
import { acres, fitNote } from '@/components/report-builder/surfaceWater';

// A site about 0.95 km x 1.1 km (about 260 acres) near Hillsboro, TX.
const W = -97.06, S = 31.95, E = -97.05, N = 31.96;
const box = (w: number, s: number, e: number, n: number): Position[][] => [[[w, s], [e, s], [e, n], [w, n], [w, s]]];
const poly = (coords: Position[][], properties: Record<string, unknown> = {}): Feature => ({ type: 'Feature', properties, geometry: { type: 'Polygon', coordinates: coords } });
const line = (coords: Position[], properties: Record<string, unknown> = {}): Feature => ({ type: 'Feature', properties, geometry: { type: 'LineString', coordinates: coords } });
const site: FeatureCollection = { type: 'FeatureCollection', features: [poly(box(W, S, E, N))] };
const view: [number, number, number, number] = [W - 0.02, S - 0.02, E + 0.02, N + 0.02];

describe('E3 watershed (USGS WBD HUC-12)', () => {
  const cobb = poly(box(-97.057, 31.9, -97.0, 32.0), { huc12: '120602020506', name: 'Cobb Creek', loaddate: Date.UTC(2024, 7, 15) });
  const hack = poly(box(-97.1, 31.9, -97.057, 32.0), { huc12: '120602020502', name: 'Lower Hackberry Creek', loaddate: Date.UTC(2024, 7, 15) });
  const far = poly(box(-97.2, 31.9, -97.1, 32.0), { huc12: '120301080106', name: 'Headwaters Ash Creek' });
  const parents = {
    huc10: [{ huc: '1206020205', name: 'Aquilla Creek' }],
    huc8: [{ huc: '12060202', name: 'Middle Brazos-Lake Whitney' }],
  };

  it('names the single HUC-12 the site lies in, with its HUC-10 and HUC-8', () => {
    const placed = placeWatersheds([poly(box(-97.1, 31.9, -97.0, 32.0), { huc12: '120602020506', name: 'Cobb Creek', loaddate: Date.UTC(2024, 7, 15) }), far], site, view);
    expect(watershedNote({ ...placed, ...parents })).toBe(
      'The assessment area lies within the Cobb Creek HUC-12 (120602020506). It is part of the Aquilla Creek HUC-10 (1206020205) and Middle Brazos-Lake Whitney HUC-8 (12060202).'
    );
    expect(watershedSource(placed.loaded)).toBe('USGS Watershed Boundary Dataset (WBD), HUC-12, loaded Aug 2024');
    expect(watershedLegend(placed).map((r) => [r.label, r.kind])).toEqual([
      ['Cobb Creek HUC 120602020506', 'fill'],
      ['Other HUC-12 Boundaries', 'line'],
    ]);
    // Polygons flagged for the fill, and a label point for each unit in view (the far one is outside it).
    expect(placed.features.features.filter((f) => f.properties?.cls === 'huc' && f.properties?.site).length).toBe(1);
    expect(placed.features.features.filter((f) => f.properties?.cls === 'label').length).toBe(1);
  });

  it('gives each share when the site straddles a divide', () => {
    const placed = placeWatersheds([cobb, hack], site, view);
    expect(placed.atSite.map((u) => u.huc)).toEqual(['120602020506', '120602020502']);
    expect(watershedNote({ ...placed, huc10: [], huc8: [] })).toBe(
      'The assessment area straddles two HUC-12 subwatersheds: Cobb Creek (120602020506), about 70% of the site and Lower Hackberry Creek (120602020502), about 30%.'
    );
  });

  it('says when no unit is found', () => {
    expect(watershedNote({ atSite: [], huc10: [], huc8: [] })).toBe('No USGS Watershed Boundary Dataset HUC-12 unit was found at the site.');
    expect(watershedSource(null)).toBe('USGS Watershed Boundary Dataset (WBD), HUC-12');
  });
});

describe('E4 wetlands (USFWS NWI)', () => {
  const riverine = poly(box(-97.0552, 31.9505, -97.0548, 31.9595), { ATTRIBUTE: 'R4SBA', WETLAND_TYPE: 'Riverine' });
  const forest = poly(box(-97.054, 31.951, -97.052, 31.953), { ATTRIBUTE: 'PFO1A', WETLAND_TYPE: 'Freshwater Forested/Shrub Wetland' });
  const shrub = poly(box(-97.052, 31.951, -97.0515, 31.952), { ATTRIBUTE: 'PSS1A', WETLAND_TYPE: 'Freshwater Forested/Shrub Wetland' });
  const pond = poly(box(-97.04, 31.955, -97.039, 31.956), { ATTRIBUTE: 'PUBHh', WETLAND_TYPE: 'Freshwater Pond' });

  it('gives the acreage within the site by type with the NWI codes', () => {
    const found = placeWetlands([riverine, forest, shrub, pond], site);
    expect(found.within.map((w) => [w.type, w.codes])).toEqual([
      ['Freshwater Forested/Shrub Wetland', ['PFO1A', 'PSS1A']],
      ['Riverine', ['R4SBA']],
    ]);
    expect(wetlandsNote(found)).toMatch(
      /^NWI features within the site: freshwater forested\/shrub wetland \(PFO1A, PSS1A\) \d+\.\d\d ac and riverine \(R4SBA\) \d+\.\d\d ac\. These are not field-delineated\.$/
    );
    expect(wetlandLegend(found).map((r) => r.label)).toEqual([
      expect.stringMatching(/^Freshwater Forested\/Shrub Wetland – PFO1A, PSS1A \| \d+\.\d\d ac$/),
      expect.stringMatching(/^Riverine – R4SBA \| \d+\.\d\d ac$/),
      'Freshwater Pond',
    ]);
    expect(wetlandLegend(found)[2].fill).toBe('#688CC0');
  });

  it('cuts polygons at the boundary', () => {
    const half = poly(box(-97.065, 31.951, -97.055, 31.952), { ATTRIBUTE: 'PEM1A', WETLAND_TYPE: 'Freshwater Emergent Wetland' });
    const all = placeWetlands([half], { type: 'FeatureCollection', features: [poly(box(-97.07, 31.94, -97.04, 31.97))] }).within[0].sqm;
    const cut = placeWetlands([half], site).within[0].sqm;
    expect(cut / all).toBeCloseTo(0.5, 2);
  });

  it('keeps only the types asked for (E6 riverine)', () => {
    const found = placeWetlands([riverine, forest, pond], site, ['Riverine']);
    expect(found.features.features).toHaveLength(1);
    expect(found.within.map((w) => w.type)).toEqual(['Riverine']);
  });

  it('names the nearest feature when none is within the site', () => {
    expect(wetlandsNote(placeWetlands([pond], site))).toBe(
      'No NWI wetlands or deepwater habitats are mapped within the site. The nearest is freshwater pond (PUBHh), about 0.6 mi east of the site. NWI mapping is not field-delineated.'
    );
    expect(wetlandsNote(placeWetlands([], site))).toBe(
      'No NWI wetlands or deepwater habitats are mapped within the site. None is mapped within 1 mi. NWI mapping is not field-delineated.'
    );
  });

  it('prints tiny areas as <0.01 ac', () => {
    expect(acres(10)).toBe('<0.01 ac');
    expect(acres(6331.5)).toBe('1.56 ac');
  });
});

describe('E5 flood zones (FEMA NFHL)', () => {
  const ctx: FloodContext = { community: 'Hill County unincorporated areas', county: 'Hill County', countyMapped: true, panels: [] };
  const cobb = line([[-97.0505, 31.965], [-97.0505, 31.945]], { name: 'Cobb Creek' });
  const zoneA = poly(box(-97.052, 31.94, -97.049, 31.97), { FLD_ZONE: 'A', ZONE_SUBTY: null, esri_symbology: '1% Annual Chance Flood Hazard' });

  it('classifies zones by symbology or by zone and subtype', () => {
    expect(floodClass('AE', '', '1% Annual Chance Flood Hazard')).toBe('1pct');
    expect(floodClass('AE', 'FLOODWAY')).toBe('floodway');
    expect(floodClass('AE', 'Density Fringe Area')).toBe('special-floodway');
    expect(floodClass('X', '0.2 PCT ANNUAL CHANCE FLOOD HAZARD')).toBe('0.2pct');
    expect(floodClass('X', 'AREA OF MINIMAL FLOOD HAZARD')).toBeNull();
    expect(floodClass('X', '1 Percent Future Conditions')).toBe('future');
    expect(floodClass('X', 'Area With Reduced Flood Risk Due To Levee')).toBe('levee-reduced');
    expect(floodClass('D', '')).toBe('undetermined');
    expect(floodClass('VE', '')).toBe('1pct');
    expect(floodClass('OPEN WATER', '')).toBeNull();
    expect(zoneWords('1pct', 'a')).toBe('Zone A (1% annual chance)');
  });

  it('names the community, zone, stream, side and share within the site', () => {
    const placed = placeFloodZones([zoneA], site, [cobb], view);
    expect(floodNote(placed, ctx)).toMatch(
      /^Hill County unincorporated areas: Zone A \(1% annual chance\) is mapped along Cobb Creek on the east side of the site \(about \d+ ac, \d+% of the site\)\.$/
    );
    expect(floodLegend(placed.features).map((r) => r.label)).toEqual(['1% Annual Chance Flood Hazard']);
    expect(placed.features.features.some((f) => f.properties?.label === 'Zone A')).toBe(true);
  });

  it('adds FIRM panels when FEMA answered', () => {
    const placed = placeFloodZones([zoneA], site, [cobb], view);
    expect(floodNote(placed, { ...ctx, panels: ['48217C0425D (effective 12/20/2019)'] })).toMatch(/ FIRM panel 48217C0425D \(effective 12\/20\/2019\)\.$/);
  });

  it('gives the nearest zone when none is within the site', () => {
    const east = poly(box(-97.04, 31.94, -97.035, 31.97), { FLD_ZONE: 'AE', ZONE_SUBTY: '' });
    const creek = line([[-97.0375, 31.965], [-97.0375, 31.945]], { name: 'Cobb Creek' });
    expect(floodNote(placeFloodZones([east], site, [creek], view), ctx)).toBe(
      'Hill County unincorporated areas: no FEMA flood hazard area is mapped within the site. The nearest, Zone AE (1% annual chance) along Cobb Creek, lies about 0.6 mi east of the site.'
    );
  });

  it('says nothing is mapped nearby, or that the county is unmapped', () => {
    const none = placeFloodZones([], site, [], view);
    expect(floodNote(none, ctx)).toBe('Hill County unincorporated areas: no 1% or 0.2% annual chance flood hazard area is mapped within 1 mi of the site.');
    expect(floodNote(none, { ...ctx, countyMapped: false })).toBe(
      'No FEMA NFHL flood hazard mapping was found for Hill County; flood risk may be unmapped or shown only on paper FIRMs.'
    );
  });

  it('names FEMA communities', () => {
    expect(communityName('Hillsboro city', 'Hill County')).toBe('City of Hillsboro');
    expect(communityName('Itasca town', 'Hill County')).toBe('Town of Itasca');
    expect(communityName(null, 'Hill County')).toBe('Hill County unincorporated areas');
    expect(communityName(null, '')).toBe('');
  });
});

describe('E6 surface-water constraints', () => {
  // An unnamed tributary crosses the site north to south and joins Cobb Creek east of it.
  const tributary = line([[-97.056, 31.962], [-97.056, 31.955], [-97.054, 31.948]], { gnis_name: null });
  const link = line([[-97.054, 31.948], [-97.048, 31.946]], { gnis_name: null });
  const cobb = line([[-97.048, 31.946], [-97.047, 31.93]], { gnis_name: 'Cobb Creek' });
  const riverine = { type: 'Riverine', codes: ['R4SBA'], sqm: 6331.5 };
  const huc = [{ huc: '120602020506', name: 'Cobb Creek', share: 1 }];

  it('follows flowlines downstream to the named stream', () => {
    expect(downstreamNamer([tributary, link, cobb])(tributary)).toBe('Cobb Creek');
  });

  it('says where the site drains, the riverine acreage and the HUC-12', () => {
    expect(constraintsNote({ hydro: { network: [tributary, link, cobb] }, riverine, huc }, site)).toBe(
      'NHD flowlines show drainage across the site toward Cobb Creek. NWI riverine features (R4SBA) cover 1.56 ac within the site. The site lies within the Cobb Creek HUC-12 (120602020506).'
    );
  });

  it('handles a site no flowline crosses', () => {
    expect(constraintsNote({ hydro: { network: [cobb] }, riverine: undefined, huc: [] }, site)).toBe(
      'No NHD flowlines cross the site; the nearest, Cobb Creek, lies about 0.3 mi south-east. No NWI riverine features are mapped within the site.'
    );
    expect(constraintsNote({ hydro: { network: [] }, riverine: undefined, huc: [] }, site)).toBe(
      'No NHD flowlines are mapped within 1 mi of the site. No NWI riverine features are mapped within the site.'
    );
  });

  it('drops optional sentences to fit 400 characters', () => {
    const long = 'x'.repeat(300);
    expect(fitNote([{ text: long, rank: 0 }, { text: long, rank: 1 }])).toBe(long);
  });
});
