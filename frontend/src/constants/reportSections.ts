import { mergeSectionLists, primaryProjectType, projectComponents, type ProjectTypeFields } from "./projectTypes";

export interface ReportSectionItem {
  id: string;
  title: string;
}

export const SOLAR_SECTIONS: ReportSectionItem[] = [
  { id: "executive-summary", title: "Executive Summary" },
  { id: "feasibility-matrix", title: "Feasibility Score Matrix" },
  { id: "county-sentiment-analysis", title: "County Sentiment Analysis" },
  { id: "site-access", title: "Site Access" },
  { id: "land-ownership-details", title: "Land & Ownership Details" },
  { id: "solar-resource", title: "Solar Resource Assessment" },
  { id: "meteorology-assessment", title: "Meteorology Assessment" },
  { id: "constraint-map-analysis", title: "Constraint Map Analysis" },
  { id: "iso-procedure-timeline", title: "ISO Procedure and Timeline" },
  { id: "system-design-equipment", title: "PV System Design & Equipment" },
  { id: "energy-yield-analysis", title: "Energy Yield Analysis" },
  { id: "power-plants", title: "Nearby Power Plants" },
  { id: "gas-pipelines", title: "Nearby Gas Pipelines" },
  { id: "quality-of-life", title: "Quality of Life" },
  { id: "aviation-communication-compliance", title: "Aviation and Communication Compliance" },
  { id: "electrical", title: "Electrical Infrastructure" },
  { id: "environmental-due-diligence", title: "Environmental Due Diligence" },
  { id: "protected-species-analysis", title: "Protected Species" },
  { id: "topography", title: "Topography Analysis" },
  { id: "soil-survey", title: "Soil Survey" },
  { id: "zoning", title: "Zoning" },
  { id: "permitting", title: "Permitting"},
  { id: "financial-incentives", title: "Financial Incentives" },
  { id: "hurricanes", title: "Hurricane Analysis" },
];

export const BESS_SECTIONS: ReportSectionItem[] = [
  { id: "executive-summary", title: "Executive Summary" },
  { id: "feasibility-matrix", title: "Feasibility Score Matrix" },
  { id: "county-sentiment-analysis", title: "County Sentiment Analysis" },
  { id: "technology-overview", title: "Technology Overview" },
  { id: "site-access", title: "Site Access" },
  { id: "land-ownership-details", title: "Land & Ownership Details" },
  { id: "solar-resource", title: "Solar Resource Assessment" },
  { id: "meteorology-assessment", title: "Meteorology Assessment" },
  { id: "constraint-map-analysis", title: "Constraint Map Analysis" },
  { id: "battery-sizing", title: "Battery Sizing" },
  { id: "iso-procedure-timeline", title: "ISO Procedure and Timeline" },
  { id: "power-plants", title: "Nearby Power Plants" },
  { id: "gas-pipelines", title: "Nearby Gas Pipelines" },
  { id: "quality-of-life", title: "Quality of Life" },
  { id: "aviation-communication-compliance", title: "Aviation and Communication Compliance" },
  { id: "electrical", title: "Electrical Infrastructure" },
  { id: "environmental-due-diligence", title: "Environmental Due Diligence" },
  { id: "protected-species-analysis", title: "Protected Species" },
  { id: "topography", title: "Topography Analysis" },
  { id: "soil-survey", title: "Soil Survey" },
  { id: "zoning", title: "Zoning" },
  { id: "permitting", title: "Permitting"}, 
  { id: "financial-incentives", title: "Financial Incentives" },
  { id: "hurricanes", title: "Hurricane Analysis" },
];

export const DATACENTER_SECTIONS: ReportSectionItem[] = [
  { id: "executive-summary", title: "Executive Summary" },
  { id: "feasibility-matrix", title: "Feasibility Score Matrix" },
  { id: "county-sentiment-analysis", title: "County Sentiment Analysis" },
  { id: "site-access", title: "Site Access" },
  { id: "land-ownership-details", title: "Land & Ownership Details" },
  { id: "solar-resource", title: "Solar Resource Assessment" },
  { id: "meteorology-assessment", title: "Climate and Risk Assessment" },
  { id: "constraint-map-analysis", title: "Constraint Map Analysis" },
  { id: "existing-datacenters", title: "Existing Datacenters" },
  { id: "power-plants", title: "Nearby Power Plants" },
  { id: "gas-pipelines", title: "Nearby Gas Pipelines" },
  { id: "nearby-water-body", title: "Nearby Water Body" },
  { id: "water-wells", title: "Water Wells" },
  { id: "fiber-optics", title: "Fiber Optics" },
  { id: "quality-of-life", title: "Quality of Life" },
  { id: "aviation-communication-compliance", title: "Aviation and Communication Compliance" },
  { id: "electrical", title: "Electrical Infrastructure" },
  { id: "environmental-due-diligence", title: "Environmental Due Diligence" },
  { id: "protected-species-analysis", title: "Protected Species" },
  { id: "topography", title: "Topography Analysis" },
  { id: "soil-survey", title: "Soil Survey" },
  { id: "zoning", title: "Zoning" },
  { id: "permitting", title: "Permitting"},
  { id: "financial-incentives", title: "Financial Incentives" },
  { id: "hurricanes", title: "Hurricane Analysis" },
];

export function getSectionsForProjectType(
  projectType: "solar" | "bess" | "datacenter"
): ReportSectionItem[] {
  if (projectType === "bess") return BESS_SECTIONS;
  if (projectType === "datacenter") return DATACENTER_SECTIONS;
  return SOLAR_SECTIONS;
}

/** Sections for a project, hybrids included: the union of each technology's sections. */
export function getSectionsForProject(project?: ProjectTypeFields | null): ReportSectionItem[] {
  return mergeSectionLists(
    getSectionsForProjectType(primaryProjectType(project)),
    projectComponents(project).map(getSectionsForProjectType),
  );
}
