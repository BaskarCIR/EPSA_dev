import { useCallback, useEffect, useMemo, useRef, useState } from "react";

import {
  describeReportBuilderError,
  fetchReport,
  type ReportType,
  fetchTemplate,
  ReportConflictError,
  saveReportChanges,
  saveTemplate,
  type ReportDocument,
} from "@/services/reportBuilder";
import {
  decideInitialState,
  isReportDocument,
  mergeReports,
  localKey,
  offlineState,
  readLocalCopy,
  shareUnchanged,
  writeLocalCopy,
  type LocalCopy,
  type Merge,
  type ServerCopy,
} from "./reportSync";

const LOCAL_SAVE_DELAY_MS = 300;
/**
 * Server saves are batched: sent after this long without changes, but at least
 * every SERVER_SYNC_MAX_WAIT_MS while changes keep coming (maps settling as you
 * scroll, typing). Every change is in the browser copy within LOCAL_SAVE_DELAY_MS,
 * and a pending save is sent at once when the tab is hidden or closed.
 */
const SERVER_SYNC_DELAY_MS = 4000;
const SERVER_SYNC_MAX_WAIT_MS = 20000;
const RETRY_DELAY_MS = 15000;

export type SyncStatus =
  | "loading"
  | "empty" // nothing stored yet (a project without a report)
  | "synced"
  | "pending" // edits saved in the browser, waiting to sync
  | "syncing"
  | "offline" // last sync failed; edits are safe in the browser
  | "conflict"
  | "error";

export interface SyncAdapter<T> {
  storageKey: string;
  load: () => Promise<ServerCopy<T> | null>;
  /** Throws ReportConflictError whose ``server`` has ``version`` and ``document`` on 409. */
  /** ``base`` is the copy saved as ``baseVersion`` (null if unknown), so a save can send only the changes. */
  save: (baseVersion: number, document: T, base: T | null) => Promise<{ version: number }>;
  isValid: (doc: unknown) => boolean;
  /** Keep unchanged parts of the previous document (see shareUnchanged). */
  share: (previous: T, next: T) => T;
  /** Combine local edits with someone else's save when they touched different things. */
  merge?: Merge<T>;
}

export interface SyncedDocument<T> {
  status: SyncStatus;
  document: T | null;
  error: string | null;
  conflict: { local: LocalCopy<T>; server: ServerCopy<T> } | null;
  lastSyncedAt: number | null;
  localSaveFailed: boolean;
  /** Apply an edit; the function gets a deep copy it may change in place. */
  update: (edit: (draft: T) => void) => void;
  /** Start editing a document the server just created. */
  open: (document: T, version: number) => void;
  keepMine: () => void;
  takeServerCopy: () => void;
  syncNow: () => Promise<void>;
  setFailed: (message: string) => void;
}

