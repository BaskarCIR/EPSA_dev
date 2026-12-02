import { describe, expect, it } from "vitest";
import type { FeatureCollection } from "geojson";
import { canopyFromSamples, siteGrid } from "@/components/report-builder/canopy";
import {
  acresText,
  concernFacts,
  constraintsNote,
  contaminantsNote,
  corridorStreams,
  facilitySites,
  gradientOf,
  inferFlow,
  migrationNote,
  offSiteNote,
  onSiteNote,
  screenOf,
  screenSources,
  siteStreams,
  type FacilitySite,
} from "@/components/report-builder/concerns";
import type { PipelineGroup } from "@/components/report-builder/pipelines";
import type { PlacedOilGasWell } from "@/components/report-builder/oilGas";
import type { PlacedRecord } from "@/components/report-builder/regulatory";

const AC = 4046.8564224;
// About 1 km square near Hillsboro, TX.
const [W, S, E, N] = [-97.065, 31.95, -97.054, 31.959];
const boundary: FeatureCollection = {
  type: "FeatureCollection",
  features: [{ type: "Feature", properties: {}, geometry: { type: "Polygon", coordinates: [[[W, S], [E, S], [E, N], [W, N], [W, S]]] } }],
};
const midLng = (W + E) / 2;
const midLat = (S + N) / 2;

/** NHD-like features: a named creek along the east edge and an unnamed tributary through the middle. */
const hydro: FeatureCollection = {
  type: "FeatureCollection",
  features: [
    { type: "Feature", properties: { cls: "intermittent", name: "Cobb Creek" }, geometry: { type: "LineString", coordinates: [[E - 0.0002, N + 0.005], [E - 0.0002, S - 0.005]] } },
    { type: "Feature", properties: { cls: "intermittent", name: null }, geometry: { type: "LineString", coordinates: [[midLng, N - 0.001], [midLng, S + 0.001]] } },
  ],
};

const pipe = (over: Partial<PipelineGroup> = {}): PipelineGroup => ({
  key: "k",
  operator: "FLINT HILLS RESOURCES, LC",
  system: "s",
  commodity: "refined",
  segments: [],
  crosses: false,
  edgeM: 79,
  direction: "west",
  ...over,
});
const well = (edgeMi: number, direction = "south-east", over: Partial<PlacedOilGasWell> = {}): PlacedOilGasWell => ({
  id: String(edgeMi),
  lng: 0,
  lat: 0,
  cls: "dry",
  status: "Dry Hole",
  label: "",
  inside: false,
  edgeM: edgeMi * 1609.344,
  direction,
  ...over,
});
const record = (name: string, edgeM: number, direction: string, cls = "industrial", city = "HILLSBORO"): PlacedRecord => ({
  id: name,
  name,
  city,
  lng: 0,
  lat: 0,
  cls,
  inside: false,
  adjoining: edgeM <= 100,
  edgeM,
  direction,
});

describe("canopy", () => {
  it("grids the site about 30 m apart", () => {
    const pts = siteGrid(boundary);
    // ~1.04 km x 1.0 km: about 34 x 33 points.
    expect(pts.length).toBeGreaterThan(1000);
    expect(pts.length).toBeLessThan(1300);
  });
  it("counts forest and woody wetland classes, ignoring no-data", () => {
    const pts = [[0, 0], [1, 0], [2, 0], [3, 0], [4, 0]];
    const c = canopyFromSamples(pts, [41, 90, 71, null, 250], 100 * AC, 2024);
    expect(c.samples).toBe(3);
    expect(c.share).toBeCloseTo(2 / 3);
    expect(c.sqm / AC).toBeCloseTo(66.67, 1);
    expect(c.points).toEqual([[0, 0], [1, 0]]);
  });
});

