/**
 * Project types and hybrid projects.
 *
 * A project always keeps a primary `projectType`. A hybrid project adds the
 * other technologies it includes in `projectComponents`, e.g. a data center
 * with solar and storage is `projectType: 'datacenter'` +
 * `projectComponents: ['solar', 'bess']`. Anything that depends on project
 * type should ask whether the project *includes* a type (hasProjectType)
 * rather than compare `projectType` directly.
 */
export type ProjectType = 'solar' | 'bess' | 'datacenter';

export const PROJECT_TYPE_LABELS: Record<ProjectType, string> = {
  solar: 'Solar',
  bess: 'BESS',
  datacenter: 'Data Center',
};

export interface HybridCombination {
  id: string;
  label: string;
  primary: ProjectType;
  components: ProjectType[];
}

/** Allowed hybrids. The data center is the primary type whenever it is present. */
export const HYBRID_COMBINATIONS: HybridCombination[] = [
  { id: 'solar+bess', label: 'Solar + BESS', primary: 'solar', components: ['bess'] },
  { id: 'datacenter+solar+bess', label: 'Data Center + Solar + BESS', primary: 'datacenter', components: ['solar', 'bess'] },
  { id: 'datacenter+bess', label: 'Data Center + BESS', primary: 'datacenter', components: ['bess'] },
  { id: 'datacenter+solar', label: 'Data Center + Solar', primary: 'datacenter', components: ['solar'] },
];

export interface ProjectTypeFields {
  projectType?: string | null;
  projectComponents?: string[] | null;
}

const isProjectType = (value: unknown): value is ProjectType =>
  value === 'solar' || value === 'bess' || value === 'datacenter';

export const primaryProjectType = (project?: ProjectTypeFields | null): ProjectType =>
  isProjectType(project?.projectType) ? project!.projectType as ProjectType : 'solar';

/** Additional technologies of a hybrid project (never includes the primary type). */
export const projectComponents = (project?: ProjectTypeFields | null): ProjectType[] => {
  const primary = primaryProjectType(project);
  return Array.from(new Set((project?.projectComponents ?? []).filter(isProjectType))).filter(
    (type) => type !== primary,
  );
};

/** Every technology in the project: the primary type followed by its components. */
export const projectTypes = (project?: ProjectTypeFields | null): ProjectType[] => [
  primaryProjectType(project),
  ...projectComponents(project),
];

export const hasProjectType = (project: ProjectTypeFields | null | undefined, type: ProjectType): boolean =>
  projectTypes(project).includes(type);

export const isHybridProject = (project?: ProjectTypeFields | null): boolean =>
  projectComponents(project).length > 0;

export const hybridCombinationFor = (project?: ProjectTypeFields | null): HybridCombination | undefined => {
  const types = new Set(projectTypes(project));
  return HYBRID_COMBINATIONS.find(
    (combo) => combo.primary === primaryProjectType(project)
      && combo.components.length === types.size - 1
      && combo.components.every((type) => types.has(type)),
  );
};

/** "Solar", or "Hybrid (Solar + BESS)". */
export const projectTypeLabel = (project?: ProjectTypeFields | null): string => {
  if (!isHybridProject(project)) return PROJECT_TYPE_LABELS[primaryProjectType(project)];
  const label = hybridCombinationFor(project)?.label
    ?? projectTypes(project).map((type) => PROJECT_TYPE_LABELS[type]).join(' + ');
  return `Hybrid (${label})`;
};

/**
 * Union of section lists without duplicates. The primary list keeps its order
 * and titles; each section only another list has is inserted right after the
 * nearest section that precedes it in that list (so battery sizing lands after
 * the constraint map, PV design after the ISO procedure, and so on).
 */
export function mergeSectionLists<T extends { id: string }>(primary: T[], others: T[][]): T[] {
  const merged = [...primary];
  for (const list of others) {
    list.forEach((section, index) => {
      if (merged.some((s) => s.id === section.id)) return;
      let insertAt = 0;
      for (let i = index - 1; i >= 0; i -= 1) {
        const anchor = merged.findIndex((s) => s.id === list[i].id);
        if (anchor >= 0) {
          insertAt = anchor + 1;
          break;
        }
      }
      merged.splice(insertAt, 0, section);
    });
  }
  return merged;
}

/** Value of the project type picker: a single type or a hybrid combination id. */
export type ProjectTypeSelection = ProjectType | string;

export const toTypeSelection = (project?: ProjectTypeFields | null): ProjectTypeSelection =>
  hybridCombinationFor(project)?.id ?? primaryProjectType(project);

export const fromTypeSelection = (
  selection: ProjectTypeSelection,
): { projectType: ProjectType; projectComponents: ProjectType[] } => {
  const combo = HYBRID_COMBINATIONS.find((c) => c.id === selection);
  if (combo) return { projectType: combo.primary, projectComponents: [...combo.components] };
  return { projectType: isProjectType(selection) ? selection : 'solar', projectComponents: [] };
};
