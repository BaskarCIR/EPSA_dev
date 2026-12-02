/**
 * Environmental regulatory database records around a site (Appendix F: F1 NPL, F2 SEMS,
 * F3 RCRA, F4 TSD/LQG/transporters, F5 storage tanks, F6 brownfields and RCRA corrective
 * action, F7 landfills, F8 TRI, F9 ECHO, F14 registered industrial facilities).
 *
 * Every dataset is described by one config: the public services it is read from (all allow
 * browser access), how a record is read and classed (legend row and pin colour), and the ASTM
 * search distance. Records are fetched in growing boxes around the site until some are found,
 * so the note can say how many lie within the search distance and, when none do, where the
 * nearest are ("The nearest five are in Hillsboro, about 3.9–4.8 mi north-west.").
 *
 * Sources: EPA Facility Registry Service program layers (FRS_INTERESTS: SEMS, SEMS_NPL, RCRA,
 * RCRA_LQG/TRANS/TSD, TRI, AIR), EPA ECHO (echogeo), EPA Cleanups in My Community (CIMC),
 * TCEQ Petroleum Storage Tanks and MSW facilities in Texas, EPA UST Finder and EPA LMOP
 * landfills elsewhere. In Colorado, the Colorado Department of Public Health and Environment
 * (CDPHE) layers replace the national ones for F1, F3, F4, F6 and F7.
 */
import { bbox as turfBbox, booleanPointInPolygon, centroid, point, polygon } from "@turf/turf";
import type { Feature, FeatureCollection, MultiPolygon, Point, Polygon } from "geojson";
import type { LegendItem, MapLayer } from "@/services/reportBuilder";
import { and, placeOf } from "./structures";
import { clipSentences } from "./noteText";

const MILE_M = 1609.344;
/** Notes print up to this many characters. */
const NOTE_MAX = 400;
/** Records whose location is only known to within this many metres (a ZIP or county centroid) are not mapped. */
const APPROX_M = 2000;
/** The outline of Texas, generalised (within a few miles), for choosing TCEQ sources. */
const TEXAS: [number, number][] = [
  [-106.65, 32.0], [-103.06, 32.0], [-103.04, 36.5], [-100.0, 36.5], [-100.0, 34.56], [-99.2, 34.37], [-97.95, 33.88],
  [-96.6, 33.85], [-95.4, 33.87], [-94.48, 33.64], [-94.04, 33.55], [-94.04, 31.99], [-93.53, 31.0], [-93.84, 29.7],
  [-94.7, 29.3], [-96.6, 28.0], [-97.2, 26.0], [-97.4, 25.84], [-99.1, 26.4], [-99.5, 27.5], [-100.3, 28.3], [-101.4, 29.77],
  [-102.4, 29.77], [-103.1, 28.98], [-104.5, 29.6], [-104.9, 30.6], [-106.0, 31.4], [-106.65, 32.0],
];

export const FRS_SERVICE = "https://geodata.epa.gov/arcgis/rest/services/OEI/FRS_INTERESTS/MapServer";
export const ECHO_SERVICE = "https://echogeo.epa.gov/arcgis/rest/services/ECHO/Facilities/MapServer/0";
export const CIMC_SERVICE = "https://services.arcgis.com/cJ9YHowT8TU7DUyn/arcgis/rest/services/Cleanups_in_my_Community_Sites/FeatureServer/0";
export const TCEQ_PST_SERVICE = "https://gisweb.tceq.texas.gov/arcgis/rest/services/Public/PST/MapServer/0";
export const TCEQ_MSW_SERVICE = "https://gisweb.tceq.texas.gov/arcgis/rest/services/Regulated_Facilities_Viewer/Regulated_Facilities_Viewer/MapServer/2";
export const UST_FINDER_SERVICE = "https://services.arcgis.com/cJ9YHowT8TU7DUyn/arcgis/rest/services/UST_Finder_Feature_Layer_2/FeatureServer/0";
export const LMOP_SERVICE = "https://services.arcgis.com/cJ9YHowT8TU7DUyn/arcgis/rest/services/New_Landfills/FeatureServer/0";
/** Colorado Department of Public Health and Environment (CDPHE) public layers on ArcGIS Online. */
export const CDPHE = "https://services3.arcgis.com/66aUo8zsujfVXRIT/arcgis/rest/services";
/** EPA FRS RCRA TSD facilities (EnviroAtlas copy of FRS_INTERESTS). */
export const ENVIROATLAS_RCRA_TSD = "https://services.arcgis.com/cJ9YHowT8TU7DUyn/arcgis/rest/services/FRS_INTERESTS_RCRA_TSD/FeatureServer/0";
/** Colorado, generalised (its borders follow lines of latitude and longitude). */
const COLORADO: [number, number][] = [[-109.06, 36.99], [-102.04, 36.99], [-102.04, 41.0], [-109.06, 41.0], [-109.06, 36.99]];
const STATES: Record<StateCode, [number, number][]> = { TX: TEXAS, CO: COLORADO };
export type StateCode = "TX" | "CO";

export type DatasetId = "npl" | "sems" | "rcra" | "rcra_large" | "tanks" | "brownfields" | "landfills" | "tri" | "echo" | "facilities";

/** A legend row / pin colour, and the words a note uses for one record of it. */
export interface RecordClass {
  key: string;
  label: string;
  color: string;
  /** "transporter", "LQG" … (shown after a record's name). */
  noun: string;
}

/** One regulatory record. */
export interface RegRecord {
  id: string;
  name: string;
  city: string;
  lng: number;
  lat: number;
  /** Class key (see RecordClass). */
  cls: string;
  /** Location known only roughly (ZIP / county centroid): counted, not mapped. */
  approx?: boolean;
}

type Attributes = Record<string, unknown>;

/** One ArcGIS layer a source reads, and how a row becomes a record (null: skip it). */
export interface SourceQuery {
  url: string;
  where?: string;
  fields: string;
  /**
   * Where a record is when its attributes have no coordinates: the feature's point, or the
   * centre of its area (polygon layers). Passed to ``read`` as [lng, lat].
   */
  location?: "point" | "centroid";
  read: (a: Attributes, at?: [number, number]) => RegRecord | null | undefined;
}

