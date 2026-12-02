import { describe, expect, it } from 'vitest';
import type { Feature, FeatureCollection } from 'geojson';

import { fitCount, fitList, known, listMore, MILE_M, placeFeature, tidyName, whereText } from '@/components/report-builder/appendixG';
import { habitatLegend, habitatNote, nearestBySpecies, type HabitatPlace } from '@/components/report-builder/habitat';
import { ecoregionLegend, ecoregionNote, ecoregionsAtSite, regionColour, type EcoregionShare } from '@/components/report-builder/ecoregions';
import { displayName, ipacSpecies, shortStatus, sortSpecies, speciesLegend, speciesNote, wholeLabel, type ListedSpecies } from '@/components/report-builder/species';
import { conservationLegend, conservationNote, dedupe, type ConservationArea } from '@/components/report-builder/conservation';
import { historicLegend, historicNote, type HistoricResource } from '@/components/report-builder/historic';

// A ~0.02° square site near Hillsboro, TX.
const box = (w: number, s: number, e: number, n: number, properties: Record<string, unknown> = {}): Feature => ({
  type: 'Feature',
  properties,
  geometry: { type: 'Polygon', coordinates: [[[w, s], [e, s], [e, n], [w, n], [w, s]]] },
});
const site: FeatureCollection = { type: 'FeatureCollection', features: [box(-97.07, 31.95, -97.05, 31.97)] };
const pt = (lng: number, lat: number, properties: Record<string, unknown> = {}): Feature => ({ type: 'Feature', properties, geometry: { type: 'Point', coordinates: [lng, lat] } });

describe('appendixG helpers', () => {
  it('places features on, beside and away from the site', () => {
    expect(placeFeature(pt(-97.06, 31.96), site).onSite).toBe(true);
    const north = placeFeature(pt(-97.06, 31.99), site);
    expect(north.onSite).toBe(false);
    expect(north.direction).toBe('north');
    expect(north.edgeM).toBeGreaterThan(2000);
    expect(north.edgeM).toBeLessThan(2400);
    expect(whereText(north)).toBe('about 1.4 mi north');
    const area = placeFeature(box(-97.2, 31.9, -97.1, 32.0), site);
    expect(area.direction).toBe('west');
    expect(area.edgeM / MILE_M).toBeCloseTo(1.75, 1);
    expect(whereText({ onSite: false, edgeM: 10, direction: 'east' })).toBe('adjoining the site to the east');
    expect(whereText({ onSite: true, edgeM: 0, direction: 'east' })).toBe('on the site');
  });

  it('shortens lists to fit', () => {
    expect(listMore(['a', 'b', 'c'], 3)).toBe('a, b and c');
    expect(listMore(['a', 'b', 'c', 'd'], 2)).toBe('a, b and 2 more');
    const long = Array.from({ length: 30 }, (_, i) => `species number ${i}`);
    const text = fitList(long, (l) => `Ranges include ${l}.`);
    expect(text.length).toBeLessThanOrEqual(400);
    expect(text).toMatch(/and \d+ others\.$/);
    expect(fitCount((n) => 'x'.repeat(n * 100), 10)).toHaveLength(400);
    expect(known('Unknown Joint Holder')).toBe('');
    expect(known('NRCS')).toBe('NRCS');
    expect(tidyName('OLIVER FAMILY')).toBe('Oliver Family');
    expect(tidyName('Jesse-Chatt')).toBe('Jesse-Chatt');
  });
});