export function useSyncedDocument<T>(adapter: SyncAdapter<T>): SyncedDocument<T> {
  const [status, setStatus] = useState<SyncStatus>("loading");
  const [document, setDocument] = useState<T | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [conflict, setConflict] = useState<SyncedDocument<T>["conflict"]>(null);
  const [lastSyncedAt, setLastSyncedAt] = useState<number | null>(null);
  const [localSaveFailed, setLocalSaveFailed] = useState(false);

  const adapterRef = useRef(adapter);
  adapterRef.current = adapter;
  const key = adapter.storageKey;

  // Refs hold the truth for async work; state mirrors them for rendering.
  const docRef = useRef<T | null>(null);
  /** The server copy at baseVersion: what local edits started from (for merging). */
  const baseRef = useRef<T | null>(null);
  const baseVersionRef = useRef(0);
  const dirtyRef = useRef(false);
  const inFlightRef = useRef(false);
  const syncTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const localTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const blockedRef = useRef(true); // no syncing while loading or in conflict

  const persistLocal = useCallback(() => {
    if (!docRef.current) return;
    const ok = writeLocalCopy(key, {
      document: docRef.current,
      baseVersion: baseVersionRef.current,
      dirty: dirtyRef.current,
      savedAt: Date.now(),
      base: dirtyRef.current ? baseRef.current : null,
    });
    setLocalSaveFailed(!ok);
  }, [key]);

  const sync = useCallback(async () => {
    if (syncTimer.current) {
      clearTimeout(syncTimer.current);
      syncTimer.current = null;
    }
    if (blockedRef.current || inFlightRef.current || !dirtyRef.current || !docRef.current) return;
    inFlightRef.current = true;
    setStatus("syncing");
    const sent = docRef.current;
    try {
      const saved = await adapterRef.current.save(baseVersionRef.current, sent, baseRef.current);
      baseVersionRef.current = saved.version;
      baseRef.current = sent;
      if (docRef.current === sent) dirtyRef.current = false;
      persistLocal();
      setLastSyncedAt(Date.now());
      setStatus(dirtyRef.current ? "pending" : "synced");
      setError(null);
    } catch (err) {
      const server = err instanceof ReportConflictError ? (err.server as ServerCopy<T>) : null;
      const merged =
        server && adapterRef.current.merge && baseRef.current && docRef.current
          ? adapterRef.current.merge(baseRef.current, docRef.current, server.document)
          : null;
      if (server && merged !== null) {
        // Both sets of changes kept: continue from the other save and send the result.
        docRef.current = merged;
        baseRef.current = server.document;
        baseVersionRef.current = server.version;
        dirtyRef.current = true;
        setDocument(merged);
        persistLocal();
        setStatus("pending");
        syncTimer.current = setTimeout(() => void sync(), 0);
      } else if (err instanceof ReportConflictError) {
        blockedRef.current = true;
        setConflict({
          local: { document: docRef.current as T, baseVersion: baseVersionRef.current, dirty: true, savedAt: Date.now() },
          server: err.server as ServerCopy<T>,
        });
        setStatus("conflict");
      } else {
        setError(await describeReportBuilderError(err));
        setStatus("offline");
        syncTimer.current = setTimeout(() => void sync(), RETRY_DELAY_MS);
      }
    } finally {
      inFlightRef.current = false;
    }
    if (dirtyRef.current && !blockedRef.current && !syncTimer.current) {
      syncTimer.current = setTimeout(() => void sync(), SERVER_SYNC_DELAY_MS);
    }
  }, [persistLocal]);

  /** First unsaved change since the last server save (for the max wait). */
  const pendingSince = useRef<number | null>(null);
  const scheduleSync = useCallback(() => {
    const now = Date.now();
    if (pendingSince.current === null) pendingSince.current = now;
    const wait = Math.max(0, Math.min(SERVER_SYNC_DELAY_MS, pendingSince.current + SERVER_SYNC_MAX_WAIT_MS - now));
    if (syncTimer.current) clearTimeout(syncTimer.current);
    syncTimer.current = setTimeout(() => {
      pendingSince.current = null;
      void sync();
    }, wait);
  }, [sync]);

  // Send a pending save straight away when the tab is hidden or closed.
  useEffect(() => {
    const flush = () => {
      if (window.document.visibilityState === "hidden" && dirtyRef.current) {
        pendingSince.current = null;
        void sync();
      }
    };
    window.addEventListener("visibilitychange", flush);
    window.addEventListener("pagehide", flush);
    return () => {
      window.removeEventListener("visibilitychange", flush);
      window.removeEventListener("pagehide", flush);
    };
  }, [sync]);

  const begin = useCallback(
    (next: T, baseVersion: number, dirty: boolean, base: T | null) => {
      docRef.current = next;
      baseRef.current = base;
      baseVersionRef.current = baseVersion;
      dirtyRef.current = dirty;
      blockedRef.current = false;
      setDocument(next);
      setConflict(null);
      persistLocal();
      setStatus(dirty ? "pending" : "synced");
      if (dirty) void sync();
    },
    [persistLocal, sync]
  );

  // Load once per document.
  useEffect(() => {
    let cancelled = false;
    blockedRef.current = true;
    setStatus("loading");
    setDocument(null);
    setConflict(null);
    setError(null);
    const local = readLocalCopy<T>(key, adapterRef.current.isValid);
    (async () => {
      try {
        const server = await adapterRef.current.load();
        if (cancelled) return;
        const state = decideInitialState(server, local, adapterRef.current.merge);
        if (state.kind === "empty") setStatus("empty");
        else if (state.kind === "conflict") {
          docRef.current = state.local.document;
          setDocument(state.local.document);
          setConflict({ local: state.local, server: state.server });
          setStatus("conflict");
        } else {
          // Ready states from the server are always at the server's version.
          begin(state.document, state.baseVersion, state.dirty, server ? server.document : null);
          if (!state.dirty) setLastSyncedAt(Date.now());
        }
      } catch (err) {
        if (cancelled) return;
        const fallback = offlineState(local);
        const message = await describeReportBuilderError(err);
        if (fallback && fallback.kind === "ready") {
          begin(fallback.document, fallback.baseVersion, fallback.dirty, local?.base ?? null);
          setError(message);
          setStatus("offline");
        } else {
          setError(message);
          setStatus("error");
        }
      }
    })();
    return () => {
      cancelled = true;
      if (syncTimer.current) clearTimeout(syncTimer.current);
      if (localTimer.current) clearTimeout(localTimer.current);
    };
  }, [begin, key]);

  // Keep the browser copy current if the tab is closed mid-edit.
  useEffect(() => {
    const flush = () => {
      if (localTimer.current) {
        clearTimeout(localTimer.current);
        localTimer.current = null;
        persistLocal();
      }
    };
    window.addEventListener("pagehide", flush);
    return () => {
      window.removeEventListener("pagehide", flush);
      flush();
    };
  }, [persistLocal]);

  const update = useCallback(
    (edit: (draft: T) => void) => {
      if (!docRef.current || blockedRef.current) return;
      const previous = docRef.current;
      const draft = structuredClone(previous);
      edit(draft);
      const next = adapterRef.current.share(previous, draft);
      if (next === previous) return;
      docRef.current = next;
      dirtyRef.current = true;
      setDocument(next);
      if (!inFlightRef.current) setStatus((s) => (s === "offline" ? s : "pending"));
      if (localTimer.current) clearTimeout(localTimer.current);
      localTimer.current = setTimeout(() => {
        localTimer.current = null;
        persistLocal();
      }, LOCAL_SAVE_DELAY_MS);
      scheduleSync();
    },
    [persistLocal, scheduleSync]
  );

  const open = useCallback(
    (next: T, version: number) => {
      begin(next, version, false, next);
      setLastSyncedAt(Date.now());
    },
    [begin]
  );

  const keepMine = useCallback(() => {
    if (conflict) begin(conflict.local.document, 0, true, conflict.server.document); // 0 = overwrite the stored copy
  }, [begin, conflict]);

  const takeServerCopy = useCallback(() => {
    if (!conflict) return;
    begin(conflict.server.document, conflict.server.version, false, conflict.server.document);
    setLastSyncedAt(Date.now());
  }, [begin, conflict]);

  const setFailed = useCallback((message: string) => {
    setError(message);
    setStatus("error");
  }, []);

  return {
    status,
    document,
    error,
    conflict,
    lastSyncedAt,
    localSaveFailed,
    update,
    open,
    keepMine,
    takeServerCopy,
    syncNow: sync,
    setFailed,
  };
}