describe("streams", () => {
  it("names the streams the canopy follows and calls a middle unnamed one central", () => {
    const pts = [
      ...Array.from({ length: 6 }, (_, i) => [E - 0.0006, S + 0.001 * (i + 1)]),
      ...Array.from({ length: 4 }, (_, i) => [midLng + 0.0003, S + 0.002 * (i + 1)]),
    ];
    const links = corridorStreams(pts, hydro, boundary);
    expect(links.labels).toEqual(["Cobb Creek", "the central drainage"]);
    expect(links.riparianShare).toBe(1);
  });
  it("finds named streams along the site and unnamed ones inside it", () => {
    expect(siteStreams(hydro, boundary)).toEqual({ named: ["Cobb Creek"], unnamedInside: true });
  });
  it("returns nothing without streams", () => {
    expect(corridorStreams([[midLng, midLat]], { type: "FeatureCollection", features: [] }, boundary).labels).toEqual([]);
  });
});

describe("H1 on-site note", () => {
  it("matches the deck wording", () => {
    const note = onSiteNote({
      wetlands: [
        { type: "Riverine", sqm: 1.56 * AC },
        { type: "Freshwater Forested/Shrub Wetland", sqm: 1.5 * AC },
        { type: "Freshwater Emergent Wetland", sqm: 0.004 * AC },
      ],
      canopySqm: 24.1 * AC,
      riparian: true,
      streams: ["the central drainage", "Cobb Creek"],
    });
    expect(note).toBe(
      "On site: NWI riverine and forested/shrub wetland features (about 3 ac in total) and riparian tree canopy (about 24 ac) along the central drainage and Cobb Creek. NWI and canopy limits are mapped, not field-delineated."
    );
  });
  it("handles nothing found and transmission lines", () => {
    expect(onSiteNote({ wetlands: [], canopySqm: 0, transmissionCrossing: 0 })).toMatch(/^No NWI wetlands and tree canopy are mapped within the site\. No transmission lines cross the site\./);
    expect(onSiteNote({ wetlands: [], canopySqm: 0, transmissionCrossing: 0, transmissionAdjoining: 1 })).toMatch(/No transmission lines cross the site; one lies within 0\.1 mi of it\./);
    expect(onSiteNote({ canopySqm: 2.5 * AC, transmissionCrossing: 1 })).toContain("tree canopy (about 3 ac). One transmission line crosses the site.");
  });
  it("formats acres", () => {
    expect(acresText(24.1 * AC)).toBe("about 24 ac");
    expect(acresText(1.56 * AC)).toBe("about 1.6 ac");
    expect(acresText(0.01 * AC)).toBe("<0.1 ac");
  });
});

describe("H2 off-site note", () => {
  it("reports the nearest pipeline, wells and the industrial cluster", () => {
    const sites = facilitySites([
      {
        dataset: "facilities",
        searchM: 5 * 1609.344,
        placed: [record("GATE PRECAST", 4.53 * 1609.344, "north-west"), record("SPARTAN COPPER INCORPORATED", 4.81 * 1609.344, "north-west"), record("ATTALA STEEL, LLC", 4.3 * 1609.344, "west")],
      },
    ]);
    const note = offSiteNote({
      pipelines: { groups: [pipe()], withinM: 2 * 1609.344 },
      wells: { placed: [well(1.04), well(1.54)], withinM: 2 * 1609.344 },
      facilities: { sites, searchedM: 5 * 1609.344 },
    });
    expect(note).toBe(
      "A refined-products pipeline lies about 80 m west of the site. O&G well records lie about 1.0–1.5 mi south-east, and industrial facilities are in Hillsboro, about 4.3–4.8 mi north-west."
    );
  });
  it("says when nothing is found", () => {
    const note = offSiteNote({
      pipelines: { groups: [], withinM: 2 * 1609.344 },
      wells: { placed: [], withinM: 2 * 1609.344 },
      facilities: { sites: [], searchedM: 10 * 1609.344 },
      towers: { placed: [], withinM: 2 * 1609.344 },
    });
    expect(note).toBe(
      "No pipelines are mapped within 2 mi of the site. No O&G well records lie within 2 mi, and no registered industrial facility lies within 10 mi. No FAA-registered towers are mapped within 2 mi."
    );
  });
});

