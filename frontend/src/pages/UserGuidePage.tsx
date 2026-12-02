import { useEffect, useState } from "react";
import { Cloud, ArrowDownToLine, Loader2, FileText } from "lucide-react";
import { API_BASE_URL, getAuthToken } from "@/lib/api";
import { useAuth } from "@/contexts/auth-context";

export default function UserGuidePage() {
  const { loading: authLoading, isAuthenticated } = useAuth();
  const [viewerSrc, setViewerSrc] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [isViewerLoaded, setIsViewerLoaded] = useState(false);
  const [progressPct, setProgressPct] = useState<number | null>(null);
  const [phase, setPhase] = useState<"checking-cache" | "connecting" | "downloading" | "processing" | "rendering">("checking-cache");

  useEffect(() => {
    let active = true;
    let objectUrl: string | null = null;
    const controller = new AbortController();

    // IndexedDB helpers
    const openDB = (): Promise<IDBDatabase> =>
      new Promise((resolve, reject) => {
        const req = indexedDB.open("PDFCacheDB", 1);
        req.onupgradeneeded = () => {
          const db = req.result;
          if (!db.objectStoreNames.contains("files")) {
            db.createObjectStore("files");
          }
        };
        req.onsuccess = () => resolve(req.result);
        req.onerror = () => reject(req.error);
      });

    const getBlobFromDB = (db: IDBDatabase, key: string): Promise<Blob | null> =>
      new Promise((resolve, reject) => {
        const tx = db.transaction("files", "readonly");
        const store = tx.objectStore("files");
        const getReq = store.get(key);
        getReq.onsuccess = () => resolve((getReq.result as Blob) || null);
        getReq.onerror = () => reject(getReq.error);
      });

    const putBlobToDB = (db: IDBDatabase, key: string, blob: Blob): Promise<void> =>
      new Promise((resolve, reject) => {
        const tx = db.transaction("files", "readwrite");
        const store = tx.objectStore("files");
        const putReq = store.put(blob, key);
        putReq.onsuccess = () => resolve();
        putReq.onerror = () => reject(putReq.error);
      });

    const loadWithProgress = async () => {
      try {
        if (!active) return;
        if (authLoading) return;
        if (!isAuthenticated) {
          setError("Unable to load user guide.");
          return;
        }

        // 1) Check IndexedDB cache first
        setPhase("checking-cache");
        try {
          const db = await openDB();
          const cached = await getBlobFromDB(db, "epsa-user-guide");
          if (cached && active) {
            objectUrl = URL.createObjectURL(cached);
            setPhase("rendering");
            setViewerSrc(`/assets/pdfjs/web/viewer.html?file=${encodeURIComponent(objectUrl)}`);
            return; // Skip network
          }
        } catch {
          // If IndexedDB fails, continue with network
        }

        // 2) Fallback to network with progress
        setPhase("connecting");
        const token = await getAuthToken();
        const pdfUrl = `${API_BASE_URL}/user-guide/epsa-guide`;
        const resp = await fetch(pdfUrl, {
          cache: "no-store",
          signal: controller.signal,
          headers: { Authorization: `Bearer ${token}` },
        });
        if (!resp.ok || !resp.body) throw new Error("Failed to fetch PDF");

        const contentLengthHeader = resp.headers.get("Content-Length");
        const totalBytes = contentLengthHeader ? parseInt(contentLengthHeader, 10) : NaN;
        const reader = resp.body.getReader();
        const chunks: ArrayBuffer[] = [];
        let received = 0;
        setPhase("downloading");
        while (true) {
          const { done, value } = await reader.read();
          if (done) break;
          if (value) {
            const buffer = value.buffer.slice(value.byteOffset, value.byteOffset + value.byteLength);
            chunks.push(buffer);
            received += value.byteLength;
            if (!Number.isNaN(totalBytes) && totalBytes > 0) {
              const pct = Math.max(0, Math.min(100, Math.round((received / totalBytes) * 100)));
              setProgressPct(pct);
            } else {
              setProgressPct(null);
            }
          }
        }
        if (!active) return;

        setPhase("processing");
        const pdfBlob = new Blob(chunks, { type: "application/pdf" });

        // Save to IndexedDB (best effort)
        try {
          const db = await openDB();
          await putBlobToDB(db, "epsa-user-guide", pdfBlob);
        } catch {
          // ignore cache write failure
        }

        objectUrl = URL.createObjectURL(pdfBlob);
        setPhase("rendering");
        setViewerSrc(`/assets/pdfjs/web/viewer.html?file=${encodeURIComponent(objectUrl)}`);
      } catch (e: any) {
        if (e?.name === "AbortError") return;
        setError("Unable to load user guide.");
      }
    };

    loadWithProgress();
    return () => {
      active = false;
      controller.abort();
      if (objectUrl) URL.revokeObjectURL(objectUrl);
    };
  }, [authLoading, isAuthenticated]);

  return (
    <div className="w-screen h-screen overflow-hidden relative">
      {viewerSrc ? (
        <iframe
          src={viewerSrc}
          width="100%"
          height="100%"
          style={{ border: "none" }}
          title="EPSA User Guide"
          onLoad={() => setIsViewerLoaded(true)}
        />
      ) : error ? (
        <div className="w-full h-full flex items-center justify-center text-sm text-muted-foreground">
          {error}
        </div>
      ) : (
        <div className="w-full h-full" />
      )}

      {(!viewerSrc || (viewerSrc && !isViewerLoaded)) && (
        <div className="absolute inset-0 flex items-center justify-center bg-slate-900/80 backdrop-blur-md text-white">
          <div className="bg-white/5 rounded-xl border border-white/10 p-8 shadow-xl w-[28rem] max-w-[90%]">
            <div className="flex flex-col items-center gap-4">
              {/* Dynamic icon per phase */}
              <div className="h-12 w-12 flex items-center justify-center">
                {phase === "connecting" && <Cloud className="h-10 w-10 text-[#2da9de] animate-pulse" />}
                {phase === "downloading" && <ArrowDownToLine className="h-10 w-10 text-[#2da9de] animate-bounce" />}
                {phase === "processing" && <Loader2 className="h-10 w-10 text-[#2da9de] animate-spin" />}
                {phase === "rendering" && <FileText className="h-10 w-10 text-[#2da9de]" />}
              </div>

              {/* Status text */}
              <div className="text-center space-y-1">
                <div className="text-base">
                  {phase === "connecting" && "Loading user guide..."}
                  {phase === "downloading" && (progressPct !== null ? "Downloading..." : "Downloading...")}
                  {phase === "processing" && "Preparing viewer..."}
                  {phase === "rendering" && "Initializing viewer..."}
                </div>
                {phase === "downloading" && progressPct !== null && (
                  <div className="text-lg font-semibold">{progressPct}%</div>
                )}
              </div>

              {/* Progress bar */}
              {phase === "downloading" && (
                <div className="w-full">
                  <div className="relative w-full h-4 bg-slate-700 rounded-md overflow-hidden">
                    <div
                      className="h-full bg-gradient-to-r from-[#2da9de] to-[#0b6ea8]"
                      style={{ width: `${Math.max(0, Math.min(100, progressPct ?? 0))}%`, transition: "width 150ms linear" }}
                    />
                    {/* Shimmer overlay */}
                    <div className="pointer-events-none absolute inset-0 bg-gradient-to-r from-transparent via-white/30 to-transparent animate-pulse" />
                  </div>
                </div>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
