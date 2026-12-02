import { createContext, useContext, useSyncExternalStore } from "react";

import type { ReportDocument } from "@/services/reportBuilder";

/**
 * Page numbers for the pages editor, kept outside the page props.
 *
 * Including or removing one figure renumbers every page after it. If the number
 * were a page prop, all ~70 pages would re-render (about 250 ms) to change one
 * label each; with this store only the small number labels update.
 */
export class PageNumberStore {
  private numbers = new Map<string, number | null>();
  private listeners = new Set<() => void>();

  /** Replace the numbers without notifying (safe during render). */
  replace(next: Map<string, number | null>) {
    this.numbers = next;
  }

  /** Tell the labels to read their numbers again. */
  notify() {
    this.listeners.forEach((listener) => listener());
  }

  get = (uid: string): number | null => this.numbers.get(uid) ?? null;

  subscribe = (listener: () => void) => {
    this.listeners.add(listener);
    return () => void this.listeners.delete(listener);
  };
}

export const PageNumberContext = createContext<PageNumberStore | null>(null);

const noSubscription = () => () => undefined;

/** This figure's page number (null when it is not in the report). */
export function usePageNumber(uid: string): number | null {
  const store = useContext(PageNumberContext);
  return useSyncExternalStore(store ? store.subscribe : noSubscription, () => (store ? store.get(uid) : null));
}

/** Key of the contents page in the page-number map (figure uids are hex, so it can't clash). */
export const CONTENTS_UID = "__contents";

/**
 * Every page's number, mirroring backend document.page_numbers: the contents page
 * (when included) is the first page, ``start_page``, and the figures follow it.
 * Reports number included figures only; templates number every figure by position.
 */
export function computePageNumbers(
  doc: Pick<ReportDocument, "figures" | "start_page">,
  isReport = true,
  withContents = true
): Map<string, number | null> {
  const map = new Map<string, number | null>();
  const first = isReport ? doc.start_page : 1;
  let next = first;
  map.set(CONTENTS_UID, withContents ? next++ : null);
  for (const f of doc.figures) map.set(f.uid, !isReport || f.include ? next++ : null);
  return map;
}