/** One of a project's appendix reports (Phase I ESA, Biological or Cultural). */
export function useReportDocument(projectId: string, type: ReportType): SyncedDocument<ReportDocument> {
  const adapter = useMemo<SyncAdapter<ReportDocument>>(
    () => ({
      // Phase I ESA keeps its original key, so browser copies made before report types still load.
      storageKey: localKey("report", type === "phase1_esa" ? projectId : `${projectId}:${type}`),
      load: () => fetchReport(projectId, type),
      save: (baseVersion, doc, base) => saveReportChanges(projectId, type, baseVersion, base, doc),
      isValid: isReportDocument,
      share: shareUnchanged,
      merge: mergeReports,
    }),
    [projectId, type]
  );
  return useSyncedDocument(adapter);
}

/** What the template editor edits: name and description alongside the body. */
export interface TemplateDraft {
  name: string;
  description: string;
  builtin: boolean;
  body: ReportDocument;
}

function shareTemplate(previous: TemplateDraft, next: TemplateDraft): TemplateDraft {
  const body = shareUnchanged(previous.body, next.body);
  if (body === previous.body && previous.name === next.name && previous.description === next.description) {
    return previous;
  }
  return { ...next, body };
}

const mergeTemplates: Merge<TemplateDraft> = (base, local, server) => {
  const body = mergeReports(base.body, local.body, server.body);
  if (body === null) return null;
  const pick = (b: string, l: string, s: string) => (l === b ? s : s === b ? l : l === s ? l : null);
  const name = pick(base.name, local.name, server.name);
  const description = pick(base.description, local.description, server.description);
  if (name === null || description === null) return null;
  return { name, description, builtin: server.builtin, body };
};

/** A template. Built-in templates open read-only. */
export function useTemplateDocument(templateId: string): SyncedDocument<TemplateDraft> {
  const adapter = useMemo<SyncAdapter<TemplateDraft>>(
    () => ({
      storageKey: localKey("template", templateId),
      load: async () => {
        const t = await fetchTemplate(templateId);
        return {
          version: t.version,
          document: { name: t.name, description: t.description, builtin: t.builtin, body: t.body },
        };
      },
      save: async (base, draft) => {
        try {
          return await saveTemplate(templateId, base, { name: draft.name, description: draft.description, body: draft.body });
        } catch (err) {
          if (err instanceof ReportConflictError) {
            const t = err.server as unknown as { version: number; name: string; description: string; body: ReportDocument };
            throw new ReportConflictError({
              version: t.version,
              document: { name: t.name, description: t.description, builtin: false, body: t.body },
            });
          }
          throw err;
        }
      },
      isValid: (doc) => isReportDocument((doc as TemplateDraft | null)?.body),
      share: shareTemplate,
      merge: mergeTemplates,
    }),
    [templateId]
  );
  return useSyncedDocument(adapter);
}
