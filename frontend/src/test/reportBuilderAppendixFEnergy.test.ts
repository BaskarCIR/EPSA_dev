import { describe, expect, it } from 'vitest';
import type { FeatureCollection } from 'geojson';

import {
  injectionNote,
  isInjectionClass,
  oilGasLegend,
  oilGasNote,
  oilGasPins,
  placeOilGasWells,
  rrcWellLabel,
  wellClass,
  wellsFromFeatures,
  type OilGasWell,
} from '@/components/report-builder/oilGas';
import {
  commodityOf,
  distanceText,
  groupPipelines,
  pipelineLegend,
  pipelineLines,
  pipelinesNote,
  shortOperator,
  type PipelineSegment,
} from '@/components/report-builder/pipelines';
import { colourRadonCounties, radonLegend, radonNote, radonZone } from '@/components/report-builder/radon';

const MI = 1609.344;
// A ~1 km square site in Hill County, Texas.
const SITE: FeatureCollection = {
  type: 'FeatureCollection',
  features: [
    {
      type: 'Feature',
      properties: {},
      geometry: { type: 'Polygon', coordinates: [[[-97.065, 31.951], [-97.054, 31.951], [-97.054, 31.96], [-97.065, 31.96], [-97.065, 31.951]]] },
    },
  ],
};
const DEG_LAT_M = 111_320;
const DEG_LNG_M = 111_320 * Math.cos((31.955 * Math.PI) / 180);

const well = (over: Partial<OilGasWell> & Pick<OilGasWell, 'lng' | 'lat'>): OilGasWell => ({
  id: `${over.lng},${over.lat}`,
  cls: 'oil',
  status: 'Oil',
  label: '',
  ...over,
});

describe('oil and gas well classes (RRC symbols)', () => {
  it('decodes RRC symbol descriptions', () => {
    expect(wellClass('Dry Hole')).toBe('dry');
    expect(wellClass('Permitted Location')).toBe('permitted');
    expect(wellClass('Oil')).toBe('oil');
    expect(wellClass('Gas')).toBe('gas');
    expect(wellClass('Oil / Gas')).toBe('oil-gas');
    expect(wellClass('Plugged Oil / Gas')).toBe('plugged');
    expect(wellClass('Plugged Storage / Brine Mining / Gas')).toBe('plugged');
    expect(wellClass('Canceled / Abandoned Location')).toBe('cancelled');
    expect(wellClass('Injection / Disposal from Gas')).toBe('injection');
    expect(wellClass('Injection / Disposal from Brine Mining / Oil')).toBe('injection');
    expect(wellClass('Storage from Oil / Gas')).toBe('service-storage');
    expect(wellClass('Service from Storage')).toBe('service-storage');
    expect(wellClass('Shut-In Gas')).toBe('shut-in');
    expect(wellClass('Observation from Oil')).toBe('other');
    expect(wellClass('Water Supply')).toBe('other');
    expect(wellClass('')).toBe('other');
    expect(isInjectionClass('injection') && isInjectionClass('service-storage') && !isInjectionClass('dry')).toBe(true);
  });

  it('labels wells as the CIR figures do', () => {
    expect(rrcWellLabel('217', '1')).toBe('42217 Well No 1');
    expect(rrcWellLabel('', '')).toBe('');
  });

  it('reads state records from other point layers', () => {
    const wells = wellsFromFeatures({
      type: 'FeatureCollection',
      features: [
        { type: 'Feature', properties: { well_status: 'Plugged and Abandoned', well_name: 'Smith 1' }, geometry: { type: 'Point', coordinates: [-97, 32] } },
        { type: 'Feature', properties: { source: 'RRC', api: '217', status: 'Dry Hole', well_number: '2' }, geometry: { type: 'Point', coordinates: [-97.1, 32] } },
        { type: 'Feature', properties: {}, geometry: { type: 'LineString', coordinates: [[-97, 32], [-97.1, 32]] } },
      ],
    });
    expect(wells.map((w) => [w.cls, w.label])).toEqual([['plugged', 'Smith 1'], ['dry', '42217 Well No 2']]);
  });
});

