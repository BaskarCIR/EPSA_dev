import { afterEach, describe, expect, it, vi } from 'vitest';
import type { FeatureCollection } from 'geojson';

import {
  DATASETS,
  boxAround,
  datasetConfig,
  echoClass,
  echoSummary,
  inTexas,
  mergeRecords,
  orgName,
  placeRecords,
  regulatoryFacts,
  regulatoryLegend,
  regulatoryNote,
  regulatoryPins,
  regulatoryPlaceholderLegend,
  regulatoryRecords,
  searchSteps,
  type DatasetConfig,
  type RegRecord,
} from '@/components/report-builder/regulatory';

/** A dataset's national source (the one used outside Texas and Colorado). */
const national = (config: DatasetConfig) => config.sources.find((x) => !x.state)!;

// A site about 0.95 km x 1.1 km near Hillsboro, TX (centre about -97.055, 31.955).
const W = -97.06, S = 31.95, E = -97.05, N = 31.96;
const site: FeatureCollection = {
  type: 'FeatureCollection',
  features: [{ type: 'Feature', properties: {}, geometry: { type: 'Polygon', coordinates: [[[W, S], [E, S], [E, N], [W, N], [W, S]]] } }],
};
const oklahoma: FeatureCollection = {
  type: 'FeatureCollection',
  features: [{ type: 'Feature', properties: {}, geometry: { type: 'Polygon', coordinates: [[[-97.3, 35.3], [-97.29, 35.3], [-97.29, 35.31], [-97.3, 35.31], [-97.3, 35.3]]] } }],
};
const MILE_DEG_LAT = 1 / 69;
const rec = (id: string, lng: number, lat: number, extra: Partial<RegRecord> = {}): RegRecord => ({ id, name: '', city: '', lng, lat, cls: 'tri', ...extra });
/** A record about ``mi`` miles north-west of the site's north-west corner. */
const nw = (id: string, mi: number, extra: Partial<RegRecord> = {}) =>
  rec(id, W - (mi * MILE_DEG_LAT) / Math.SQRT2 / Math.cos((32 * Math.PI) / 180), N + (mi * MILE_DEG_LAT) / Math.SQRT2, extra);

describe('dataset configs', () => {
  it('has one config per Appendix F database figure, each with a fact and ASTM distance', () => {
    expect(Object.keys(DATASETS).sort()).toEqual(['brownfields', 'echo', 'facilities', 'landfills', 'npl', 'rcra', 'rcra_large', 'sems', 'tanks', 'tri']);
    expect(DATASETS.npl.searchMi).toBe(1);
    expect(DATASETS.sems.searchMi).toBe(0.5);
    expect(DATASETS.tanks.searchMi).toBe(0.5);
    expect(DATASETS.landfills.searchMi).toBe(5);
    for (const c of Object.values(DATASETS)) {
      expect(c.fact).toBe(`map_${c.id}`);
      expect(c.sources.length).toBeGreaterThan(0);
      // The last source always covers the whole country.
      expect(c.sources[c.sources.length - 1].state).toBeFalsy();
    }
    expect(datasetConfig('tri')?.label).toBe('Toxics Release Inventory (TRI) Facility');
    expect(datasetConfig('nope')).toBeNull();
  });

  it('reads FRS, ECHO, TCEQ and CIMC rows into records', () => {
    const tsd = national(DATASETS.rcra_large).queries[0].read({ REGISTRY_ID: '1', PRIMARY_NAME: 'X', CITY_NAME: 'HILLSBORO', LATITUDE83: 32, LONGITUDE83: -97, ACCURACY_VALUE: 50 });
    expect(tsd).toMatchObject({ id: '1', cls: 'tsd', approx: false, city: 'HILLSBORO' });
    const rough = DATASETS.tri.sources[0].queries[0].read({ REGISTRY_ID: '2', LATITUDE83: 32, LONGITUDE83: -97, ACCURACY_VALUE: 17483 });
    expect(rough?.approx).toBe(true);
    const rcra = national(DATASETS.rcra).queries[0];
    expect(rcra.read({ REGISTRY_ID: '3', ACTIVE_STATUS: 'N', LATITUDE83: 32, LONGITUDE83: -97 })?.cls).toBe('inactive');
    const pst = DATASETS.tanks.sources[0].queries[0].read({ pst_id: '0073741', FACILITY_NAME: 'MURPHY USA 7916', lat_dd: 32, long_dd: -97, NUM_ACTIVE_UST: 2 });
    expect(pst).toMatchObject({ id: '0073741', cls: 'active' });
    const cimc = national(DATASETS.brownfields).queries[0].read({ REGISTRY_ID: '4', BF_PROPERTY_NAME: 'AIRPORT TRACT', MAP_SYMBOL_CODE: 'B', LATITUDE: 32, LONGITUDE: -97 });
    expect(cimc).toMatchObject({ name: 'AIRPORT TRACT', cls: 'brownfield' });
    expect(national(DATASETS.brownfields).queries[0].read({ MAP_SYMBOL_CODE: 'RSN', LATITUDE: 32, LONGITUDE: -97 })?.cls).toBe('rcra-ca');
  });

  it('classes ECHO facilities by current compliance', () => {
    expect(echoClass({ FAC_CURR_SNC_FLG: 'Y', FAC_CURR_COMPLIANCE_STATUS: 'Violation Identified' })).toBe('snc');
    expect(echoClass({ FAC_CURR_COMPLIANCE_STATUS: 'Violation Identified' })).toBe('violation');
    expect(echoClass({ FAC_CURR_COMPLIANCE_STATUS: 'No Violation Identified' })).toBe('compliant');
    expect(echoClass({})).toBe('unknown');
  });
});