export interface DatasetSource {
  key: string;
  /** Publisher and dataset as the note cites it. */
  citation: string;
  /** "NPL site" / "NPL sites". */
  one: string;
  many: string;
  classes: RecordClass[];
  queries: SourceQuery[];
  /** Only covers this state (TCEQ in Texas, CDPHE in Colorado): used for sites there, else the next source. */
  state?: StateCode;
  /** Added to the note, e.g. what the national fallback leaves out. */
  caveat?: string;
}

export interface DatasetConfig {
  id: DatasetId;
  /** Layer / figure name. */
  label: string;
  /** The fact the note fills ({{map_npl}}). */
  fact: string;
  /** Fact naming the source used, where it depends on the state. */
  sourceFact?: string;
  /** ASTM search distance (mi). */
  searchMi: number;
  /** How far to look for the nearest records when none are within the search distance (mi). */
  contextMi: number;
  /** Sources in order of preference (state-only ones first). */
  sources: DatasetSource[];
  /** An extra sentence on the records within the search distance (ECHO: violations). */
  summary?: (within: PlacedRecord[]) => string;
}

// ------------------------------------------------------------------ reading records

const str = (v: unknown) => (v === null || v === undefined ? "" : String(v).trim());
const num = (v: unknown) => (v === null || v === undefined || v === "" ? NaN : Number(v));
const approx = (v: unknown) => Number.isFinite(num(v)) && num(v) > APPROX_M;
/** The city in an address like "960 Vallejo St, Denver CO 80204". */
const cityOf = (address: string) => address.split(",")[1]?.replace(/\b[A-Z]{2}\b\s*\d{5}.*$/, "").trim() ?? "";

/** A record from an EPA FRS program layer. */
const frsRecord = (cls: string) => (a: Attributes): RegRecord | null => ({
  id: str(a.REGISTRY_ID) || `${a.LONGITUDE83},${a.LATITUDE83}`,
  name: str(a.PRIMARY_NAME),
  city: str(a.CITY_NAME),
  lng: num(a.LONGITUDE83),
  lat: num(a.LATITUDE83),
  cls,
  approx: approx(a.ACCURACY_VALUE),
});
const FRS_FIELDS = "REGISTRY_ID,PRIMARY_NAME,CITY_NAME,LATITUDE83,LONGITUDE83,ACCURACY_VALUE,ACTIVE_STATUS,INTEREST_TYPE";
const frs = (layer: number, cls: string, read?: (a: Attributes) => RegRecord | null): SourceQuery => ({
  url: `${FRS_SERVICE}/${layer}`,
  fields: FRS_FIELDS,
  read: read ?? frsRecord(cls),
});

/** ECHO compliance class of a facility. */
export function echoClass(a: Attributes): string {
  const status = str(a.FAC_CURR_COMPLIANCE_STATUS).toLowerCase();
  if (str(a.FAC_CURR_SNC_FLG) === "Y" || status.startsWith("significant")) return "snc";
  if (status.startsWith("violation")) return "violation";
  if (status.startsWith("no violation")) return "compliant";
  return "unknown";
}

const count = (n: number) => (["no", "one", "two", "three", "four", "five", "six", "seven", "eight", "nine", "ten"][n] ?? String(n));
const capital = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

/** The ECHO sentence on violations, e.g. "None has current violations." */
export function echoSummary(within: PlacedRecord[]): string {
  if (!within.length) return "";
  const snc = within.filter((r) => r.cls === "snc").length;
  const flagged = within.filter((r) => r.cls === "snc" || r.cls === "violation").length;
  const unknown = within.filter((r) => r.cls === "unknown").length;
  let text: string;
  if (!flagged) text = within.length === 1 ? "It has no current violations." : "None has current violations.";
  else {
    const n = within.length === 1 ? "It has" : `${capital(count(flagged))} ${flagged > 1 ? "have" : "has"}`;
    text = `${n} current violations${snc ? ` (${count(snc)} significant)` : ""}.`;
  }
  if (unknown && unknown < within.length) text += ` Compliance status is unknown for ${count(unknown)}.`;
  return text;
}