describe('F10 / F11 notes', () => {
  // Two records 1.0 and 1.5 mi south-east of the site's south-east corner (as at Project Vial).
  const se = (miles: number) => ({ lng: -97.054 + (miles * MI * Math.SQRT1_2) / DEG_LNG_M, lat: 31.951 - (miles * MI * Math.SQRT1_2) / DEG_LAT_M });
  const vial = [well({ ...se(1.04), cls: 'permitted', status: 'Permitted Location', label: '42217 Well No 2' }), well({ ...se(1.54), cls: 'dry', status: 'Dry Hole', label: '42217 Well No 1' })];

  it('describes wells near the site like the deck', () => {
    const placed = placeOilGasWells(vial, SITE, 2 * MI);
    expect(placed).toHaveLength(2);
    expect(oilGasNote(placed, 2 * MI, 'rrc')).toBe(
      'No wells lie within the site. Two well records lie about 1.0–1.5 mi south-east, within 2 mi: a dry hole and a permitted location.'
    );
    expect(oilGasLegend(placed).map((r) => r.label)).toEqual(['Dry Hole', 'Permitted Location']);
    expect(oilGasPins(placed).features[0].properties).toMatchObject({ label: '42217 Well No 2', cls: 'permitted' });
  });

  it('handles nothing found, wells within the site, and many wells', () => {
    expect(oilGasNote([], 2 * MI, 'rrc')).toBe('No wells lie within the site. No well records lie within 2 mi of the site.');
    const inside = placeOilGasWells([well({ lng: -97.06, lat: 31.955, cls: 'plugged' }), well({ ...se(0.5), cls: 'oil' })], SITE, 2 * MI);
    expect(oilGasNote(inside, 2 * MI, 'rrc')).toBe(
      'One well record lies within the site: a plugged well. One other well record lies within 2 mi: an oil well about 0.5 mi south-east.'
    );
    const many = placeOilGasWells(
      [0.2, 0.4, 0.6, 0.8, 1.0].map((m, i) => well({ lng: -97.065 - (m * MI) / DEG_LNG_M, lat: 31.955, cls: i < 3 ? 'dry' : 'plugged' })).concat(vial),
      SITE,
      2 * MI
    );
    const note = oilGasNote(many, 2 * MI, 'rrc');
    expect(note).toContain('Seven well records lie within 2 mi (four dry holes, two plugged wells and a permitted location); the nearest, a dry hole, is about 0.2 mi west.');
    expect(note.length).toBeLessThanOrEqual(400);
    expect(oilGasNote([], 2 * MI, 'none', 'Oklahoma')).toContain('no state well records were available for Oklahoma');
  });

  it('describes injection wells (F11)', () => {
    const placed = placeOilGasWells(vial, SITE, 2 * MI);
    expect(injectionNote(placed, 2 * MI, 'rrc')).toBe(
      'No injection, disposal, service or storage wells are mapped on or adjoining the site, or within 2 mi of it.'
    );
    const found = placeOilGasWells([well({ ...se(0.03), cls: 'injection' }), well({ ...se(1.2), cls: 'service-storage' })], SITE, 2 * MI);
    expect(injectionNote(found, 2 * MI, 'rrc')).toBe(
      'An injection/disposal well adjoins the site. Within 2 mi is a service or storage well about 1.2 mi south-east.'
    );
    expect(oilGasLegend(placed, 'injection').map((r) => r.label)).toEqual([
      'Service / Storage / Injection Wells',
      'Permitted Locations',
      'Dry Holes, Plugged and Other Records',
    ]);
    expect(oilGasPins(placed, 'injection').features[0].properties?.color).toBe('#FF3FD0');
  });
});

describe('F13 pipelines', () => {
  const north = 31.99;
  const south = 31.92;
  const lineAt = (lng: number) => [[lng, south], [lng, north]];
  const seg = (operator: string, system: string, commodity: string, lng: number): PipelineSegment => ({
    operator,
    system,
    commodity: commodityOf(commodity),
    commodityText: commodity,
    diameterIn: 10,
    status: 'In Service',
    paths: [lineAt(lng)],
  });
  const westOf = (m: number) => -97.065 - m / DEG_LNG_M;
  const eastOf = (m: number) => -97.054 + m / DEG_LNG_M;

  it('decodes commodities and operators', () => {
    expect(commodityOf('REFINED LIQUID PRODUCT')).toBe('refined');
    expect(commodityOf('HIGHLY VOLATILE LIQUID (HVL)')).toBe('hgl');
    expect(commodityOf('NATURAL GAS')).toBe('natural-gas');
    expect(commodityOf('CRUDE FWS')).toBe('crude');
    expect(commodityOf('CARBON DIOXIDE')).toBe('co2');
    expect(commodityOf('ANHYDROUS AMMONIA')).toBe('other');
    expect(shortOperator('EXXONMOBIL PIPELINE COMPANY LLC')).toBe('ExxonMobil');
    expect(shortOperator('MAGELLAN PIPELINE COMPANY, L.P.')).toBe('Magellan');
    expect(shortOperator('FLINT HILLS RESOURCES, LC')).toBe('Flint Hills Resources');
    expect(distanceText(80)).toBe('about 80 m');
    expect(distanceText(1.8 * MI)).toBe('about 1.8 mi');
  });

  it('groups segments of one pipeline and describes them like the deck', () => {
    const segments = [
      seg('FLINT HILLS RESOURCES, LC', 'TEXAS PIPELINE', 'REFINED LIQUID PRODUCT', westOf(80)),
      seg('EXXONMOBIL PIPELINE COMPANY LLC', 'BIPL', 'REFINED LIQUID PRODUCT', eastOf(1.8 * MI)),
      seg('EXXONMOBIL PIPELINE COMPANY LLC', 'BIPL', 'REFINED LIQUID PRODUCT', eastOf(1.8 * MI + 5)),
      seg('FAR AWAY CO', 'X', 'NATURAL GAS', eastOf(3 * MI)),
    ];
    const groups = groupPipelines(segments, SITE, 2 * MI);
    expect(groups).toHaveLength(2);
    expect(groups[1].segments).toHaveLength(2);
    expect(pipelinesNote(groups, 2 * MI, 'rrc')).toBe(
      'Two refined-products pipelines lie within 2 mi. One (Flint Hills Resources) passes about 80 m west of the site; the other (ExxonMobil) is about 1.8 mi east. Neither crosses the site.'
    );
    expect(pipelineLegend(segments).map((r) => r.label)).toEqual(['Pipeline – Natural Gas', 'Pipeline – Refined Products']);
    expect(pipelineLines(segments).features[0].properties).toMatchObject({ commodity: 'refined', color: '#C00000' });
  });

  it('handles a crossing pipeline, nothing found and the national fallback', () => {
    const crossing = groupPipelines([seg('ACME GAS LLC', 'A', 'NATURAL GAS', -97.06)], SITE, 2 * MI);
    expect(crossing[0].crosses).toBe(true);
    expect(pipelinesNote(crossing, 2 * MI, 'rrc')).toBe('One natural gas pipeline (Acme Gas) lies within 2 mi; it crosses the site.');
    expect(pipelinesNote([], 2 * MI, 'rrc')).toBe('No RRC-permitted pipelines are mapped within 2 mi of the site.');
    expect(pipelinesNote([], 2 * MI, 'eia')).toBe(
      'No pipelines are mapped within 2 mi of the site. Lines are national-scale (EIA) and their positions are approximate.'
    );
    const mixed = groupPipelines(
      [seg('A', 'A', 'CRUDE OIL', westOf(500)), seg('B', 'B', 'NATURAL GAS', eastOf(900)), seg('C', 'C', 'NATURAL GAS', eastOf(1500)), seg('D', 'D', 'CRUDE OIL', eastOf(2500))],
      SITE,
      2 * MI
    );
    const note = pipelinesNote(mixed, 2 * MI, 'rrc');
    expect(note).toBe(
      'Four pipelines lie within 2 mi: one (crude-oil, A) about 0.3 mi west, one (natural gas, B) about 0.6 mi east, one (natural gas, C) about 0.9 mi east and one more further out. None crosses the site.'
    );
  });
});