describe('G1 critical habitat', () => {
  const place = (species: string, edgeM: number, extra: Partial<HabitatPlace> = {}): HabitatPlace => ({
    species, listing: 'Endangered', status: 'final', onSite: false, edgeM, direction: 'west', ...extra,
  });

  it('says when none is mapped (the Vial case)', () => {
    expect(habitatNote([], 5 * MILE_M, 25 * MILE_M)).toBe(
      'No designated critical habitat is mapped on the site or within 5 mi of it. None is mapped within 25 mi.'
    );
    expect(habitatLegend({ type: 'FeatureCollection', features: [] })).toEqual([
      { label: 'Critical Habitat Features', kind: 'fill', color: '#E00000', fill: null },
    ]);
  });

  it('names the nearest designation beyond the map', () => {
    expect(habitatNote([place('Texas fawnsfoot', 12 * MILE_M, { listing: 'Threatened' })], 5 * MILE_M, 25 * MILE_M)).toBe(
      'No designated critical habitat is mapped on the site or within 5 mi of it. The nearest is final critical habitat for the Texas fawnsfoot (threatened), about 12.0 mi west.'
    );
  });

  it('names habitat on and near the site', () => {
    const note = habitatNote(
      [place('Houston toad', 0, { onSite: true }), place('Navasota ladies-tresses', 3000, { status: 'proposed', direction: 'north' })],
      5 * MILE_M,
      25 * MILE_M
    );
    expect(note).toBe(
      'The site lies within final critical habitat for the Houston toad (endangered). Within 5 mi: proposed critical habitat for the Navasota ladies-tresses (endangered) about 1.9 mi north.'
    );
  });

  it('keeps each species once, nearest first, with legend rows by species', () => {
    const areas = [
      { species: 'Houston toad', listing: 'Endangered', status: 'final' as const, feature: box(-97.2, 31.9, -97.15, 31.95) },
      { species: 'Houston toad', listing: 'Endangered', status: 'final' as const, feature: box(-97.1, 31.9, -97.08, 31.95) },
    ];
    const places = nearestBySpecies(areas, site);
    expect(places).toHaveLength(1);
    expect(places[0].edgeM).toBeLessThan(2000);
    const legend = habitatLegend({
      type: 'FeatureCollection',
      features: [
        { ...areas[0].feature, properties: { label: 'Houston toad Critical Habitat', status: 'final', color: '#E00000' } },
        { ...areas[0].feature, properties: { label: 'Houston toad Critical Habitat (Proposed)', status: 'proposed', color: '#E00000' } },
      ],
    });
    expect(legend.map((r) => r.kind)).toEqual(['fill', 'dashed']);
  });
});

describe('G2 ecoregions', () => {
  const l3 = (code: string, name: string, f: Feature) => ({ ...f, properties: { NA_L3CODE: code, NA_L3NAME: name, US_L3CODE: '32', US_L3NAME: name } });

  it('says the site lies entirely within one region (the Vial case)', () => {
    const level3 = [l3('9.4.7', 'Texas Blackland Prairies', box(-97.5, 31.5, -96.5, 32.5))];
    const level4 = [{ ...box(-97.5, 31.5, -96.5, 32.5), properties: { NA_L3CODE: '9.4.7', NA_L3NAME: 'Texas Blackland Prairies', US_L4CODE: '32a', US_L4NAME: 'Northern Blackland Prairie' } }];
    const atSite = ecoregionsAtSite(level3, level4, site);
    expect(atSite).toHaveLength(1);
    expect(atSite[0].share).toBeCloseTo(1, 5);
    expect(ecoregionNote(atSite)).toBe(
      'The site lies entirely within the 9.4.7 Texas Blackland Prairies ecoregion (Level IV 32a Northern Blackland Prairie).'
    );
  });

  it('gives shares when the site crosses a boundary', () => {
    const level3 = [
      l3('9.4.7', 'Texas Blackland Prairies', box(-97.065, 31.9, -97.0, 32.0)),
      l3('9.4.5', 'Cross Timbers', box(-97.2, 31.9, -97.065, 32.0)),
    ];
    const atSite = ecoregionsAtSite(level3, [], site);
    expect(atSite.map((r) => r.code)).toEqual(['9.4.7', '9.4.5']);
    expect(ecoregionNote(atSite)).toBe(
      'The site lies mainly within the 9.4.7 Texas Blackland Prairies ecoregion (about 75%), with the rest in the 9.4.5 Cross Timbers ecoregion (about 25%).'
    );
    expect(ecoregionNote([])).toBe('No EPA Level III ecoregion is mapped at the site.');
  });

  it('colours the site region blue and lists it first', () => {
    expect(regionColour('9.4.7', ['9.4.7'])).toBe('#8080FF');
    expect(regionColour('9.4.5', ['9.4.7'])).toBe(regionColour('9.4.5', []));
    const atSite: EcoregionShare[] = [{ code: '9.4.7', name: 'Texas Blackland Prairies', share: 1, level4: [] }];
    const legend = ecoregionLegend(
      {
        type: 'FeatureCollection',
        features: [
          { ...box(0, 0, 1, 1), properties: { code: '9.4.5', label: '9.4.5 Cross Timbers', color: '#D9D9D9' } },
          { ...box(0, 0, 1, 1), properties: { code: '9.4.7', label: '9.4.7 Texas Blackland Prairies', color: '#8080FF' } },
        ],
      },
      atSite
    );
    expect(legend.map((r) => r.label)).toEqual(['9.4.7 Texas Blackland Prairies', '9.4.5 Cross Timbers']);
    expect(legend[0]).toMatchObject({ kind: 'fill', color: '#0000FF', fill: '#8080FF' });
  });
});