export const DATASETS: Record<DatasetId, DatasetConfig> = {
  npl: {
    id: "npl",
    label: "Superfund Site – National Priorities List (NPL)",
    fact: "map_npl",
    sourceFact: "map_npl_source",
    searchMi: 1,
    contextMi: 25,
    sources: [
      {
        key: "cdphe-superfund",
        citation: "Colorado Department of Public Health and Environment (CDPHE) Superfund and NPL sites",
        one: "Superfund site",
        many: "Superfund sites",
        state: "CO",
        classes: [
          { key: "npl", label: "Superfund Site – National Priorities List (NPL)", color: "#2E8B57", noun: "NPL site" },
          { key: "proposed", label: "Superfund Site – Proposed NPL", color: "#FFC000", noun: "proposed NPL site" },
          { key: "deleted", label: "Superfund Site – Deleted from NPL", color: "#A6A6A6", noun: "deleted NPL site" },
          { key: "other", label: "Superfund Site – Other State Site", color: "#C00000", noun: "other state Superfund site" },
        ],
        queries: [
          {
            url: `${CDPHE}/CDPHE_Superfund/FeatureServer/0`,
            fields: "ID,NAME,Site,CITY,SiteStatus",
            location: "centroid",
            read: (a, at) => {
              const status = str(a.SiteStatus).toUpperCase();
              return at && {
                id: str(a.ID) || str(a.NAME),
                name: str(a.NAME) || str(a.Site),
                city: str(a.CITY),
                lng: at[0],
                lat: at[1],
                cls: status === "NPL ACTIVE" ? "npl" : status.includes("PROPOSED") ? "proposed" : status === "NPL DELETED" ? "deleted" : "other",
              };
            },
          },
        ],
      },
      {
        key: "frs-npl",
        citation: "EPA Superfund National Priorities List (SEMS NPL sites), via EPA Facility Registry Service",
        one: "NPL site",
        many: "NPL sites",
        classes: [{ key: "npl", label: "Superfund Site – National Priorities List (NPL)", color: "#2E8B57", noun: "NPL site" }],
        queries: [frs(22, "npl")],
      },
    ],
  },
  sems: {
    id: "sems",
    label: "Superfund Enterprise Management System (SEMS) Site",
    fact: "map_sems",
    searchMi: 0.5,
    contextMi: 25,
    sources: [
      {
        key: "frs-sems",
        citation: "EPA Superfund Enterprise Management System (SEMS), via EPA Facility Registry Service",
        one: "SEMS site",
        many: "SEMS sites",
        classes: [
          { key: "npl", label: "SEMS Site – NPL", color: "#2E8B57", noun: "NPL" },
          { key: "sems", label: "SEMS Site – Non-NPL", color: "#C00000", noun: "non-NPL" },
        ],
        queries: [frs(22, "npl"), frs(21, "sems")],
      },
    ],
  },
  rcra: {
    id: "rcra",
    label: "RCRA Site",
    fact: "map_rcra",
    sourceFact: "map_rcra_source",
    searchMi: 1,
    contextMi: 10,
    sources: [
      {
        key: "cdphe-rcra",
        citation: "Colorado Department of Public Health and Environment (CDPHE) RCRA handlers and RCRA corrective action sites",
        one: "RCRA site",
        many: "RCRA sites",
        state: "CO",
        classes: [
          { key: "corrective", label: "RCRA Corrective Action Site", color: "#70AD47", noun: "corrective action" },
          { key: "active", label: "RCRA Site – Active Handler", color: "#B5E61D", noun: "active handler" },
        ],
        queries: [
          {
            url: `${CDPHE}/RCRA/FeatureServer/0`,
            fields: "Handler_ID,Handler_name,City",
            location: "point",
            read: (a, at) =>
              at && { id: str(a.Handler_ID) || `${at[0]},${at[1]}`, name: str(a.Handler_name), city: str(a.City), lng: at[0], lat: at[1], cls: "active" },
          },
          {
            url: `${CDPHE}/RCRA_corrective_action/FeatureServer/0`,
            fields: "Handler_ID,facility_names,address",
            location: "point",
            read: (a, at) =>
              at && {
                id: str(a.Handler_ID) || `${at[0]},${at[1]}`,
                name: str(a.facility_names),
                city: cityOf(str(a.address)),
                lng: at[0],
                lat: at[1],
                cls: "corrective",
              },
          },
        ],
      },
      {
        key: "frs-rcra",
        citation: "EPA RCRAInfo handler records, via EPA Facility Registry Service",
        one: "RCRA site",
        many: "RCRA sites",
        classes: [
          { key: "active", label: "RCRA Site – Active", color: "#B5E61D", noun: "active" },
          { key: "inactive", label: "RCRA Site – Inactive", color: "#B9A08C", noun: "inactive" },
        ],
        queries: [
          frs(15, "active", (a) => {
            const r = frsRecord("active")(a);
            if (!r) return r;
            return { ...r, cls: str(a.ACTIVE_STATUS) === "Y" ? "active" : "inactive" };
          }),
        ],
      },
    ],
  },
  rcra_large: {
    id: "rcra_large",
    label: "Hazardous Waste TSD Facility, LQG or Transporter",
    fact: "map_rcra_large",
    sourceFact: "map_rcra_large_source",
    searchMi: 1,
    contextMi: 10,
    sources: [
      {
        key: "cdphe-generators",
        citation:
          "Colorado Department of Public Health and Environment (CDPHE) hazardous waste generators (LQG, SQG, VSQG); TSD facilities and transporters – EPA Facility Registry Service",
        one: "hazardous waste generator, TSD facility or transporter",
        many: "hazardous waste generators, TSD facilities or transporters",
        state: "CO",
        classes: [
          { key: "tsd", label: "Treatment, Storage and Disposal (TSD) Facility", color: "#7030A0", noun: "TSD facility" },
          { key: "lqg", label: "Large Quantity Generator (LQG)", color: "#FF6600", noun: "LQG" },
          { key: "sqg", label: "Small Quantity Generator (SQG)", color: "#FFA64D", noun: "SQG" },
          { key: "vsqg", label: "Very Small Quantity Generator (VSQG)", color: "#FFD9B3", noun: "VSQG" },
          { key: "transporter", label: "Hazardous Waste Transporter", color: "#FFC000", noun: "transporter" },
        ],
        queries: [
          {
            url: `${CDPHE}/RCRA/FeatureServer/0`,
            where: "Generator_Status IN ('LQG','SQG','VSG')",
            fields: "Handler_ID,Handler_name,City,Generator_Status",
            location: "point",
            read: (a, at) => {
              const status = str(a.Generator_Status).toUpperCase();
              return at && {
                id: str(a.Handler_ID) || `${at[0]},${at[1]}`,
                name: str(a.Handler_name),
                city: str(a.City),
                lng: at[0],
                lat: at[1],
                cls: status === "LQG" ? "lqg" : status === "SQG" ? "sqg" : "vsqg",
              };
            },
          },
          { url: ENVIROATLAS_RCRA_TSD, fields: FRS_FIELDS, read: frsRecord("tsd") },
          frs(19, "transporter"),
        ],
      },
      {
        key: "frs-rcra-large",
        citation: "EPA RCRAInfo handler records (TSD, LQG, transporters), via EPA Facility Registry Service",
        one: "TSD facility, LQG or transporter",
        many: "TSD facilities, LQGs or transporters",
        classes: [
          { key: "tsd", label: "Treatment, Storage and Disposal (TSD) Facility", color: "#7030A0", noun: "TSD facility" },
          { key: "lqg", label: "Large Quantity Generator (LQG)", color: "#FF6600", noun: "LQG" },
          { key: "transporter", label: "Hazardous Waste Transporter", color: "#FFC000", noun: "transporter" },
        ],
        queries: [frs(20, "tsd"), frs(18, "lqg"), frs(19, "transporter")],
      },
    ],
  },
  tanks: {
    id: "tanks",
    label: "Storage Tank Site",
    fact: "map_tanks",
    sourceFact: "map_tanks_source",
    searchMi: 0.5,
    contextMi: 10,
    sources: [
      {
        key: "tceq-pst",
        citation: "TCEQ Petroleum Storage Tank (PST) registrations",
        one: "PST site",
        many: "PST sites",
        state: "TX",
        classes: [
          { key: "active", label: "PST Site – Active Tanks", color: "#FF8C00", noun: "active tanks" },
          { key: "inactive", label: "PST Site – No Active Tanks", color: "#A6A6A6", noun: "no active tanks" },
        ],
        queries: [
          {
            url: TCEQ_PST_SERVICE,
            fields: "pst_id,FACILITY_NAME,CITY,lat_dd,long_dd,NUM_ACTIVE_UST,horz_acc",
            read: (a) => ({
              id: str(a.pst_id) || `${a.long_dd},${a.lat_dd}`,
              name: str(a.FACILITY_NAME),
              city: str(a.CITY),
              lng: num(a.long_dd),
              lat: num(a.lat_dd),
              cls: num(a.NUM_ACTIVE_UST) > 0 ? "active" : "inactive",
              approx: approx(a.horz_acc),
            }),
          },
        ],
      },
      {
        key: "ust-finder",
        citation: "EPA UST Finder (underground storage tank facilities)",
        one: "UST facility",
        many: "UST facilities",
        classes: [
          { key: "open", label: "UST Facility – Open Tanks", color: "#FF8C00", noun: "open tanks" },
          { key: "closed", label: "UST Facility – Closed Tanks", color: "#A6A6A6", noun: "closed tanks" },
        ],
        caveat: "UST Finder covers underground tanks only.",
        queries: [
          {
            url: UST_FINDER_SERVICE,
            fields: "Facility_ID,Name,City,Latitude,Longitude,Open_USTs",
            read: (a) => ({
              id: str(a.Facility_ID) || `${a.Longitude},${a.Latitude}`,
              name: str(a.Name),
              city: str(a.City),
              lng: num(a.Longitude),
              lat: num(a.Latitude),
              cls: num(a.Open_USTs) > 0 ? "open" : "closed",
            }),
          },
        ],
      },
    ],
  },
  brownfields: {
    id: "brownfields",
    label: "Brownfields and RCRA Corrective Action Site",
    fact: "map_brownfields",
    sourceFact: "map_brownfields_source",
    searchMi: 1,
    contextMi: 15,
    sources: [
      {
        key: "cdphe-cleanups",
        citation:
          "Colorado Department of Public Health and Environment (CDPHE) Brownfields, Voluntary Cleanup (VCUP), institutional control, UMTRA uranium mill tailings and federal facility sites",
        one: "brownfields or cleanup site",
        many: "brownfields or cleanup sites",
        state: "CO",
        classes: [
          { key: "brownfield", label: "Brownfields Site", color: "#FFA500", noun: "Brownfields site" },
          { key: "vcup", label: "Voluntary Cleanup (VCUP) Site", color: "#70AD47", noun: "VCUP site" },
          { key: "ic", label: "Institutional Control (Environmental Covenant)", color: "#4472C4", noun: "institutional control" },
          { key: "umtra", label: "Uranium Mill Tailings (UMTRA) Site", color: "#C00000", noun: "UMTRA site" },
          { key: "federal", label: "Federal Facility", color: "#7F7F7F", noun: "federal facility" },
        ],
        queries: [
          {
            url: `${CDPHE}/CDPHE_Brownfield/FeatureServer/0`,
            where: "SitStts IS NULL OR SitStts <> 'Withdrawn'",
            fields: "FID,Site,City",
            location: "point",
            read: (a, at) => at && { id: `bf-${str(a.FID)}`, name: str(a.Site), city: str(a.City), lng: at[0], lat: at[1], cls: "brownfield" },
          },
          {
            url: `${CDPHE}/Voluntary_Cleanup_and_Redevelopment_Program_(VCUP)_new/FeatureServer/0`,
            where: "AppStatus IS NULL OR AppStatus <> 'WITHDRAWN'",
            fields: "RV_Nmbr,Site,CityNam",
            location: "point",
            read: (a, at) => at && { id: str(a.RV_Nmbr) || `${at[0]},${at[1]}`, name: str(a.Site), city: str(a.CityNam), lng: at[0], lat: at[1], cls: "vcup" },
          },
          {
            url: `${CDPHE}/Institutional_Controls_PROD_local/FeatureServer/0`,
            fields: "PGM_ID,Site,Desc_",
            location: "centroid",
            read: (a, at) => at && { id: str(a.PGM_ID) || `${at[0]},${at[1]}`, name: str(a.Site) || str(a.Desc_), city: "", lng: at[0], lat: at[1], cls: "ic" },
          },
          {
            url: `${CDPHE}/UMTRA/FeatureServer/0`,
            fields: "NAME,Site",
            location: "centroid",
            read: (a, at) => at && { id: `umtra-${str(a.NAME)}`, name: str(a.Site) || str(a.NAME), city: "", lng: at[0], lat: at[1], cls: "umtra" },
          },
          {
            url: `${CDPHE}/FederalFacilities3/FeatureServer/0`,
            fields: "Site,Site_name",
            location: "point",
            read: (a, at) => at && { id: `fed-${str(a.Site)}`, name: str(a.Site_name) || str(a.Site), city: "", lng: at[0], lat: at[1], cls: "federal" },
          },
        ],
      },
      {
        key: "cimc",
        citation: "EPA Cleanups in My Community (CIMC)",
        one: "Brownfields or RCRA Corrective Action site",
        many: "Brownfields or RCRA Corrective Action sites",
        classes: [
          { key: "brownfield", label: "Brownfields Property", color: "#FFA500", noun: "Brownfields property" },
          { key: "rcra-ca", label: "RCRA Corrective Action Site", color: "#70AD47", noun: "RCRA Corrective Action" },
        ],
        queries: [
          {
            url: CIMC_SERVICE,
            where: "MAP_SYMBOL_CODE LIKE '%B%' OR MAP_SYMBOL_CODE LIKE '%R%'",
            fields: "REGISTRY_ID,PRIMARY_NAME,BF_PROPERTY_NAME,RCRA_HANDLER_NAME,CITY_NAME,LATITUDE,LONGITUDE,MAP_SYMBOL_CODE",
            read: (a) => {
              const code = str(a.MAP_SYMBOL_CODE);
              const brownfield = code.includes("B");
              return {
                id: str(a.REGISTRY_ID) || `${a.LONGITUDE},${a.LATITUDE}`,
                name: str(a.PRIMARY_NAME) || str(brownfield ? a.BF_PROPERTY_NAME : a.RCRA_HANDLER_NAME),
                city: str(a.CITY_NAME),
                lng: num(a.LONGITUDE),
                lat: num(a.LATITUDE),
                cls: brownfield ? "brownfield" : "rcra-ca",
              };
            },
          },
        ],
      },
    ],
  },
  landfills: {
    id: "landfills",
    label: "Landfill",
    fact: "map_landfills",
    sourceFact: "map_landfills_source",
    searchMi: 5,
    contextMi: 25,
    sources: [
      {
        key: "cdphe-landfills",
        citation:
          "Colorado Department of Public Health and Environment (CDPHE) solid waste facilities, operating commercial landfills and closed landfills",
        one: "landfill",
        many: "landfills",
        state: "CO",
        classes: [
          { key: "open", label: "Landfill – Operating", color: "#FFD700", noun: "operating" },
          { key: "release", label: "Closed Landfill – Known or Suspected Release", color: "#C00000", noun: "closed, with a known or suspected release" },
          { key: "closed", label: "Landfill – Closed", color: "#A6A6A6", noun: "closed" },
        ],
        queries: [
          {
            url: `${CDPHE}/Solid_Waste_Facilities/FeatureServer/0`,
            where: "Category = 'landfill'",
            fields: "LocationID,Facility,City",
            location: "point",
            read: (a, at) => at && { id: str(a.LocationID) || `${at[0]},${at[1]}`, name: str(a.Facility), city: str(a.City), lng: at[0], lat: at[1], cls: "open" },
          },
          {
            url: `${CDPHE}/Colorado_Operating_Commercial_Landfills/FeatureServer/0`,
            fields: "PGM_SITE_N,PGM_CITY_N,Latitude,Longitude",
            read: (a) => ({ id: `op-${str(a.PGM_SITE_N)}`, name: str(a.PGM_SITE_N), city: str(a.PGM_CITY_N), lng: num(a.Longitude), lat: num(a.Latitude), cls: "open" }),
          },
          {
            url: `${CDPHE}/ClosedLandfillsColorado/FeatureServer/0`,
            fields: "Facility_Name,City,Latitude,Longitude,Known_Suspect_Release",
            read: (a) => ({
              id: `closed-${str(a.Facility_Name)}`,
              name: str(a.Facility_Name),
              city: str(a.City),
              lng: num(a.Longitude),
              lat: num(a.Latitude),
              cls: str(a.Known_Suspect_Release).toUpperCase() === "Y" ? "release" : "closed",
            }),
          },
        ],
      },
      {
        key: "tceq-msw",
        citation: "TCEQ municipal solid waste (MSW) facilities",
        one: "permitted landfill",
        many: "permitted landfills",
        state: "TX",
        classes: [{ key: "landfill", label: "Landfill (MSW Permit)", color: "#FFD700", noun: "landfill" }],
        queries: [
          {
            url: TCEQ_MSW_SERVICE,
            fields: "RN,REG_ENT_NAME,NEAR_CITY,LAT_DD,LONG_DD,HORZ_ACC",
            read: (a) => ({
              id: str(a.RN) || `${a.LONG_DD},${a.LAT_DD}`,
              name: str(a.REG_ENT_NAME),
              city: str(a.NEAR_CITY),
              lng: num(a.LONG_DD),
              lat: num(a.LAT_DD),
              cls: "landfill",
              approx: approx(a.HORZ_ACC),
            }),
          },
        ],
      },
      {
        key: "lmop",
        citation: "EPA Landfill Methane Outreach Program (LMOP) Landfill Database",
        one: "landfill",
        many: "landfills",
        classes: [
          { key: "open", label: "Landfill – Open", color: "#FFD700", noun: "open" },
          { key: "closed", label: "Landfill – Closed", color: "#A6A6A6", noun: "closed" },
        ],
        caveat: "LMOP lists municipal solid waste landfills only; state records were not searched.",
        queries: [
          {
            url: LMOP_SERVICE,
            fields: "ghgrp_id,landfill_name,county_state,current_landfill_status,latitude,longitude",
            read: (a) => ({
              id: str(a.ghgrp_id) || str(a.landfill_name) || `${a.longitude},${a.latitude}`,
              name: str(a.landfill_name),
              city: "",
              lng: num(a.longitude),
              lat: num(a.latitude),
              cls: str(a.current_landfill_status).toLowerCase() === "closed" ? "closed" : "open",
            }),
          },
        ],
      },
    ],
  },
  tri: {
    id: "tri",
    label: "Toxics Release Inventory (TRI) Facility",
    fact: "map_tri",
    searchMi: 1,
    contextMi: 10,
    sources: [
      {
        key: "frs-tri",
        citation: "EPA Toxics Release Inventory (TRI), via EPA Facility Registry Service",
        one: "TRI facility",
        many: "TRI facilities",
        classes: [{ key: "tri", label: "TRI Facility", color: "#800080", noun: "TRI reporter" }],
        queries: [frs(23, "tri")],
      },
    ],
  },
  echo: {
    id: "echo",
    label: "EPA ECHO Facility",
    fact: "map_echo",
    searchMi: 1,
    contextMi: 10,
    summary: echoSummary,
    sources: [
      {
        key: "echo",
        citation: "EPA Enforcement and Compliance History Online (ECHO), active facilities",
        one: "active ECHO facility",
        many: "active ECHO facilities",
        classes: [
          { key: "snc", label: "Significant Violation", color: "#E60000", noun: "significant violation" },
          { key: "violation", label: "Violation Identified", color: "#FFE600", noun: "violation identified" },
          { key: "compliant", label: "No Violations Identified", color: "#2BB5E8", noun: "no violations" },
          { key: "unknown", label: "Compliance Information Unavailable or Unknown", color: "#BFBFBF", noun: "compliance unknown" },
        ],
        queries: [
          {
            url: ECHO_SERVICE,
            where: "FAC_ACTIVE_FLAG = 'Y'",
            fields: "REGISTRY_ID,FAC_NAME,FAC_CITY,FAC_LAT,FAC_LONG,FAC_ACCURACY_METERS,FAC_CURR_COMPLIANCE_STATUS,FAC_CURR_SNC_FLG",
            read: (a) => ({
              id: str(a.REGISTRY_ID) || `${a.FAC_LONG},${a.FAC_LAT}`,
              name: str(a.FAC_NAME),
              city: str(a.FAC_CITY),
              lng: num(a.FAC_LONG),
              lat: num(a.FAC_LAT),
              cls: echoClass(a),
              approx: approx(a.FAC_ACCURACY_METERS),
            }),
          },
        ],
      },
    ],
  },
  facilities: {
    id: "facilities",
    label: "Nearby Registered Facility",
    fact: "map_facilities",
    searchMi: 1,
    contextMi: 10,
    sources: [
      {
        key: "frs-industrial",
        citation: "EPA Facility Registry Service (TRI reporters, air permits, RCRA LQG and TSD facilities)",
        one: "registered industrial facility",
        many: "registered industrial facilities",
        classes: [{ key: "industrial", label: "Nearby Registered Facility", color: "#C00000", noun: "industrial" }],
        queries: [frs(23, "industrial"), frs(1, "industrial"), frs(18, "industrial"), frs(20, "industrial")],
      },
    ],
  },
};

