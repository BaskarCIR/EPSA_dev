import React from "react";
import { BatteryCharging, Server, SunIcon } from "lucide-react";
import {
  projectComponents,
  projectTypeLabel,
  type ProjectType,
  type ProjectTypeFields,
} from "@/constants/projectTypes";

const COMPONENT_ICONS: Record<ProjectType, React.ReactNode> = {
  solar: <SunIcon className="h-3 w-3 text-amber-500" />,
  bess: <BatteryCharging className="h-3 w-3 text-emerald-500" />,
  datacenter: <Server className="h-3 w-3 text-blue-500" />,
};

/**
 * Project type caption for project cards: "Solar", or "Hybrid (Solar + BESS)"
 * with an icon per extra technology. The card's own icon/border stay on the
 * primary type.
 */
export const ProjectTypeTag: React.FC<{ project: ProjectTypeFields; className?: string }> = ({
  project,
  className,
}) => (
  <span className={`inline-flex items-center gap-1 text-xs text-muted-foreground ${className ?? ""}`}>
    {projectComponents(project).map((type) => (
      <React.Fragment key={type}>{COMPONENT_ICONS[type]}</React.Fragment>
    ))}
    {projectTypeLabel(project)}
  </span>
);
