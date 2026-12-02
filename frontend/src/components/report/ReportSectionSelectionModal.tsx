import React, { useState, useMemo, useRef } from "react";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { ScrollArea } from "@/components/ui/scroll-area";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Loader2 } from "lucide-react";
import {
  getSectionsForProject,
  type ReportSectionItem,
} from "@/constants/reportSections";
import type { ProjectType } from "@/constants/projectTypes";
import {
  FILENAME_SAFE_DISPLAY_NAME_RULE,
  REPORT_DISPLAY_NAME_MAX_LEN,
  isDisplayNameValid,
  validateDisplayNameWithMax,
} from "@/lib/displayNameValidation";

export interface ReportSectionSelectionModalProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  projectType: "solar" | "bess" | "datacenter";
  /** Hybrid projects: the other technologies, whose sections are offered too. */
  projectComponents?: ProjectType[];
  /** Second argument is the trimmed report name (required before generate). */
  onGenerate: (selectedSections: string[], reportName: string) => void;
  projectId: string;
  projectName?: string;
  /** When true, button shows "Sending request..." and is disabled (parent will close modal on success). */
  isSubmitting?: boolean;
}

export function ReportSectionSelectionModal({
  open,
  onOpenChange,
  projectType,
  projectComponents,
  onGenerate,
  isSubmitting = false,
}: ReportSectionSelectionModalProps) {
  const sections = useMemo(
    () => getSectionsForProject({ projectType, projectComponents }),
    [projectType, projectComponents]
  );
  const sectionById = useMemo(
    () => new Map(sections.map((section) => [section.id, section])),
    [sections]
  );
  const sectionOrder = useMemo(
    () => new Map(sections.map((section, index) => [section.id, index])),
    [sections]
  );
  const moduleDefinitions = useMemo(
    () => [
      {
        id: "overview",
        title: "Overview",
        description: "Project summary and high-level context.",
        sectionIds: [
          "executive-summary",
          "feasibility-matrix",
          "county-sentiment-analysis",
          "technology-overview",
          "site-access",
          "land-ownership-details",
        ],
      },
      {
        id: "weather-risk",
        title: "Weather & Risk",
        description: "Climate, hazards, and terrain-driven risk factors.",
        sectionIds: [
          "solar-resource",
          "meteorology-assessment",
          "hurricanes",
          "topography",
          "soil-survey",
        ],
      },
      {
        id: "infrastructure",
        title: "Infrastructure",
        description: "Grid, utilities, transport, and nearby assets.",
        sectionIds: [
          "electrical",
          "power-plants",
          "gas-pipelines",
          "fiber-optics",
          "nearby-water-body",
          "water-wells",
          "aviation-communication-compliance",
          "iso-procedure-timeline",
          "existing-datacenters",
          "quality-of-life",
        ],
      },
      {
        id: "design-performance",
        title: "Design & Performance",
        description: "Technology design assumptions and output analysis.",
        sectionIds: [
          "system-design-equipment",
          "energy-yield-analysis",
          "battery-sizing",
        ],
      },
      {
        id: "environment-compliance",
        title: "Environment & Compliance",
        description: "Permitting, constraints, and environmental screening.",
        sectionIds: [
          "permitting",
          "constraint-map-analysis",
          "environmental-due-diligence",
          "protected-species-analysis",
          "zoning",
        ],
      },
      {
        id: "finance",
        title: "Finance",
        description: "Incentives and commercial considerations.",
        sectionIds: ["financial-incentives"],
      },
    ],
    []
  );
  const modules = useMemo(() => {
    const assignedIds = new Set<string>();
    const built = moduleDefinitions
      .map((module) => {
        const moduleSections = module.sectionIds
          .map((id) => sectionById.get(id))
          .filter((item): item is ReportSectionItem => !!item)
          .sort(
            (a, b) =>
              (sectionOrder.get(a.id) ?? Number.MAX_SAFE_INTEGER) -
              (sectionOrder.get(b.id) ?? Number.MAX_SAFE_INTEGER)
          );
        moduleSections.forEach((section) => assignedIds.add(section.id));
        return {
          ...module,
          sections: moduleSections,
        };
      })
      .filter((module) => module.sections.length > 0);

    const uncategorized = sections.filter((section) => !assignedIds.has(section.id));
    if (uncategorized.length > 0) {
      built.push({
        id: "other",
        title: "Other",
        description: "Additional sections.",
        sectionIds: [],
        sections: uncategorized,
      });
    }
    return built;
  }, [moduleDefinitions, sectionById, sectionOrder, sections]);
  const [selected, setSelected] = useState<Set<string>>(
    () => new Set(sections.map((s) => s.id))
  );
  const [reportName, setReportName] = useState("");
  const [nameError, setNameError] = useState<string | null>(null);
  const reportNameInputRef = useRef<HTMLInputElement>(null);

  /** Keep selection in sync when the section list changes (e.g. project type) while the modal is closed. */
  React.useEffect(() => {
    setSelected(new Set(sections.map((s) => s.id)));
  }, [sections]);

  /** Each time the modal opens, clear the report name and select every section. */
  React.useEffect(() => {
    if (!open) return;
    setReportName("");
    setNameError(null);
    setSelected(new Set(sections.map((s) => s.id)));
  }, [open, sections]);

  const toggleSection = (id: string) => {
    setSelected((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const selectAll = () => {
    setSelected(new Set(sections.map((s) => s.id)));
  };

  const deselectAll = () => {
    setSelected(new Set());
  };

  const selectModule = (ids: string[]) => {
    setSelected((prev) => {
      const next = new Set(prev);
      ids.forEach((id) => next.add(id));
      return next;
    });
  };

  const deselectModule = (ids: string[]) => {
    setSelected((prev) => {
      const next = new Set(prev);
      ids.forEach((id) => next.delete(id));
      return next;
    });
  };

  const generateDisabledReason = useMemo(() => {
    if (selected.size === 0) {
      return "Select at least one section to generate a report.";
    }
    const nameCheck = validateDisplayNameWithMax(
      reportName,
      REPORT_DISPLAY_NAME_MAX_LEN,
      "Report name"
    );
    if (!nameCheck.ok) return nameCheck.message;
    return null;
  }, [selected.size, reportName]);

  const handleGenerate = () => {
    const list = Array.from(selected);
    if (list.length === 0 || isSubmitting) return;
    const nameCheck = validateDisplayNameWithMax(
      reportName,
      REPORT_DISPLAY_NAME_MAX_LEN,
      "Report name"
    );
    if (!nameCheck.ok) {
      setNameError(nameCheck.message || "Invalid report name");
      reportNameInputRef.current?.focus({ preventScroll: true });
      reportNameInputRef.current?.scrollIntoView({
        behavior: "smooth",
        block: "nearest",
      });
      return;
    }
    setNameError(null);
    onGenerate(list, nameCheck.trimmed);
    // Parent closes modal on success via setShowSectionModal(false)
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-2xl max-h-[99vh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle>Report Sections</DialogTitle>
          <DialogDescription>
            Name your report, then select modules and specific sections.
          </DialogDescription>
        </DialogHeader>
        <div className="space-y-1">
          <Label htmlFor="report-name-input">Report name</Label>
          <Input
            ref={reportNameInputRef}
            id="report-name-input"
            placeholder="e.g. Phase 1 site review"
            value={reportName}
            onChange={(e) => {
              const value = e.target.value;
              setReportName(value);
              const check = validateDisplayNameWithMax(
                value,
                REPORT_DISPLAY_NAME_MAX_LEN,
                'Report name'
              );
              setNameError(check.ok ? null : check.message);
            }}
            maxLength={REPORT_DISPLAY_NAME_MAX_LEN}
            autoComplete="off"
            aria-invalid={!!nameError}
            aria-describedby={nameError ? "report-name-error" : undefined}
          />
          {nameError ? (
            <p id="report-name-error" className="text-sm text-destructive" role="alert">
              {nameError}
            </p>
          ) : (
            <p className="text-xs text-muted-foreground">
              {FILENAME_SAFE_DISPLAY_NAME_RULE}
            </p>
          )}
        </div>
        <hr className="my-0.1" />
        <div className="flex gap-2">
          <Button variant="outline" size="sm" onClick={selectAll}>
            Select All Sections
          </Button>
          <Button variant="outline" size="sm" onClick={deselectAll}>
            Deselect All
          </Button>
        </div>
        <ScrollArea className="h-[400px] rounded-md border p-3">
          <div className="space-y-3">
            {modules.map((module) => {
              const moduleSelectedCount = module.sections.filter((section) =>
                selected.has(section.id)
              ).length;
              const isModuleFullySelected =
                module.sections.length > 0 &&
                moduleSelectedCount === module.sections.length;
              return (
                <div
                  key={module.id}
                  className="rounded-lg border border-border/70 bg-muted/20 p-3 space-y-3"
                >
                  <div className="flex items-start justify-between gap-3">
                    <div>
                      <p className="text-sm font-semibold">{module.title}</p>
                      <p className="text-xs text-muted-foreground">
                        {module.description}
                      </p>
                      <p className="text-xs text-muted-foreground mt-1">
                        {moduleSelectedCount}/{module.sections.length} selected
                      </p>
                    </div>
                    <div className="flex gap-2">
                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        onClick={() =>
                          isModuleFullySelected
                            ? deselectModule(module.sections.map((section) => section.id))
                            : selectModule(module.sections.map((section) => section.id))
                        }
                      >
                        {isModuleFullySelected ? "Deselect Module" : "Select Module"}
                      </Button>
                    </div>
                  </div>
                  <div className="grid grid-cols-1 md:grid-cols-2 gap-2">
                    {module.sections.map((section) => (
                      <label
                        key={section.id}
                        htmlFor={section.id}
                        className="flex items-center gap-2 rounded-md border border-border/60 bg-background/60 px-2 py-2 cursor-pointer hover:bg-background"
                      >
                        <Checkbox
                          id={section.id}
                          checked={selected.has(section.id)}
                          onCheckedChange={() => toggleSection(section.id)}
                        />
                        <span className="text-sm leading-none">{section.title}</span>
                      </label>
                    ))}
                  </div>
                </div>
              );
            })}
          </div>
        </ScrollArea>
        <DialogFooter className="flex-col items-stretch gap-2 sm:flex-col sm:justify-start sm:space-x-0">
          {generateDisabledReason && !isSubmitting ? (
            <p className="text-sm text-destructive text-left" role="status">
              {generateDisabledReason}
            </p>
          ) : null}
          <div className="flex justify-end gap-2">
          <Button variant="outline" onClick={() => onOpenChange(false)}>
            Cancel
          </Button>
          <Button
            onClick={handleGenerate}
            disabled={
              selected.size === 0 ||
              isSubmitting ||
              !isDisplayNameValid(reportName, REPORT_DISPLAY_NAME_MAX_LEN)
            }
            aria-describedby={generateDisabledReason ? "generate-disabled-reason" : undefined}
          >
            {isSubmitting ? (
              <>
                <Loader2 className="h-4 w-4 animate-spin mr-2" />
                Sending request…
              </>
            ) : (
              <>Generate Report ({selected.size} sections)</>
            )}
          </Button>
          </div>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