export function datasetConfig(key: string | null | undefined): DatasetConfig | null {
  return key && key in DATASETS ? DATASETS[key as DatasetId] : null;
}

/** One record per id; a record listed under several classes keeps the class listed first in the source. */
export function mergeRecords(records: RegRecord[], classes: RecordClass[]): RegRecord[] {
  const rank = (cls: string) => {
    const i = classes.findIndex((c) => c.key === cls);
    return i < 0 ? classes.length : i;
  };
  const byId = new Map<string, RegRecord>();
  for (const r of records) {
    if (!Number.isFinite(r.lng) || !Number.isFinite(r.lat)) continue;
    const seen = byId.get(r.id);
    if (!seen || rank(r.cls) < rank(seen.cls)) byId.set(r.id, seen ? { ...r, approx: r.approx && seen.approx } : r);
  }
  // The same place registered twice ("ATTALA STEEL, LLC" and "ATTALA STEEL LLC" at one plant) is one record.
  const out: RegRecord[] = [];
  const key = (name: string) => name.toUpperCase().replace(/[^A-Z0-9]/g, "");
  for (const r of byId.values()) {
    const twin = r.name
      ? out.find((o) => key(o.name) === key(r.name) && Math.abs(o.lng - r.lng) < 0.002 && Math.abs(o.lat - r.lat) < 0.002)
      : undefined;
    if (!twin) out.push(r);
    else if (rank(r.cls) < rank(twin.cls)) twin.cls = r.cls;
  }
  return out;
}