describe('F12 radon zones', () => {
  it('reads zones and writes the note', () => {
    expect(radonZone(3)).toBe(3);
    expect(radonZone('2')).toBe(2);
    expect(radonZone(null)).toBeNull();
    expect(radonNote({ name: 'Hill County', state: 'Texas', stateFips: '48', fips: '48217', zone: 3 })).toBe(
      'Hill County, Texas, is in EPA Radon Zone 3, indicating low radon potential (predicted average indoor screening level below 2 pCi/L).'
    );
    expect(radonNote({ name: 'Polk County', state: 'Iowa', stateFips: '19', fips: '19153', zone: 1 })).toContain('Zone 1, indicating the highest radon potential');
    expect(radonNote({ name: 'X County', state: 'Y', stateFips: '01', fips: '01001', zone: null })).toBe('No EPA radon zone is recorded for X County, Y.');
    expect(radonNote(null)).toContain('outside the counties covered');
  });

  it('colours counties, marks the site county and lists the zones', () => {
    const counties: FeatureCollection = {
      type: 'FeatureCollection',
      features: [
        { type: 'Feature', properties: { NAMELSAD: 'Hill County', CNTYIDFP: '48217', RadonZone: 3 }, geometry: { type: 'Polygon', coordinates: [[[0, 0], [1, 0], [1, 1], [0, 0]]] } },
        { type: 'Feature', properties: { NAMELSAD: 'Brewster County', CNTYIDFP: '48043', RadonZone: 2 }, geometry: { type: 'Polygon', coordinates: [[[0, 0], [1, 0], [1, 1], [0, 0]]] } },
      ],
    };
    const coloured = colourRadonCounties(counties, '48217', [-97.06, 31.96]);
    expect(coloured.features.map((f) => f.properties)).toEqual([
      { name: 'Hill County', zone: 3, color: '#FFF200', site: true },
      { name: 'Brewster County', zone: 2, color: '#F39200', site: false },
      { role: 'site', color: '#3AA935' },
    ]);
    expect(radonLegend().map((r) => r.label)).toEqual([
      'Zone 1 – Highest Potential',
      'Zone 2 – Moderate Potential',
      'Zone 3 – Low Potential',
      'Project Assessment Area',
    ]);
    // A county with no EPA zone (e.g. Broomfield, CO, formed after the 1993 map) gets its own grey row.
    const withGap = { type: 'FeatureCollection' as const, features: [...coloured.features, { type: 'Feature' as const, properties: { name: 'Broomfield County', zone: null }, geometry: { type: 'Polygon' as const, coordinates: [] } }] };
    expect(radonLegend(withGap).map((r) => r.label)).toContain('No EPA zone recorded');
    expect(radonLegend(coloured).map((r) => r.label)).not.toContain('No EPA zone recorded');
  });
});