describe("H3 contaminants note", () => {
  const sites = facilitySites([
    { dataset: "rcra_large", searchM: 1609.344, placed: [record("BOBCAT CONTRACTING, LLC", 10, "west", "transporter")] },
    { dataset: "echo", searchM: 1609.344, placed: [record("BOBCAT CONTRACTING LLC", 12, "west", "compliant"), record("T REX TRAILERS", 1590, "north-west", "compliant")] },
  ]);
  it("merges a facility listed twice and names the most specific record", () => {
    expect(sites.map((s) => [s.name, s.kind])).toEqual([
      ["Bobcat Contracting LLC", "a RCRA hazardous-waste transporter"],
      ["T Rex Trailers", "an EPA ECHO facility"],
    ]);
  });
  it("lists facilities within the search distance and other sources", () => {
    const note = contaminantsNote({
      facilities: sites,
      searchM: 1609.344,
      pipelines: { groups: [pipe()], withinM: 1609.344 },
      wells: { placed: [well(1.04), well(1.54)], withinM: 2 * 1609.344 },
    });
    expect(note).toBe(
      "Two regulated facilities lie within 1 mi: Bobcat Contracting LLC (RCRA hazardous-waste transporter) adjoining the west boundary and T Rex Trailers (EPA ECHO facility) about 1.0 mi north-west. Other potential off-site sources are the refined-products pipeline about 80 m west and O&G well records about 1.0–1.5 mi south-east."
    );
  });
  it("matches the deck when no facility is within 1 mi", () => {
    const note = contaminantsNote({ facilities: [], searchM: 1609.344, pipelines: { groups: [pipe()], withinM: 1609.344 }, wells: { placed: [well(1.04)], withinM: 3218 } });
    expect(note).toBe(
      "No regulated facility lies within 1 mi. The nearest potential off-site sources are the refined-products pipeline about 80 m west and O&G well record about 1.0 mi south-east."
    );
  });
});

describe("H4 migration", () => {
  it("infers flow toward the low edge and the stream there", () => {
    const heights = [
      { at: [W, N] as [number, number], z: 200 },
      { at: [midLng, N] as [number, number], z: 196 },
      { at: [W, S] as [number, number], z: 195 },
      { at: [E, N] as [number, number], z: 190 },
      { at: [E, midLat] as [number, number], z: 186 },
      { at: [E, S] as [number, number], z: 185.5 },
    ];
    const flow = inferFlow({ network: hydro.features }, boundary, heights);
    expect(flow).toEqual({ toward: ["south-east", "east"], receiving: "Cobb Creek" });
    expect(inferFlow(undefined, boundary, [])).toBeNull();
  });
  it("applies the screening rule", () => {
    expect(gradientOf("west", ["east"])).toBe("up");
    expect(gradientOf("west", ["east", "south"])).toBe("cross");
    expect(gradientOf("north", ["east", "south"])).toBe("cross");
    expect(gradientOf("north-west", ["east", "south"])).toBe("up");
    expect(gradientOf("south-east", ["east", "south"])).toBe("down");
    expect(gradientOf("west", [])).toBe("cross");
    expect(screenOf({ inside: true, edgeM: 0, gradient: "down" })).toBe("Moderate");
    expect(screenOf({ inside: false, edgeM: 80, gradient: "cross" })).toBe("Low–Moderate");
    expect(screenOf({ inside: false, edgeM: 80, gradient: "down" })).toBe("Low");
    expect(screenOf({ inside: false, edgeM: 400, gradient: "up" })).toBe("Low–Moderate");
    expect(screenOf({ inside: false, edgeM: 400, gradient: "cross" })).toBe("Low");
  });
  it("writes the note", () => {
    const facility: FacilitySite = { name: "Bobcat Contracting LLC", city: "", kind: "a RCRA hazardous-waste transporter", dataset: "rcra_large", inside: false, adjoining: true, edgeM: 10, direction: "west", within: true };
    const flow = { toward: ["east", "south"], receiving: "Cobb Creek" };
    const sources = screenSources({ pipelines: [pipe()], wells: [well(1.04)], facilities: [facility] }, flow);
    expect(sources.map((s) => s.screen)).toEqual(["Low–Moderate", "Low–Moderate", "Low"]);
    expect(migrationNote(flow, sources)).toBe(
      "Shallow groundwater and runoff are inferred to flow east and south toward Cobb Creek. No on-site source was identified. Bobcat Contracting LLC (adjoining to the west) and the refined-products pipeline (about 80 m west) screen Low–Moderate; all other mapped features screen Low."
    );
    expect(migrationNote(null, [])).toBe(
      "Flow direction could not be inferred (no ground heights). No on-site source was identified. No potential off-site sources were mapped nearby."
    );
  });
});

