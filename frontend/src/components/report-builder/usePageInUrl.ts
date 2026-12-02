import { useEffect, useRef } from "react";

import type { ReportFigure } from "@/services/reportBuilder";
import { CONTENTS_UID } from "./pageNumbers";

/**
 * Keep the page in view in the address bar, and open there.
 *
 * ``?page=7`` is the page number as printed; a figure left out of the report has
 * no page number, so it is ``?figure=B2`` instead (that form also works in links).
 * The URL is updated with replaceState: scrolling doesn't add history entries,
 * but a reload or a copied link comes back to the same page.
 */
export function usePageInUrl(
  scroller: HTMLElement | null,
  figures: ReportFigure[],
  numbers: Map<string, number | null>,
  /** Changes when the page zoom settles, so the first jump lands where the page finally is. */
  layoutKey: unknown
) {
  const latest = useRef({ figures, numbers });
  latest.current = { figures, numbers };

  // Open at the page named in the URL. Pages start at an estimated height and
  // settle as they draw, which moves the target; keep it pinned to the top while
  // that happens, until the user scrolls, clicks or types anywhere (or 8 s pass).
  const target = useRef<{ page: number | null; figure: string | null } | null>(readTarget());
  useEffect(() => {
    const wanted = target.current;
    if (!scroller || !wanted) return;
    const uid = resolveTarget(wanted, latest.current.figures, latest.current.numbers);
    const content = scroller.firstElementChild;
    if (!uid || !content) {
      target.current = null;
      return;
    }
    const jump = () => {
      if (target.current) window.document.getElementById(`figure-${uid}`)?.scrollIntoView({ block: "start" });
    };
    const ro = new ResizeObserver(jump); // any page above changed height: jump again
    ro.observe(content);
    const release = () => {
      target.current = null;
      stop();
    };
    const userInput = ["wheel", "pointerdown", "keydown", "touchstart"] as const;
    userInput.forEach((type) => window.addEventListener(type, release, { capture: true, passive: true }));
    const timer = setTimeout(release, 8000);
    function stop() {
      ro.disconnect();
      clearTimeout(timer);
      userInput.forEach((type) => window.removeEventListener(type, release, { capture: true }));
    }
    jump();
    return stop;
  }, [scroller, layoutKey]);

  // Follow the page in view.
  useEffect(() => {
    if (!scroller) return;
    let timer: ReturnType<typeof setTimeout> | null = null;
    const update = () => {
      timer = null;
      if (target.current) return; // still holding the linked page while the layout settles
      const uid = pageInView(scroller);
      if (!uid) return;
      const { figures: list, numbers: nums } = latest.current;
      const figure = list.find((f) => f.uid === uid);
      const page = nums.get(uid);
      if (!figure && (uid !== CONTENTS_UID || page == null)) return;
      const url = new URL(window.location.href);
      url.searchParams.delete("page");
      url.searchParams.delete("figure");
      if (page !== null && page !== undefined) url.searchParams.set("page", String(page));
      else if (figure) url.searchParams.set("figure", figure.figure_id);
      if (url.href !== window.location.href) window.history.replaceState(window.history.state, "", url);
    };
    const onScroll = () => {
      if (!timer) timer = setTimeout(update, 200);
    };
    scroller.addEventListener("scroll", onScroll, { passive: true });
    return () => {
      scroller.removeEventListener("scroll", onScroll);
      if (timer) clearTimeout(timer);
    };
  }, [scroller]);
}

function readTarget(): { page: number | null; figure: string | null } | null {
  if (typeof window === "undefined") return null;
  const params = new URLSearchParams(window.location.search);
  const page = Number.parseInt(params.get("page") ?? "", 10);
  const figure = params.get("figure")?.trim() || null;
  if (!Number.isFinite(page) && !figure) return null;
  return { page: Number.isFinite(page) ? page : null, figure };
}

/** The figure a ?page= / ?figure= link points at, if it exists. */
export function resolveTarget(
  wanted: { page: number | null; figure: string | null },
  figures: ReportFigure[],
  numbers: Map<string, number | null>
): string | null {
  if (wanted.page !== null) {
    if (numbers.get(CONTENTS_UID) === wanted.page) return CONTENTS_UID;
    const byPage = figures.find((f) => numbers.get(f.uid) === wanted.page);
    if (byPage) return byPage.uid;
  }
  if (wanted.figure) {
    const id = wanted.figure.toLowerCase();
    return figures.find((f) => f.figure_id.toLowerCase() === id)?.uid ?? null;
  }
  return null;
}

/** The figure whose page fills the top part of the editor. */
function pageInView(scroller: HTMLElement): string | null {
  const top = scroller.getBoundingClientRect().top + scroller.clientHeight * 0.3;
  for (const section of scroller.querySelectorAll<HTMLElement>('section[id^="figure-"]')) {
    if (section.getBoundingClientRect().bottom > top) return section.id.slice("figure-".length);
  }
  return null;
}
