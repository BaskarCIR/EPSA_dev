import { useEffect, useMemo, useState } from "react";
import { Link } from "react-router-dom";
import { collection, getDocs, limit, orderBy, query, where, type Timestamp } from "firebase/firestore";
import { ArrowUpRight, FileText, FolderOpen, Loader2, MoreHorizontal, Plus, Search } from "lucide-react";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Input } from "@/components/ui/input";
import { useAuth } from "@/contexts/auth-context";
import { db } from "@/lib/firebase";
import { projectTypeLabel } from "@/constants/projectTypes";
import { REPORT_BUILDER_PATH, reportPath } from "@/lib/cirAccess";
import { describeReportBuilderError, fetchReportList, REPORT_TYPES, type ReportSummary, type ReportType } from "@/services/reportBuilder";

interface ProjectRow {
  id: string;
  projectName: string;
  projectType?: string;
  projectComponents?: string[];
  location?: string;
  projectLocation?: { county?: string; state_code?: string };
  updatedAt?: Timestamp;
  shared: boolean;
}

const PROJECT_LIMIT = 200;

const shortDate = (iso: string) =>
  new Date(iso).toLocaleDateString(undefined, { day: "numeric", month: "short", year: "numeric" });

const listOf = (items: string[]) =>
  items.length <= 1 ? items.join("") : `${items.slice(0, -1).join(", ")} and ${items[items.length - 1]}`;

/** A report the project has: a chip that opens it, with when it was last edited. */
function ReportChip({ projectId, type, label, report }: { projectId: string; type: ReportType; label: string; report: ReportSummary }) {
  return (
    <Link
      to={reportPath(projectId, type)}
      title={`Open the ${label} appendix report${report.updated_at ? ` (edited ${shortDate(report.updated_at)})` : ""}`}
      className="group/chip inline-flex h-7 items-center gap-1.5 rounded-full border border-sky-600/30 bg-sky-600/10 pl-2.5 pr-2 text-xs font-medium text-sky-700 transition-colors hover:border-sky-600/60 hover:bg-sky-600/20 dark:text-sky-300"
    >
      <FileText className="h-3.5 w-3.5 shrink-0" />
      {label}
      {report.updated_at ? <span className="font-normal text-muted-foreground">{shortDate(report.updated_at)}</span> : null}
      <ArrowUpRight className="h-3 w-3 shrink-0 opacity-50 transition-opacity group-hover/chip:opacity-100" />
    </Link>
  );
}

