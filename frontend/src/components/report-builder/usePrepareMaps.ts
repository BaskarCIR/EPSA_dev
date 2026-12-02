/**
 * "Prepare all maps": opens each page whose map picture is not ready, in turn, so its map loads
 * and its picture is saved for the PDF.
 */
import { useRef, useState } from "react";
import type { FeatureCollection } from "geojson";
import type { ReportDocument } from "@/services/reportBuilder";
import { mapActivityOf, mapIssues, mapState } from "./mapStatus";

/** How long one page may take to load its map and save its picture before moving on. */
const PAGE_TIMEOUT_MS = 120_000;
/** A failed layer is retried by itself (5 s, then 15 s): give it that long before moving on. */
const FAILED_GRACE_MS = 25_000;

export interface PrepareProgress {
  done: number;
  total: number;
  current: string | null;
}

/**
 * Opens each not-ready page in turn (so its map loads and its picture is saved), waiting until
 * the picture is up to date, a layer has failed past its retries, or the page times out.
 */
export function usePrepareMaps(
  doc: ReportDocument | null,
  boundary: FeatureCollection | null,
  values: Record<string, string>,
  scrollToFigure: (uid: string) => void
) {
  const latest = useRef({ doc, boundary, values });
  latest.current = { doc, boundary, values };
  const [progress, setProgress] = useState<PrepareProgress | null>(null);
  const cancelled = useRef(false);

  const start = async (sections?: Set<string> | null) => {
    if (progress || !doc) return;
    cancelled.current = false;
    // Uploaded-image figures with nothing uploaded need the user, not a map.
    const todo = mapIssues(doc, boundary, values, sections).filter((i) => i.state !== "no-image");
    setProgress({ done: 0, total: todo.length, current: null });
    const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
    for (const [i, issue] of todo.entries()) {
      if (cancelled.current) break;
      setProgress({ done: i, total: todo.length, current: issue.figureId });
      scrollToFigure(issue.uid);
      const t0 = Date.now();
      await sleep(1500);
      for (;;) {
        if (cancelled.current) break;
        const { doc: d, boundary: b, values: v } = latest.current;
        const figure = d?.figures.find((f) => f.uid === issue.uid);
        if (!figure) break;
        const state = mapState(figure, b, v);
        const busy = mapActivityOf(issue.uid);
        if (!busy && state === "ready") break;
        if (!busy && state === "failed" && Date.now() - t0 > FAILED_GRACE_MS) break;
        if (Date.now() - t0 > PAGE_TIMEOUT_MS) break;
        await sleep(1000);
      }
    }
    setProgress(null);
  };

  return { progress, start, cancel: () => void (cancelled.current = true) };
}