// ------------------------------------------------------------------ placing records

export interface PlacedRecord extends RegRecord {
  inside: boolean;
  adjoining: boolean;
  edgeM: number;
  direction: string;
}

/** Records placed against the site (inside, distance to its edge, direction), nearest first. */
export function placeRecords(records: RegRecord[], boundary: FeatureCollection): PlacedRecord[] {
  return records
    .map((r) => ({ ...r, ...placeOf(point([r.lng, r.lat]), boundary) }))
    .sort((a, b) => a.edgeM - b.edgeM);
}

type Area = Feature<Polygon | MultiPolygon>;
const areas = (boundary: FeatureCollection) =>
  boundary.features.filter((f): f is Area => f.geometry?.type === "Polygon" || f.geometry?.type === "MultiPolygon");

/** The site's extent widened by ``metres`` on every side. */
export function boxAround(boundary: FeatureCollection, metres: number): [number, number, number, number] {
  const [w, s, e, n] = turfBbox({ type: "FeatureCollection", features: areas(boundary) });
  const dLat = metres / 111_320;
  const dLng = metres / (111_320 * Math.cos((((s + n) / 2) * Math.PI) / 180));
  return [w - dLng, s - dLat, e + dLng, n + dLat];
}

/** Whether the site, or ground within ``marginM`` of it, lies in ``state``. */
export function inState(boundary: FeatureCollection, state: StateCode, marginM = 0): boolean {
  const outline = polygon([STATES[state]]);
  const centre = centroid({ type: "FeatureCollection", features: areas(boundary) });
  if (booleanPointInPolygon(centre, outline)) return true;
  if (!marginM) return false;
  const [w, s, e, n] = boxAround(boundary, marginM);
  return [[w, s], [w, n], [e, s], [e, n]].some((c) => booleanPointInPolygon(point(c), outline));
}