describe("H5 constraints note", () => {
  it("lists the constraints with acres", () => {
    expect(
      constraintsNote({
        streams: ["Cobb Creek"],
        flood: [{ cls: "1pct", zone: "A", sqm: 44 * AC }],
        wetlandsSqm: 3.06 * AC,
        canopySqm: 24 * AC,
        riparian: true,
        pipelines: [pipe()],
      })
    ).toBe(
      "Combined constraints for layout screening: Cobb Creek corridor, Zone A floodplain (about 44 ac), NWI features (about 3 ac), riparian tree canopy (about 24 ac) and the adjoining refined-products pipeline (about 80 m west). Acres are within the site and approximate."
    );
  });
  it("handles none", () => {
    expect(constraintsNote({ streams: [] })).toMatch(/^No mapped stream, floodplain/);
  });
});

describe("concernFacts", () => {
  it("writes only the facts whose layers are on the figure", () => {
    expect(concernFacts({}, boundary)).toEqual({});
    expect(concernFacts({ pipelines: { groups: [pipe()], withinM: 3218 } }, boundary)).toEqual({
      map_offsite: "A refined-products pipeline lies about 80 m west of the site.",
    });
    const facts = concernFacts(
      {
        hydro: { features: hydro, network: hydro.features },
        canopy: { year: 2024, sqm: 10 * AC, share: 0.04, samples: 1000, points: [[E - 0.0005, midLat]] },
        flood: { within: [{ cls: "1pct", zone: "A", sqm: 20 * AC, side: "the east side", stream: "Cobb Creek" }], siteSqm: 250 * AC },
      },
      boundary
    );
    expect(facts.map_onsite).toContain("riparian tree canopy (about 10 ac) along Cobb Creek.");
    expect(facts.map_constraints).toContain("Cobb Creek corridor, Zone A floodplain (about 20 ac) and riparian tree canopy (about 10 ac).");
    expect(concernFacts({ canopy: { year: 2024, sqm: 0, share: 0, samples: 10, points: [] } }, null)).toEqual({});
  });
});

describe('one label per place across pin layers', () => {
  it('blanks a name repeated at the same place, keeps the pins and other names', async () => {
    const { dropRepeatedLabels } = await import('@/components/report-builder/labels');
    const pin = (label: string, lng: number, lat: number) => ({ type: 'Feature' as const, properties: { label, cls: 'x' }, geometry: { type: 'Point' as const, coordinates: [lng, lat] } });
    const rcra = { type: 'FeatureCollection' as const, features: [pin('Bobcat Contracting LLC', -97.07, 31.956)] };
    const echo = { type: 'FeatureCollection' as const, features: [pin('Bobcat Contracting, LLC', -97.0705, 31.9561), pin('T Rex Trailers', -97.08, 31.97), pin('Bobcat Contracting LLC', -97.2, 31.9)] };
    const [a, b] = dropRepeatedLabels([rcra, null, echo]).filter(Boolean) as typeof echo[];
    expect(a).toBe(rcra);
    expect(b.features.map((f) => f.properties.label)).toEqual(['', 'T Rex Trailers', 'Bobcat Contracting LLC']);
    expect(b.features).toHaveLength(3);
    expect(echo.features[0].properties.label).toBe('Bobcat Contracting, LLC');
  });
});