describe('geometry helpers', () => {
  it('widens the site box and knows Texas', () => {
    const [w, s, e, n] = boxAround(site, 1609.344);
    expect(n - N).toBeCloseTo(0.01446, 4);
    expect(W - w).toBeGreaterThan(n - N); // longitude degrees are shorter
    expect(e).toBeGreaterThan(E);
    expect(s).toBeLessThan(S);
    expect(inTexas(site)).toBe(true);
    expect(inTexas(oklahoma)).toBe(false);
    // Just across the Red River, Texas lies within 5 mi.
    const nearBorder: FeatureCollection = { type: 'FeatureCollection', features: [{ type: 'Feature', properties: {}, geometry: { type: 'Polygon', coordinates: [[[-97.2, 33.9], [-97.19, 33.9], [-97.19, 33.91], [-97.2, 33.91], [-97.2, 33.9]]] } }] };
    expect(inTexas(nearBorder)).toBe(false);
    expect(inTexas(nearBorder, 5 * 1609.344)).toBe(true);
  });

  it('searches the ASTM distance first, then wider rings up to the context distance', () => {
    expect(searchSteps(DATASETS.rcra)).toEqual([1, 2, 5, 10]);
    expect(searchSteps(DATASETS.sems)).toEqual([0.5, 2, 5, 10, 15, 25]);
    expect(searchSteps(DATASETS.landfills)).toEqual([5, 10, 15, 25]);
  });

  it('merges records listed twice, keeping the first class of the source', () => {
    const classes = national(DATASETS.rcra_large).classes;
    const merged = mergeRecords(
      [
        rec('a', -97, 32, { cls: 'transporter' }),
        rec('a', -97, 32, { cls: 'lqg' }),
        rec('b', -97.1, 32, { name: 'ATTALA STEEL, LLC', cls: 'lqg' }),
        rec('c', -97.1001, 32.0001, { name: 'ATTALA STEEL LLC', cls: 'tsd' }),
        rec('d', NaN, 32),
      ],
      classes
    );
    expect(merged.map((r) => [r.id, r.cls])).toEqual([['a', 'lqg'], ['b', 'tsd']]);
  });

  it('places records against the boundary, nearest first', () => {
    const placed = placeRecords([nw('far', 4), rec('in', -97.055, 31.955), nw('near', 0.5)], site);
    expect(placed.map((p) => p.id)).toEqual(['in', 'near', 'far']);
    expect(placed[0].inside).toBe(true);
    expect(placed[1].direction).toBe('north-west');
    expect(placed[2].edgeM / 1609.344).toBeCloseTo(4, 0);
  });
});