/** Whether all the ground within ``marginM`` of the site lies in ``state`` (not near a state line). */
export function wellInside(boundary: FeatureCollection, state: StateCode, marginM: number): boolean {
  const outline = polygon([STATES[state]]);
  const [w, s, e, n] = boxAround(boundary, marginM);
  return [[w, s], [w, n], [e, s], [e, n]].every((c) => booleanPointInPolygon(point(c), outline));
}

/** Whether the site, or ground within ``marginM`` of it, lies in Texas. */
export const inTexas = (boundary: FeatureCollection, marginM = 0) => inState(boundary, "TX", marginM);

/** The distances (mi) searched in turn: the search distance, then wider until the context distance. */
export function searchSteps(config: DatasetConfig): number[] {
  const wider = [2, 5, 10, 15, 25].filter((mi) => mi > config.searchMi && mi < config.contextMi);
  return [config.searchMi, ...wider, Math.max(config.contextMi, config.searchMi)].filter((v, i, all) => all.indexOf(v) === i);
}

// ------------------------------------------------------------------ fetching

async function queryLayer(q: SourceQuery, box: [number, number, number, number]): Promise<{ records: RegRecord[]; truncated: boolean }> {
  const params = new URLSearchParams({
    where: q.where ?? "1=1",
    geometry: box.map((v) => v.toFixed(5)).join(","),
    geometryType: "esriGeometryEnvelope",
    inSR: "4326",
    spatialRel: "esriSpatialRelIntersects",
    outFields: q.fields,
    returnGeometry: q.location === "point" ? "true" : "false",
    f: "json",
  });
  if (q.location) params.set("outSR", "4326");
  if (q.location === "centroid") params.set("returnCentroid", "true");
  const response = await fetch(`${q.url}/query?${params}`);
  if (!response.ok) throw new Error(`${new URL(q.url).hostname} answered ${response.status}`);
  type Xy = { x?: number; y?: number } | null | undefined;
  const body = (await response.json()) as {
    error?: { message?: string };
    exceededTransferLimit?: boolean;
    features?: { attributes: Attributes; geometry?: Xy; centroid?: Xy }[];
  };
  if (body.error) throw new Error(`${new URL(q.url).hostname}: ${body.error.message ?? "query failed"}`);
  const at = (g: Xy): [number, number] | undefined =>
    g && Number.isFinite(g.x) && Number.isFinite(g.y) ? [g.x as number, g.y as number] : undefined;
  const records = (body.features ?? [])
    .map((f) => q.read(f.attributes, at(q.location === "centroid" ? f.centroid : f.geometry)))
    .filter((r): r is RegRecord => !!r);
  return { records, truncated: !!body.exceededTransferLimit };
}

