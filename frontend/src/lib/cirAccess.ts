/**
 * Cleantech Industry Resources (CIR) internal tools.
 *
 * The Report Builder is shown only to members of the CIR organization. The
 * backend enforces the same rule (require_cir_organization); this check only
 * decides what the UI shows.
 */
export const CIR_ORGANIZATION_ID: string =
  (import.meta.env.VITE_CIR_ORGANIZATION_ID as string | undefined)?.trim() || "IjodGY4SLGS8oDbRclfR";

export function isCirOrganization(organizationId: string | null | undefined): boolean {
  return !!organizationId && organizationId.trim() === CIR_ORGANIZATION_ID;
}

export const REPORT_BUILDER_PATH = "/report-builder";

/** One of a project's appendix reports: /report-builder/:projectId/:reportType. */
export function reportPath(projectId: string, reportType: "phase1_esa" | "biological" | "cultural" | "wetland"): string {
  return `${REPORT_BUILDER_PATH}/${encodeURIComponent(projectId)}/${reportType}`;
}