describe('notes', () => {
  const rcra = DATASETS.rcra;
  const rcraSource = national(rcra);

  it('says none is within the distance and where the nearest cluster is, naming the town', () => {
    const placed = placeRecords(
      [nw('1', 4.0, { city: 'HILLSBORO', cls: 'active' }), nw('2', 4.4, { city: 'HILLSBORO', cls: 'active' }), nw('3', 4.8, { city: 'Hillsboro', cls: 'inactive' }), nw('4', 9, { city: 'ITASCA' })],
      site
    );
    expect(regulatoryNote(rcra, rcraSource, placed)).toBe('No RCRA sites lie within 1 mi of the site. The nearest three are in Hillsboro, about 4.0–4.8 mi north-west.');
  });

  it('names a single nearest record', () => {
    const placed = placeRecords([nw('1', 9.5, { name: 'WEST FERTILIZER INC.', city: 'WEST', cls: 'sems' })], site);
    expect(regulatoryNote(DATASETS.sems, DATASETS.sems.sources[0], placed)).toBe(
      'No SEMS sites lie within 0.5 mi of the site. The nearest, West Fertilizer Inc. in West, is about 9.5 mi north-west.'
    );
  });

  it('handles nothing found anywhere it looked', () => {
    expect(regulatoryNote(DATASETS.npl, national(DATASETS.npl), [], { searchedM: 25 * 1609.344 })).toBe(
      'No NPL sites lie within 1 mi of the site. None is recorded within 25 mi.'
    );
    expect(regulatoryNote(DATASETS.npl, national(DATASETS.npl), [])).toBe('No NPL sites lie within 1 mi of the site.');
  });

  it('lists the records within the distance with their class and place', () => {
    const adjoining = rec('bob', W - 0.0004, 31.955, { name: 'BOBCAT CONTRACTING LLC', city: 'HILLSBORO', cls: 'transporter' });
    const placed = placeRecords([adjoining, nw('far', 4, { cls: 'lqg' })], site);
    expect(regulatoryNote(DATASETS.rcra_large, national(DATASETS.rcra_large), placed)).toBe(
      'One TSD facility, LQG or transporter lies within 1 mi: Bobcat Contracting LLC (transporter) adjoins the site to the west.'
    );
  });

  it('counts records inside the site and shortens long lists', () => {
    const records = [rec('in', -97.055, 31.955, { name: 'ON SITE CO', cls: 'active' }), ...[0.2, 0.4, 0.6, 0.8].map((mi, i) => nw(`n${i}`, mi, { name: `PLANT ${i}`, cls: 'active' }))];
    const note = regulatoryNote(rcra, rcraSource, placeRecords(records, site));
    expect(note).toBe(
      'Five RCRA sites lie within 1 mi (one within the site): On Site Co (active) lies within the site; Plant 0 (active) is about 0.2 mi north-west; Plant 1 (active) is about 0.4 mi north-west; two more lie within 1 mi.'
    );
  });

  it('writes the ECHO compliance sentence instead of a class per facility', () => {
    const placed = placeRecords(
      [rec('b', W - 0.0004, 31.955, { name: 'BOBCAT CONTRACTING LLC', cls: 'compliant' }), nw('t', 0.7, { name: 'T REX TRAILERS', cls: 'compliant' })],
      site
    );
    expect(regulatoryNote(DATASETS.echo, DATASETS.echo.sources[0], placed)).toBe(
      'Two active ECHO facilities lie within 1 mi: Bobcat Contracting LLC adjoins the site to the west; T Rex Trailers is about 0.7 mi north-west. None has current violations.'
    );
    const flagged = placeRecords([nw('a', 0.2, { cls: 'snc' }), nw('b', 0.3, { cls: 'violation' }), nw('c', 0.4, { cls: 'unknown' })], site);
    expect(echoSummary(flagged)).toBe('Two have current violations (one significant). Compliance status is unknown for one.');
    expect(echoSummary(flagged.slice(2))).toBe('It has no current violations.');
  });

  it('adds approximate locations, lower bounds and national-source caveats', () => {
    const lmop = national(DATASETS.landfills);
    const note = regulatoryNote(DATASETS.landfills, lmop, placeRecords([nw('ok', 10.8, { name: 'SOUTHEAST OKC LANDFILL', cls: 'open' })], site), { approxWithin: 1 });
    expect(note).toBe(
      'No landfills lie within 5 mi of the site. The nearest, Southeast OKC Landfill, is about 10.8 mi north-west. One further record has only an approximate location and is not mapped. LMOP lists municipal solid waste landfills only; state records were not searched.'
    );
    const truncated = regulatoryNote(rcra, rcraSource, placeRecords([nw('a', 0.2), nw('b', 0.3)], site), { truncated: true });
    expect(truncated).toBe('At least two RCRA sites lie within 1 mi: an unnamed RCRA site is about 0.2 mi north-west; an unnamed RCRA site is about 0.3 mi north-west.');
  });

  it('never exceeds 400 characters', () => {
    const many = Array.from({ length: 40 }, (_, i) => nw(`n${i}`, 0.05 + i * 0.02, { name: `A VERY LONG FACILITY NAME NUMBER ${i} INCORPORATED`, cls: 'active' }));
    const note = regulatoryNote(rcra, rcraSource, placeRecords(many, site), { approxWithin: 3, truncated: true });
    expect(note.length).toBeLessThanOrEqual(400);
    expect(note).toMatch(/^At least 40 RCRA sites lie within 1 mi/);
  });

  it('tidies names', () => {
    expect(orgName('ATTALA STEEL, LLC')).toBe('Attala Steel LLC');
    expect(orgName('CITY OF BYNUM WWTP')).toBe('City Of Bynum WWTP');
    expect(orgName("MOORE'S AUTO BODY INC")).toBe("Moore's Auto Body Inc");
  });
});