describe('G3 listed species', () => {
  const ipac = {
    resources: {
      populationsBySid: {
        '10710': { population: { optionalCommonName: 'Monarch butterfly', listingStatusName: 'Proposed Threatened', groupName: 'Insects', sid: { id: 10710 } } },
        '131': { population: { optionalCommonName: 'Piping Plover', listingStatusName: 'Threatened', groupName: 'Birds', sid: { id: 131 } } },
        '9967': { population: { optionalCommonName: 'Texas fawnsfoot', listingStatusName: 'Threatened', groupName: 'Clams', sid: { id: 9967 } } },
        '67': { population: { optionalCommonName: 'Whooping crane', listingStatusName: 'Endangered', groupName: 'Birds', sid: { id: 67 } } },
        '8621': { population: { optionalCommonName: 'rufa red knot', listingStatusName: 'Threatened', groupName: 'Birds', sid: { id: 8621 } } },
      },
    },
  };

  it('reads IPaC and writes the Vial note', () => {
    const species = ipacSpecies(ipac);
    expect(species.map((s) => s.name)).toEqual(['Whooping crane', 'Piping Plover', 'rufa red knot', 'Texas fawnsfoot', 'Monarch butterfly']);
    expect(species[3].id).toBe('9967');
    expect(speciesNote(species, 'ipac')).toBe(
      'USFWS IPaC lists 5 federally listed or proposed species for the site: whooping crane (endangered), piping plover (threatened), rufa red knot (threatened), Texas fawnsfoot (threatened) and monarch butterfly (proposed threatened). Ranges are broad (county-scale or larger) and do not confirm presence.'
    );
  });

  it('handles none, the range fallback and long lists', () => {
    expect(speciesNote([], 'ipac')).toBe('USFWS IPaC lists no federally listed or proposed species for the site. Ranges are broad (county-scale or larger) and do not confirm presence.');
    expect(speciesNote([{ name: 'Houston toad', status: 'Endangered', group: 'Amphibians', id: '1' }], 'ranges')).toBe(
      'USFWS current ranges include the site for 1 federally listed or proposed species: Houston toad (endangered). Ranges are broad (county-scale or larger) and do not confirm presence.'
    );
    const many: ListedSpecies[] = Array.from({ length: 25 }, (_, i) => ({ name: `Long named species ${i}`, status: 'Threatened', group: '', id: String(i) }));
    const note = speciesNote(many, 'ipac');
    expect(note.length).toBeLessThanOrEqual(400);
    expect(note).toMatch(/and \d+ others\. Ranges are broad/);
  });

  it('orders, names and labels species', () => {
    const sorted = sortSpecies([
      { name: 'B', status: 'Proposed Endangered', group: '', id: '1' },
      { name: 'A', status: 'Threatened', group: '', id: '2' },
      { name: 'C', status: 'Endangered', group: '', id: '3' },
      { name: 'c', status: 'Endangered', group: '', id: '4' },
    ]);
    expect(sorted.map((s) => s.name.toUpperCase())).toEqual(['C', 'A', 'B']);
    expect(displayName('Southern Plains bumble bee')).toBe('southern Plains bumble bee');
    expect(displayName("Kemp's ridley sea turtle")).toBe("Kemp's ridley sea turtle");
    expect(shortStatus('Proposed Threatened')).toBe('PT');
    expect(shortStatus('Endangered')).toBe('E');
    expect(speciesLegend({ type: 'FeatureCollection', features: [] })[0].label).toBe('Species Ranges (USFWS)');
    const legend = speciesLegend({
      type: 'FeatureCollection',
      features: [
        { ...box(0, 0, 1, 1), properties: { label: 'Texas fawnsfoot (T)', color: '#00B050', order: 3 } },
        { ...box(0, 0, 1, 1), properties: { label: 'whooping crane (E)', color: '#C55A11', order: 0 } },
      ],
    });
    expect(legend.map((r) => r.label)).toEqual(['whooping crane (E)', 'Texas fawnsfoot (T)']);
    expect(wholeLabel(['whooping crane (E)'])).toBe('whooping crane (E) – range covers whole map');
    expect(wholeLabel(['a (E)', 'b (T)', 'c (PT)'])).toBe('a (E), b (T) and c (PT) – ranges cover whole map');
    expect(wholeLabel(['a', 'b', 'c', 'd'])).toBe('Ranges of 4 listed species – cover whole map');
    // The Vial three: named in full they pass the 80-character legend limit, so they are counted.
    expect(wholeLabel(['monarch butterfly (PT)', 'whooping crane (E)', 'rufa red knot (T)'])).toBe('Ranges of 3 listed species – cover whole map');
    const washed = speciesLegend({
      type: 'FeatureCollection',
      features: [{ ...box(0, 0, 1, 1), properties: { label: wholeLabel(['a', 'b']), color: '#C55A11', fill: '#F4B183', whole: true, order: 0 } }],
    });
    expect(washed[0]).toMatchObject({ kind: 'fill', color: '#C55A11', fill: '#F4B183' });
  });
});

