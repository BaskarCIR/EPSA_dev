import type { ReportDocument } from "@/services/reportBuilder";

/** What the browser keeps for one document (a project's report or a template). */
export interface LocalCopy<T> {
  document: T;
  /** Server version these edits were made on. */
  baseVersion: number;
  /** True when the copy has edits the server has not received. */
  dirty: boolean;
  savedAt: number;
  /** The server copy the edits started from; lets edits be merged with someone else's save. */
  base?: T | null;
}

/** Kept for existing callers. */
export type LocalReportCopy = LocalCopy<ReportDocument>;

export interface ServerCopy<T> {
  version: number;
  document: T;
}

const KEY_PREFIX = "epsa.reportBuilder.";

export function localKey(kind: "report" | "template", id: string): string {
  return `${KEY_PREFIX}${kind}.v2.${id}`;
}

export function readLocalCopy<T>(key: string, isValid: (doc: unknown) => boolean): LocalCopy<T> | null {
  try {
    const raw = localStorage.getItem(key);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as LocalCopy<T>;
    if (!parsed || typeof parsed.baseVersion !== "number" || !isValid(parsed.document)) return null;
    return parsed;
  } catch {
    return null;
  }
}

/** Returns false when the browser refused (storage full or blocked). */
export function writeLocalCopy<T>(key: string, copy: LocalCopy<T>): boolean {
  try {
    localStorage.setItem(key, JSON.stringify(copy));
    return true;
  } catch {
    return false;
  }
}

export type InitialState<T> =
  | { kind: "empty" }
  | { kind: "ready"; document: T; baseVersion: number; dirty: boolean }
  | { kind: "conflict"; local: LocalCopy<T>; server: ServerCopy<T> };

/**
 * Pick what to open from the server copy and the browser copy.
 *
 * - Unsynced browser edits made on the current server version win (they are newer).
 * - Unsynced browser edits made on an older version conflict with someone else's save.
 * - Otherwise the server copy is used.
 */
export function decideInitialState<T>(
  server: ServerCopy<T> | null,
  local: LocalCopy<T> | null,
  merge?: Merge<T>
): InitialState<T> {
  if (!server) {
    return { kind: "empty" };
  }
  if (local?.dirty) {
    if (local.baseVersion === server.version) {
      return { kind: "ready", document: local.document, baseVersion: server.version, dirty: true };
    }
    // Someone saved since these edits began: keep both if they touched different things.
    const merged = merge && local.base ? merge(local.base, local.document, server.document) : null;
    if (merged !== null) {
      return { kind: "ready", document: merged, baseVersion: server.version, dirty: true };
    }
    return { kind: "conflict", local, server };
  }
  return { kind: "ready", document: server.document, baseVersion: server.version, dirty: false };
}

/** Offline start: use the browser copy if there is one. */
export function offlineState<T>(local: LocalCopy<T> | null): InitialState<T> | null {
  if (!local) return null;
  return { kind: "ready", document: local.document, baseVersion: local.baseVersion, dirty: local.dirty };
}

export function isReportDocument(doc: unknown): doc is ReportDocument {
  const d = doc as ReportDocument | null;
  return Boolean(d && Array.isArray(d.figures) && Array.isArray(d.sections) && d.theme);
}

const same = (a: unknown, b: unknown) => a === b || JSON.stringify(a) === JSON.stringify(b);

/**
 * Keep the previous objects for parts an edit didn't touch, so pages that
 * didn't change keep the same props and skip re-rendering. Returns
 * ``previous`` itself when nothing changed.
 */