/** The row's ⋯ menu: start any report the project doesn't have yet, or open one it has. */
function ReportMenu({ project, reports }: { project: ProjectRow; reports?: Map<ReportType, ReportSummary> }) {
  const missing = REPORT_TYPES.filter((t) => !reports?.has(t.key));
  const existing = REPORT_TYPES.filter((t) => reports?.has(t.key));
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button variant="ghost" size="icon" className="h-8 w-8 shrink-0 text-muted-foreground" aria-label={`Reports for ${project.projectName || "this project"}`}>
          <MoreHorizontal className="h-4 w-4" />
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="w-80">
        {missing.length ? (
          <>
            <DropdownMenuLabel className="text-xs font-normal text-muted-foreground">Create appendix report</DropdownMenuLabel>
            {missing.map((t) => (
              <DropdownMenuItem key={t.key} asChild>
                <Link to={reportPath(project.id, t.key)}>
                  <Plus className="mr-2 h-4 w-4" />
                  {t.label}
                </Link>
              </DropdownMenuItem>
            ))}
          </>
        ) : null}
        {missing.length && existing.length ? <DropdownMenuSeparator /> : null}
        {existing.length ? (
          <>
            <DropdownMenuLabel className="text-xs font-normal text-muted-foreground">Open</DropdownMenuLabel>
            {existing.map((t) => (
              <DropdownMenuItem key={t.key} asChild>
                <Link to={reportPath(project.id, t.key)}>
                  <FileText className="mr-2 h-4 w-4" />
                  {t.label}
                </Link>
              </DropdownMenuItem>
            ))}
          </>
        ) : null}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

function placeOf(p: ProjectRow): string {
  const county = p.projectLocation?.county?.trim();
  const state = p.projectLocation?.state_code?.trim();
  if (county || state) return [county && (/county$/i.test(county) ? county : `${county} County`), state].filter(Boolean).join(", ");
  return p.location ?? "";
}

/** Switch between the project list and the template list. */
export function ReportBuilderTabs({ active }: { active: "projects" | "templates" }) {
  const tab = (key: "projects" | "templates", label: string, to: string) => (
    <Link
      to={to}
      aria-current={active === key ? "page" : undefined}
      className={`border-b-2 px-3 pb-2 text-sm font-medium ${active === key ? "border-sky-600 text-foreground" : "border-transparent text-muted-foreground hover:text-foreground"}`}
    >
      {label}
    </Link>
  );
  return (
    <nav className="mb-6 flex gap-2 border-b" aria-label="Report Builder">
      {tab("projects", "Projects", REPORT_BUILDER_PATH)}
      {tab("templates", "Templates", `${REPORT_BUILDER_PATH}/templates`)}
    </nav>
  );
}

/** Step 1 of the Report Builder: choose the project to build appendix figures for. */
export default function ReportBuilderPage() {
  const { user } = useAuth();
  const [projects, setProjects] = useState<ProjectRow[] | null>(null);
  /** Each project's reports, by type. */
  const [reports, setReports] = useState<Map<string, Map<ReportType, ReportSummary>>>(new Map());
  const [error, setError] = useState<string | null>(null);
  const [search, setSearch] = useState("");

  useEffect(() => {
    if (!user) return;
    let alive = true;
    const projectsRef = collection(db, "projects");
    const load = async (shared: boolean) => {
      const snap = await getDocs(
        query(
          projectsRef,
          shared ? where("sharedWith", "array-contains", user.uid) : where("userId", "==", user.uid),
          orderBy("updatedAt", "desc"),
          limit(PROJECT_LIMIT)
        )
      );
      return snap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<ProjectRow, "id" | "shared">), shared }));
    };
    Promise.all([load(false), load(true).catch(() => [] as ProjectRow[])])
      .then(([own, shared]) => {
        if (!alive) return;
        const seen = new Set<string>();
        const merged = [...own, ...shared].filter((p) => !seen.has(p.id) && seen.add(p.id));
        merged.sort((a, b) => (b.updatedAt?.toMillis?.() ?? 0) - (a.updatedAt?.toMillis?.() ?? 0));
        setProjects(merged);
      })
      .catch((err) => alive && setError(err instanceof Error ? err.message : "Projects could not be loaded"));
    fetchReportList()
      .then((list) => {
        if (!alive) return;
        const byProject = new Map<string, Map<ReportType, ReportSummary>>();
        for (const r of list) {
          const types = byProject.get(r.project_id) ?? new Map<ReportType, ReportSummary>();
          types.set(r.report_type ?? "phase1_esa", r);
          byProject.set(r.project_id, types);
        }
        setReports(byProject);
      })
      .catch(async (err) => alive && setError(await describeReportBuilderError(err)));
    return () => {
      alive = false;
    };
  }, [user]);

  const filtered = useMemo(() => {
    const term = search.trim().toLowerCase();
    const list = projects ?? [];
    return term
      ? list.filter((p) => `${p.projectName} ${placeOf(p)}`.toLowerCase().includes(term))
      : list;
  }, [projects, search]);

  return (
    <div className="mx-auto w-full max-w-5xl px-6 py-8">
      <ReportBuilderTabs active="projects" />
      <div className="mb-6">
        <h1 className="text-2xl font-semibold">Report Builder</h1>
        <p className="mt-1 text-sm text-muted-foreground">
          Choose a project and a report. Each project can have one appendix report of each type ({listOf(REPORT_TYPES.map((t) => t.short))}),
          edited by the whole team.
        </p>
      </div>

      <div className="relative mb-4">
        <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
        <Input
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          placeholder="Search projects by name or county"
          className="pl-9"
          aria-label="Search projects"
        />
      </div>

      {error ? (
        <div className="mb-4 rounded border border-destructive/40 bg-destructive/10 px-3 py-2 text-sm text-destructive" role="alert">
          {error}
        </div>
      ) : null}

      {projects === null && !error ? (
        <div className="flex items-center gap-2 py-12 text-sm text-muted-foreground">
          <Loader2 className="h-4 w-4 animate-spin" /> Loading your projects…
        </div>
      ) : filtered.length === 0 && projects ? (
        <div className="rounded border border-dashed py-12 text-center text-sm text-muted-foreground">
          {projects.length === 0 ? "You have no projects yet. Create one on the Map page first." : "No projects match your search."}
        </div>
      ) : (
        <div className="overflow-hidden rounded-lg border">
          <ul className="divide-y">
            {filtered.map((project) => {
              const projectReports = reports.get(project.id);
              const meta = [projectTypeLabel(project as never), placeOf(project)].filter(Boolean).join(" · ");
              return (
                <li key={project.id} className="flex flex-wrap items-center gap-x-4 gap-y-2 px-4 py-3 transition-colors hover:bg-muted/30">
                  <div className="flex min-w-0 flex-1 basis-64 items-center gap-3">
                    <span
                      className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-md ${projectReports?.size ? "bg-sky-600/10 text-sky-600" : "bg-muted text-muted-foreground"}`}
                    >
                      {projectReports?.size ? <FileText className="h-4 w-4" /> : <FolderOpen className="h-4 w-4" />}
                    </span>
                    <div className="min-w-0">
                      <div className="flex min-w-0 items-center gap-2">
                        <span className="truncate font-medium" title={project.projectName}>
                          {project.projectName || "Untitled project"}
                        </span>
                        {project.shared ? (
                          <Badge variant="outline" className="h-5 shrink-0 px-1.5 text-[10px] font-normal">
                            Shared
                          </Badge>
                        ) : null}
                      </div>
                      {meta ? <div className="truncate text-xs text-muted-foreground">{meta}</div> : null}
                    </div>
                  </div>
                  {/* The reports it has (click to open); the ⋯ menu starts the others. */}
                  <div className="flex items-center gap-2">
                    <div className="flex flex-wrap justify-end gap-1.5">
                      {REPORT_TYPES.filter((t) => projectReports?.has(t.key)).map((t) => (
                        <ReportChip key={t.key} projectId={project.id} type={t.key} label={t.short} report={projectReports!.get(t.key)!} />
                      ))}
                      {projectReports?.size ? null : <span className="text-xs text-muted-foreground">No reports yet</span>}
                    </div>
                    <ReportMenu project={project} reports={projectReports} />
                  </div>
                </li>
              );
            })}
          </ul>
        </div>
      )}
      {projects && projects.length >= PROJECT_LIMIT ? (
        <p className="mt-3 text-xs text-muted-foreground">Showing your {PROJECT_LIMIT} most recently updated projects. Search to narrow the list.</p>
      ) : null}
    </div>
  );
}