export interface RegulatoryFound {
  config: DatasetConfig;
  source: DatasetSource;
  /** Mapped records found in the last box searched, nearest first. */
  placed: PlacedRecord[];
  /** Records with only approximate locations that would fall within the search distance. */
  approxWithin: number;
  /** How far around the site was searched (m). */
  searchedM: number;
  /** A service returned its maximum number of records: counts are lower bounds. */
  truncated: boolean;
}

async function searchSource(config: DatasetConfig, source: DatasetSource, boundary: FeatureCollection): Promise<RegulatoryFound> {
  const searchM = config.searchMi * MILE_M;
  let last: RegulatoryFound | null = null;
  for (const mi of searchSteps(config)) {
    const reachM = mi * MILE_M;
    const box = boxAround(boundary, reachM);
    const results = await Promise.all(source.queries.map((q) => queryLayer(q, box)));
    const merged = mergeRecords(results.flatMap((r) => r.records), source.classes);
    const placed = placeRecords(merged, boundary);
    const mapped = placed.filter((r) => !r.approx);
    const approxWithin = placed.filter((r) => r.approx && (r.inside || r.edgeM <= searchM)).length;
    last = { config, source, placed: mapped, approxWithin, searchedM: reachM, truncated: results.some((r) => r.truncated) };
    // The box reaches further at its corners: only records within this step's distance are surely the nearest.
    if (mapped.some((r) => r.inside || r.edgeM <= reachM)) break;
  }
  return last!;
}

const cache = new Map<string, Promise<RegulatoryFound>>();

/**
 * The records of a dataset around the site, from the first source that covers it (TCEQ in
 * Texas, CDPHE in Colorado; national elsewhere, or when the state source has nothing near).
 */
export function regulatoryRecords(config: DatasetConfig, boundary: FeatureCollection): Promise<RegulatoryFound> {
  const shape = JSON.stringify(areas(boundary).map((f) => f.geometry));
  const key = `${config.id}|${config.searchMi}|${config.contextMi}|${shape}`;
  let found = cache.get(key);
  if (!found) {
    found = (async () => {
      const sources = config.sources.filter((s) => !s.state || inState(boundary, s.state, config.searchMi * MILE_M));
      let result: RegulatoryFound | null = null;
      for (const source of sources) {
        result = await searchSource(config, source, boundary);
        // A state source with nothing near gives way to the national one only by a state line,
        // where the records over the line are not in it.
        if (result.placed.length || !source.state || wellInside(boundary, source.state, config.contextMi * MILE_M)) break;
      }
      if (!result) throw new Error(`No source covers ${config.label}`);
      return result;
    })();
    found.catch(() => cache.delete(key));
    cache.set(key, found);
  }
  return found;
}

// ------------------------------------------------------------------ map, legend and note

const MAX_PINS = 400;
const MAX_LABELS = 6;

