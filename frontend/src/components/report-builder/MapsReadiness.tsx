/**
 * The report's map readiness in the toolbar: how many figures have an up-to-date picture for the
 * PDF, which do not (and why), and "Prepare all maps", which opens each of those pages in turn so
 * its map loads and its picture is saved.
 */
import { useEffect, useState } from "react";
import type { FeatureCollection } from "geojson";
import { AlertTriangle, CheckCircle2, Loader2, Map as MapIcon, Square } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import type { ReportDocument } from "@/services/reportBuilder";
import { mapIssues, STATE_TEXT, useBusyMaps, type MapIssue } from "./mapStatus";
import type { usePrepareMaps } from "./usePrepareMaps";

const ISSUE_TONE: Record<string, string> = {
  failed: "text-red-700 dark:text-red-300",
  stale: "text-amber-700 dark:text-amber-300",
  missing: "text-amber-700 dark:text-amber-300",
  "no-image": "text-amber-700 dark:text-amber-300",
};

/** The list of figures whose maps are not ready, each a link to its page. */
export function MapIssueList({ issues, onJump, max = 50 }: { issues: MapIssue[]; onJump: (uid: string) => void; max?: number }) {
  return (
    <ul className="divide-y rounded-md border text-xs">
      {issues.slice(0, max).map((issue) => (
        <li key={issue.uid}>
          <button type="button" onClick={() => onJump(issue.uid)} className="flex w-full items-start gap-2 px-2.5 py-1.5 text-left hover:bg-muted">
            <span className="w-10 shrink-0 font-semibold tabular-nums">{issue.figureId}</span>
            <span className="min-w-0 flex-1">
              <span className="block truncate" title={issue.title}>{issue.title}</span>
              <span className={`block truncate ${ISSUE_TONE[issue.state] ?? ""}`} title={issue.errors.join("\n")}>
                {issue.state === "failed" && issue.errors.length ? issue.errors[0] : STATE_TEXT[issue.state]}
              </span>
            </span>
          </button>
        </li>
      ))}
      {issues.length > max ? <li className="px-2.5 py-1.5 text-muted-foreground">and {issues.length - max} more</li> : null}
    </ul>
  );
}

/** Toolbar button: "Maps 69/71" (or "Preparing maps 5/12"), with the details in a popover. */
export function MapsReadiness({
  doc,
  boundary,
  values,
  prepare,
  onJump,
}: {
  doc: ReportDocument;
  boundary: FeatureCollection | null;
  values: Record<string, string>;
  prepare: ReturnType<typeof usePrepareMaps>;
  onJump: (uid: string) => void;
}) {
  const busy = useBusyMaps();
  const included = doc.figures.filter((f) => f.include);
  const issues = mapIssues(doc, boundary, values);
  const ready = included.length - issues.length;
  const failed = issues.filter((i) => i.state === "failed").length;
  const [open, setOpen] = useState(false);
  const { progress } = prepare;
  // Opening the list while preparing would hide the page being prepared behind it.
  useEffect(() => {
    if (progress) setOpen(false);
  }, [progress]);

  const tone = failed
    ? "border-red-300 text-red-700 dark:border-red-800 dark:text-red-300"
    : issues.length
      ? "border-amber-300 text-amber-800 dark:border-amber-800 dark:text-amber-300"
      : "text-emerald-700 dark:text-emerald-300";
  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <Button variant="outline" size="sm" className={`h-8 gap-1.5 px-2.5 text-xs ${progress ? "" : tone}`} aria-label="Map pictures for export">
          {progress ? (
            <>
              <Loader2 className="h-3.5 w-3.5 animate-spin text-sky-600" />
              Preparing maps {progress.done}/{progress.total}
            </>
          ) : (
            <>
              {failed ? <AlertTriangle className="h-3.5 w-3.5" /> : issues.length ? <MapIcon className="h-3.5 w-3.5" /> : <CheckCircle2 className="h-3.5 w-3.5" />}
              <span className="tabular-nums">Maps {ready}/{included.length}</span>
              {busy ? <Loader2 className="h-3 w-3 animate-spin text-sky-600" aria-label="Maps updating" /> : null}
            </>
          )}
        </Button>
      </PopoverTrigger>
      <PopoverContent align="end" className="w-96 space-y-3 p-3">
        <div>
          <div className="text-sm font-semibold">Map pictures for export</div>
          <p className="text-xs text-muted-foreground">
            The PDF uses a saved picture of each map. A picture is saved when the page's map has loaded; it is out of
            date when the map changes, and none is saved while a layer fails to load.
          </p>
        </div>
        {issues.length ? (
          <>
            <div className="text-xs">
              <span className="font-medium">{ready} of {included.length}</span> ready
              {failed ? <span className="text-red-700 dark:text-red-300"> · {failed} with a failed layer</span> : null}
              {issues.length - failed ? <span className="text-amber-700 dark:text-amber-300"> · {issues.length - failed} to refresh</span> : null}
            </div>
            <div className="max-h-64 overflow-y-auto">
              <MapIssueList issues={issues} onJump={(uid) => { setOpen(false); onJump(uid); }} />
            </div>
            <div className="flex items-center justify-between gap-2">
              <span className="text-[11px] text-muted-foreground">Opens each page in turn; keep this tab open.</span>
              <Button size="sm" className="h-7" onClick={() => void prepare.start()}>
                Prepare all maps
              </Button>
            </div>
          </>
        ) : (
          <div className="flex items-center gap-2 text-xs text-emerald-700 dark:text-emerald-300">
            <CheckCircle2 className="h-4 w-4" /> Every map has an up-to-date picture.
          </div>
        )}
      </PopoverContent>
      {progress ? (
        <Button variant="ghost" size="sm" className="h-8 px-2 text-xs" onClick={prepare.cancel} title="Stop preparing maps">
          <Square className="mr-1 h-3 w-3" /> Stop
        </Button>
      ) : null}
    </Popover>
  );
}