describe('G4 conservation lands', () => {
  const area = (name: string, edgeM: number, extra: Partial<ConservationArea> = {}): ConservationArea => ({
    kind: 'easement', name, holder: '', onSite: false, edgeM, direction: 'north', ...extra,
  });

  it('says when none is mapped (the Vial case)', () => {
    expect(conservationNote([], MILE_M)).toBe('No conservation easements or protected areas are mapped on the site or within 1 mi of it.');
    expect(conservationNote([area('Wetlands Reserve Program (WRP)', 2.4 * MILE_M, { holder: 'U.S. Natural Resources Conservation Service', direction: 'north-east' })], MILE_M)).toBe(
      'No conservation easements or protected areas are mapped on the site or within 1 mi of it. The nearest is the Wetlands Reserve Program (WRP) easement (U.S. Natural Resources Conservation Service), about 2.4 mi north-east.'
    );
  });

  it('names areas on and near the site', () => {
    const note = conservationNote(
      [
        area('Bastrop State Park', 0, { kind: 'protected', onSite: true, holder: 'Texas Parks and Wildlife Department' }),
        area('Lake Bastrop Lands', 1500, { direction: 'north-west' }),
      ],
      MILE_M
    );
    expect(note).toBe(
      'The site overlaps the Bastrop State Park (Texas Parks and Wildlife Department). Within 1 mi: the Lake Bastrop Lands easement about 0.9 mi north-west.'
    );
  });

  it('keeps one entry per unit and shows the deck legend', () => {
    expect(dedupe([area('A', 900), area('a', 100), area('A', 50, { kind: 'protected' })])).toHaveLength(2);
    expect(conservationLegend({ type: 'FeatureCollection', features: [] }).map((r) => r.label)).toEqual(['Conservation Easements']);
    expect(
      conservationLegend({ type: 'FeatureCollection', features: [{ ...box(0, 0, 1, 1), properties: { kind: 'protected' } }] }).map((r) => r.label)
    ).toEqual(['Conservation Easements', 'Protected Areas (PAD-US)']);
  });
});