describe('pins, legend and facts', () => {
  it('colours pins by class and labels the records within the distance', () => {
    const config = DATASETS.rcra;
    const placed = placeRecords([nw('a', 0.3, { name: 'NEAR CO', cls: 'inactive' }), nw('b', 4, { name: 'FAR CO', cls: 'active' })], site);
    const pins = regulatoryPins({ config, source: national(config), placed });
    expect(pins.features.map((f) => f.properties)).toEqual([
      { cls: 'inactive', color: '#B9A08C', label: 'Near Co' },
      { cls: 'active', color: '#B5E61D', label: '' },
    ]);
    // With none within the distance, the nearest are labelled.
    const far = regulatoryPins({ config, source: national(config), placed: placed.slice(1) });
    expect(far.features[0].properties?.label).toBe('Far Co');
  });

  it('lists every class of the source in the legend, and placeholders before data loads', () => {
    expect(regulatoryLegend(DATASETS.echo.sources[0]).map((r) => r.label)).toEqual([
      'Significant Violation',
      'Violation Identified',
      'No Violations Identified',
      'Compliance Information Unavailable or Unknown',
    ]);
    expect(regulatoryPlaceholderLegend('tanks', 'x')[0]).toEqual({ label: 'PST Site – Active Tanks', kind: 'point', color: '#FF8C00' });
    expect(regulatoryPlaceholderLegend(null, 'Records')).toEqual([{ label: 'Records', kind: 'point', color: '#C00000' }]);
  });

  it('fills the note fact and, where the source varies by state, the source fact', () => {
    const tanks = DATASETS.tanks;
    const facts = regulatoryFacts({ config: tanks, source: tanks.sources[1], placed: [], approxWithin: 0, searchedM: 10 * 1609.344, truncated: false });
    expect(facts).toEqual({
      map_tanks: 'No UST facilities lie within 0.5 mi of the site. None is recorded within 10 mi. UST Finder covers underground tanks only.',
      map_tanks_source: 'EPA UST Finder (underground storage tank facilities)',
    });
    expect(Object.keys(regulatoryFacts({ config: DATASETS.tri, source: DATASETS.tri.sources[0], placed: [], approxWithin: 0, searchedM: 0, truncated: false }))).toEqual(['map_tri']);
  });
});

describe('fetching', () => {
  afterEach(() => vi.unstubAllGlobals());

  const answer = (features: Record<string, unknown>[], exceeded = false) =>
    new Response(JSON.stringify({ features: features.map((attributes) => ({ attributes })), exceededTransferLimit: exceeded }), { status: 200 });

  it('widens the search until records are found and falls back from TCEQ outside Texas', async () => {
    const urls: string[] = [];
    vi.stubGlobal('fetch', async (url: string) => {
      urls.push(url);
      // UST Finder: nothing in the first two boxes, one facility in the third.
      return urls.length < 3 ? answer([]) : answer([{ Facility_ID: 'u1', Name: 'CORNER MARKET', City: 'NORMAN', Latitude: 35.33, Longitude: -97.31, Open_USTs: 2 }]);
    });
    const found = await regulatoryRecords(DATASETS.tanks, oklahoma);
    expect(found.source.key).toBe('ust-finder');
    expect(urls.every((u) => u.startsWith(DATASETS.tanks.sources[1].queries[0].url))).toBe(true);
    expect(urls).toHaveLength(3);
    expect(found.placed.map((p) => p.cls)).toEqual(['open']);
    expect(regulatoryFacts(found).map_tanks).toMatch(/^No UST facilities lie within 0.5 mi of the site. The nearest, Corner Market in Norman, is about 1\.\d mi north-west\./);
  });

  it('uses TCEQ in Texas, keeps approximate records off the map and reports service errors', async () => {
    vi.stubGlobal('fetch', async () =>
      answer([
        { RN: 'RN1', REG_ENT_NAME: 'NEAR LANDFILL', NEAR_CITY: 'HILLSBORO', LAT_DD: 31.97, LONG_DD: -97.06, HORZ_ACC: 10 },
        { RN: 'RN2', REG_ENT_NAME: 'ROUGH LANDFILL', NEAR_CITY: 'HILLSBORO', LAT_DD: 31.96, LONG_DD: -97.07, HORZ_ACC: 20000 },
      ])
    );
    const found = await regulatoryRecords(DATASETS.landfills, site);
    expect(found.source.key).toBe('tceq-msw');
    expect(found.placed.map((p) => p.id)).toEqual(['RN1']);
    expect(found.approxWithin).toBe(1);
    expect(regulatoryFacts(found).map_landfills_source).toBe('TCEQ municipal solid waste (MSW) facilities');

    vi.stubGlobal('fetch', async () => new Response(JSON.stringify({ error: { message: 'Invalid query' } }), { status: 200 }));
    await expect(regulatoryRecords(DATASETS.tri, site)).rejects.toThrow('geodata.epa.gov: Invalid query');
  });
});
