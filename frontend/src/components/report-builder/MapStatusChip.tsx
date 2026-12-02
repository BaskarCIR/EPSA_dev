/**
 * A figure's map status in its page bar: whether the picture used for export is ready, being
 * saved, out of date, or blocked by a layer that failed to load.
 */
import type { FeatureCollection } from "geojson";
import { AlertTriangle, CheckCircle2, CircleDashed, Image as ImageIcon, Loader2, RefreshCw } from "lucide-react";
import type { ReportFigure } from "@/services/reportBuilder";
import { mapState, STATE_TEXT, useMapActivity, type MapState } from "./mapStatus";

const TONE: Record<MapState, string> = {
  ready: "text-emerald-700 bg-emerald-50 border-emerald-200 dark:text-emerald-300 dark:bg-emerald-950/40 dark:border-emerald-800",
  uploaded: "text-neutral-600 bg-neutral-100 border-neutral-200 dark:text-neutral-300 dark:bg-neutral-800 dark:border-neutral-700",
  stale: "text-amber-800 bg-amber-50 border-amber-200 dark:text-amber-300 dark:bg-amber-950/40 dark:border-amber-800",
  missing: "text-amber-800 bg-amber-50 border-amber-200 dark:text-amber-300 dark:bg-amber-950/40 dark:border-amber-800",
  "no-image": "text-amber-800 bg-amber-50 border-amber-200 dark:text-amber-300 dark:bg-amber-950/40 dark:border-amber-800",
  failed: "text-red-700 bg-red-50 border-red-200 dark:text-red-300 dark:bg-red-950/40 dark:border-red-800",
};

const HELP: Record<MapState, string> = {
  ready: "The picture of this map used in the PDF is up to date.",
  uploaded: "The PDF uses the uploaded image for this map.",
  stale: "The map changed since its picture was saved. Scroll to the page and the picture is saved again.",
  missing: "No picture of this map has been saved yet. Scroll to the page and it is saved.",
  "no-image": "Image / PDF is chosen for this map but nothing is uploaded.",
  failed: "A layer could not be loaded, so no picture is saved for the PDF. Open the page and press Retry.",
};

const BUSY = "text-sky-700 bg-sky-50 border-sky-200 dark:text-sky-300 dark:bg-sky-950/40 dark:border-sky-800";

export function MapStatusChip({
  figure,
  boundary,
  values,
}: {
  figure: ReportFigure;
  boundary: FeatureCollection | null;
  values: Record<string, string>;
}) {
  const activity = useMapActivity(figure.uid);
  const state = mapState(figure, boundary, values);
  const chip = "inline-flex h-5 items-center gap-1 rounded-full border px-2 text-[11px] font-medium";
  if (activity) {
    return (
      <span className={`${chip} ${BUSY}`} role="status" title="The map is open: this updates by itself">
        <Loader2 className="h-3 w-3 animate-spin" />
        {activity === "saving" ? "Saving map for export…" : "Loading map…"}
      </span>
    );
  }
  const Icon = state === "ready" ? CheckCircle2 : state === "failed" ? AlertTriangle : state === "uploaded" ? ImageIcon : state === "stale" ? RefreshCw : CircleDashed;
  const errors = state === "failed" ? figure.map.load_errors ?? [] : [];
  return (
    <span className={`${chip} ${TONE[state]}`} role="status" title={[HELP[state], ...errors].join("\n")}>
      <Icon className="h-3 w-3" />
      {state === "failed" && errors.length ? `${errors.length === 1 ? "Layer" : `${errors.length} layers`} failed to load` : STATE_TEXT[state]}
    </span>
  );
}