export function shareUnchanged(previous: ReportDocument, next: ReportDocument): ReportDocument {
  const prevByUid = new Map(previous.figures.map((f) => [f.uid, f]));
  let changed = next.figures.length !== previous.figures.length;
  const figures = next.figures.map((figure, i) => {
    const old = prevByUid.get(figure.uid);
    if (old && same(old, figure)) {
      if (previous.figures[i] !== old) changed = true; // reordered
      return old;
    }
    changed = true;
    return figure;
  });
  const titleBlock = same(previous.title_block, next.title_block) ? previous.title_block : next.title_block;
  const sections = same(previous.sections, next.sections) ? previous.sections : next.sections;
  const theme = same(previous.theme, next.theme) ? previous.theme : next.theme;
  const variables = same(previous.variables, next.variables) ? previous.variables : next.variables;
  const facts = same(previous.facts, next.facts) ? previous.facts : next.facts;
  const contents = same(previous.contents, next.contents) ? previous.contents : next.contents;
  if (
    !changed &&
    titleBlock === previous.title_block &&
    sections === previous.sections &&
    theme === previous.theme &&
    variables === previous.variables &&
    facts === previous.facts &&
    contents === previous.contents &&
    next.start_page === previous.start_page &&
    next.template_id === previous.template_id &&
    next.template_name === previous.template_name &&
    next.schema_version === previous.schema_version
  ) {
    return previous;
  }
  return { ...next, figures, title_block: titleBlock, sections, theme, variables, facts, contents };
}

// --------------------------------------------------------------------------- three-way merge

/** Merge local edits with someone else's save, both made on ``base``. Null when they clash. */
export type Merge<T> = (base: T, local: T, server: T) => T | null;

const CONFLICT = Symbol("conflict");
type Merged = unknown | typeof CONFLICT;

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

/**
 * Merge one value. Unchanged on one side → take the other side's version.
 * Objects are merged key by key; arrays and plain values must not differ.
 */
function mergeValue(base: unknown, local: unknown, server: unknown): Merged {
  if (same(local, base)) return server;
  if (same(server, base)) return local;
  if (same(local, server)) return local;
  if (isPlainObject(base) && isPlainObject(local) && isPlainObject(server)) {
    const out: Record<string, unknown> = {};
    const keys = new Set([...Object.keys(base), ...Object.keys(local), ...Object.keys(server)]);
    for (const key of keys) {
      const value = mergeValue(base[key], local[key], server[key]);
      if (value === CONFLICT) return CONFLICT;
      if (value !== undefined) out[key] = value;
    }
    return out;
  }
  return CONFLICT;
}

type Figure = ReportDocument["figures"][number];

/** Figures are matched by uid, so two people can edit (or add) different pages at once. */
function mergeFigures(base: Figure[], local: Figure[], server: Figure[]): Figure[] | typeof CONFLICT {
  const order = (list: Figure[]) => list.map((f) => f.uid);
  const chosenOrder = mergeValue(order(base), order(local), order(server));
  if (chosenOrder === CONFLICT) return CONFLICT;
  const byUid = (list: Figure[]) => new Map(list.map((f) => [f.uid, f]));
  const b = byUid(base);
  const l = byUid(local);
  const s = byUid(server);
  // A page deleted on one side must not have been edited on the other.
  for (const [uid, baseFigure] of b) {
    if (!l.has(uid) && s.has(uid) && !same(s.get(uid), baseFigure)) return CONFLICT;
    if (!s.has(uid) && l.has(uid) && !same(l.get(uid), baseFigure)) return CONFLICT;
  }
  const result: Figure[] = [];
  for (const uid of chosenOrder as string[]) {
    const figure = mergeValue(b.get(uid), l.get(uid), s.get(uid));
    if (figure === CONFLICT) return CONFLICT;
    if (figure) result.push(figure as Figure);
  }
  return result;
}

export const mergeReports: Merge<ReportDocument> = (base, local, server) => {
  const { figures: bf, ...bRest } = base;
  const { figures: lf, ...lRest } = local;
  const { figures: sf, ...sRest } = server;
  const rest = mergeValue(bRest, lRest, sRest);
  if (rest === CONFLICT) return null;
  const figures = mergeFigures(bf, lf, sf);
  if (figures === CONFLICT) return null;
  const merged = { ...(rest as Omit<ReportDocument, "figures">), figures };
  // Every figure must still belong to a section.
  const keys = new Set(merged.sections.map((s) => s.key));
  return merged.figures.every((f) => keys.has(f.appendix)) ? merged : null;
};