// Not after an apostrophe: "MOORE'S" -> "Moore's".
const titleCase = (s: string) => s.toLowerCase().replace(/(?<!['’])\b[a-z]/g, (c) => c.toUpperCase());
/** A name as it reads in a sentence: "BOBCAT CONTRACTING, LLC" -> "Bobcat Contracting LLC". */
export const orgName = (s: string) =>
  titleCase(s.trim())
    .replace(/\s*,\s*/g, " ")
    .replace(/\b(Lc|Llc|Lp|Llp|Usa|Inc|Ii|Iii|Tx|Txdot|Wwtp|Pst|Ust|Okc|Csc|Epa|Tceq)\b/g, (m) => (m === "Inc" ? m : m.toUpperCase()))
    .replace(/\s+/g, " ");

/**
 * Pins for the map, coloured by class: the records within the search distance and the
 * nearest beyond it are labelled with their names.
 */
export function regulatoryPins(found: Pick<RegulatoryFound, "config" | "source" | "placed">): FeatureCollection<Point> {
  const searchM = found.config.searchMi * MILE_M;
  const colours = new Map(found.source.classes.map((c) => [c.key, c.color]));
  const named = found.placed.filter((r) => r.name);
  const within = named.filter((r) => r.inside || r.edgeM <= searchM);
  const labelled = new Set((within.length ? within : named).slice(0, MAX_LABELS).map((r) => r.id));
  return {
    type: "FeatureCollection",
    features: found.placed.slice(0, MAX_PINS).map((r) => ({
      type: "Feature",
      properties: { cls: r.cls, color: colours.get(r.cls) ?? "#C00000", label: labelled.has(r.id) ? orgName(r.name) : "" },
      geometry: { type: "Point", coordinates: [r.lng, r.lat] },
    })),
  };
}

/** Legend rows: every class of the source used (the deck lists them even when none is mapped). */
export function regulatoryLegend(source: DatasetSource, present?: Set<string>): LegendItem[] {
  // In a combined figure only the classes on the map are listed (the first when none is), so
  // the legend keeps room for the other layers.
  const shown = present ? source.classes.filter((c) => present.has(c.key)) : source.classes;
  return (shown.length ? shown : source.classes.slice(0, 1)).map((c) => ({ label: c.label, kind: "point", color: c.color }));
}

/** Legend rows before the data loads (the first source's classes). */
export function regulatoryPlaceholderLegend(key: string | null | undefined, name: string): LegendItem[] {
  const config = datasetConfig(key);
  if (!config) return [{ label: name, kind: "point", color: "#C00000" }];
  return regulatoryLegend(config.sources[0]);
}

/** Circles coloured by class, for mapRender (the pin labels come from its pinLabels). */
export function regulatoryLayers(layer: MapLayer, source: string): Record<string, unknown>[] {
  return [
    {
      id: `${source}-circle`,
      type: "circle",
      source,
      layout: { visibility: layer.visible ? "visible" : "none" },
      paint: {
        "circle-radius": 6,
        "circle-color": ["coalesce", ["get", "color"], layer.color],
        "circle-stroke-color": "#000000",
        "circle-stroke-width": 1.2,
        "circle-opacity": layer.opacity ?? 1,
      },
    },
  ];
}

const miles = (m: number) => (m / MILE_M).toFixed(1);
const radius = (mi: number) => `${+mi.toFixed(2)} mi`;

/** "about 4.1–4.8 mi north-west" (or "north-west and west"). */
function spread(records: PlacedRecord[]): string {
  const lo = Math.min(...records.map((r) => r.edgeM));
  const hi = Math.max(...records.map((r) => r.edgeM));
  const tally = new Map<string, number>();
  for (const r of records) tally.set(r.direction, (tally.get(r.direction) ?? 0) + 1);
  const directions = [...tally.entries()].sort((a, b) => b[1] - a[1]).slice(0, 2).map(([d]) => d);
  const range = miles(lo) === miles(hi) ? miles(lo) : `${miles(lo)}–${miles(hi)}`;
  return `about ${range} mi ${and(directions)}`;
}

/** The town most of the records are in, when at least half of them share one. */
function mainTown(records: PlacedRecord[]): string {
  const towns = new Map<string, number>();
  const known = records.filter((r) => r.city);
  for (const r of known) towns.set(r.city.toUpperCase(), (towns.get(r.city.toUpperCase()) ?? 0) + 1);
  const [town, n] = [...towns.entries()].sort((a, b) => b[1] - a[1])[0] ?? ["", 0];
  // Most of the records whose town is known, and those are most of the records.
  return n * 2 >= known.length && known.length * 2 >= records.length ? titleCase(town) : "";
}

/** Where one record lies, e.g. "adjoins the site to the west" / "is about 0.6 mi north". */
function where(r: PlacedRecord): string {
  if (r.inside) return "lies within the site";
  if (r.adjoining) return `adjoins the site to the ${r.direction}`;
  return `is about ${miles(r.edgeM)} mi ${r.direction}`;
}

export interface NoteOptions {
  approxWithin?: number;
  searchedM?: number;
  truncated?: boolean;
}

/**
 * The note for one dataset, e.g. "No RCRA sites lie within 1 mi. The nearest 12 are in
 * Hillsboro, about 3.9–4.8 mi north-west." or "One TSD facility, LQG or transporter lies
 * within 1 mi: Bobcat Contracting LLC (transporter) adjoins the site to the west."
 */
export function regulatoryNote(config: DatasetConfig, source: DatasetSource, placed: PlacedRecord[], options: NoteOptions = {}): string {
  const searchM = config.searchMi * MILE_M;
  const r = radius(config.searchMi);
  const within = placed.filter((p) => p.inside || p.edgeM <= searchM);
  const outside = placed.filter((p) => !p.inside && p.edgeM > searchM);
  const classOf = new Map(source.classes.map((c) => [c.key, c]));
  const atLeast = options.truncated ? "At least " : "";
  const tail: string[] = [];
  if (options.approxWithin) {
    const n = options.approxWithin;
    tail.push(`${capital(count(n))} further record${n > 1 ? "s have" : " has"} only an approximate location and ${n > 1 ? "are" : "is"} not mapped.`);
  }
  if (source.caveat) tail.push(source.caveat);

  const compose = (listed: number, withTown: boolean): string => {
    const sentences: string[] = [];
    if (within.length) {
      const n = within.length;
      const inside = within.filter((p) => p.inside).length;
      const head = `${atLeast ? `${atLeast}${count(n)}` : capital(count(n))} ${n > 1 ? source.many : source.one} ${n > 1 ? "lie" : "lies"} within ${r}${inside ? ` (${count(inside)} within the site)` : ""}`;
      const shown = within.slice(0, listed).map((p) => {
        // Classes in brackets, unless the summary sentence covers them (ECHO compliance).
        const cls = source.classes.length > 1 && !config.summary ? classOf.get(p.cls)?.noun : "";
        const name = p.name ? orgName(p.name) : `an unnamed ${source.one}`;
        return `${name}${cls ? ` (${cls})` : ""} ${where(p)}`;
      });
      if (shown.length) {
        const more = n > shown.length ? `; ${count(n - shown.length)} more lie within ${r}` : "";
        sentences.push(`${head}: ${shown.join("; ")}${more}.`);
      } else sentences.push(`${head}; the nearest ${where(within[0])}.`);
      const summary = config.summary?.(within);
      if (summary) sentences.push(summary);
    } else {
      sentences.push(`No ${source.many} lie within ${r} of the site.`);
      if (outside.length) {
        const min = outside[0].edgeM;
        const group = outside.filter((p) => p.edgeM <= min + Math.max(MILE_M, min * 0.25));
        const town = withTown ? mainTown(group) : "";
        if (group.length === 1) {
          const p = group[0];
          const name = p.name ? `, ${orgName(p.name)}${town ? ` in ${town}` : ""},` : town ? `, in ${town},` : "";
          sentences.push(`The nearest${name} is about ${miles(p.edgeM)} mi ${p.direction}.`);
        } else {
          const lead = `The nearest ${count(group.length)}`;
          sentences.push(town ? `${lead} are in ${town}, ${spread(group)}.` : `${lead} lie ${spread(group)}.`);
        }
      } else if (options.searchedM && options.searchedM > searchM) {
        sentences.push(`None is recorded within ${radius(options.searchedM / MILE_M)}.`);
      }
    }
    return [...sentences, ...tail].join(" ");
  };

  let note = "";
  for (const [listed, town] of [[3, true], [2, true], [1, true], [0, true], [0, false]] as [number, boolean][]) {
    note = compose(listed, town);
    if (note.length <= NOTE_MAX) return note;
  }
  return clipSentences(note, NOTE_MAX);
}

/** The note and source facts a dataset's layer sets. */
export function regulatoryFacts(found: RegulatoryFound): Record<string, string> {
  const facts: Record<string, string> = {
    [found.config.fact]: regulatoryNote(found.config, found.source, found.placed, {
      approxWithin: found.approxWithin,
      searchedM: found.searchedM,
      truncated: found.truncated,
    }),
  };
  if (found.config.sourceFact) facts[found.config.sourceFact] = found.source.citation;
  return facts;
}