describe('G5 historic resources', () => {
  const res = (name: string, kind: HistoricResource['kind'], what: string, edgeM: number, direction = 'south'): HistoricResource => ({
    kind, name, what, edgeM, direction, onSite: edgeM === 0,
  });

  it('says when nothing is within 1 mi and names the nearest (the Vial case)', () => {
    expect(historicNote([res('Oliver Family Cemetery', 'site', 'cemetery', 2147)], MILE_M, true)).toBe(
      'No historical properties, markers or sites are recorded on or within 1 mi of the site. The nearest is the Oliver Family Cemetery, about 1.3 mi south.'
    );
    expect(historicNote([], MILE_M, true)).toBe('No historical properties, markers or sites are recorded on or within 1 mi of the site.');
  });

  it('lists resources on and near the site', () => {
    const note = historicNote(
      [res('Bastrop State Park', 'property', 'NRHP-listed district', 0), res('CCC at Bastrop State Park', 'marker', 'historical marker', 662, 'south-west')],
      MILE_M,
      true
    );
    expect(note).toBe(
      'On the site: the Bastrop State Park (NRHP-listed district). Within 1 mi: the CCC at Bastrop State Park (historical marker) about 0.4 mi south-west.'
    );
  });

  it('says THC data is unavailable outside Texas and keeps to 400 characters', () => {
    const many = Array.from({ length: 12 }, (_, i) => res(`A rather long historic building name number ${i}`, 'property', 'NRHP-listed building', 200 + i * 50, 'north'));
    const note = historicNote(many, MILE_M, false);
    expect(note.startsWith('Texas Historical Commission markers and sites are not available for this location.')).toBe(true);
    expect(note.length).toBeLessThanOrEqual(400);
    expect(note).toMatch(/and \d+ more\.$/);
    expect(historicLegend(true).map((r) => r.label)).toEqual(['Historical Properties', 'Historical Markers', 'Historical Sites']);
    expect(historicLegend(false).map((r) => r.label)).toEqual(['Historical Properties']);
  });
});

describe('clipping areas to the map frame', () => {
  it('drops the empty parts bboxClip leaves, which Mapbox cannot draw', async () => {
    const { clipToBox } = await import('@/components/report-builder/clip');
    const sq = (w: number, s: number, e: number, n: number) => [[[w, s], [e, s], [e, n], [w, n], [w, s]]];
    const multi = { type: 'Feature' as const, properties: { a: 1 }, geometry: { type: 'MultiPolygon' as const, coordinates: [sq(10, 10, 11, 11), sq(0, 0, 2, 2)] } };
    const out = clipToBox(multi, [0, 0, 1, 1])!;
    expect(out.geometry.type).toBe('Polygon');
    expect(out.properties).toEqual({ a: 1 });
    expect(clipToBox({ ...multi, geometry: { type: 'Polygon', coordinates: sq(10, 10, 11, 11) } }, [0, 0, 1, 1])).toBeNull();
    expect(clipToBox({ type: 'Feature', properties: {}, geometry: { type: 'Point', coordinates: [0, 0] } }, [0, 0, 1, 1])).toBeNull();
  });
});
