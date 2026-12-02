/**
 * IndexedDB cache for report section JSON data.
 * Provides 0ms repeat-visit loading by caching fetched section payloads locally.
 * Section data is immutable per jobId, so we use a 14-day TTL.
 * A startup cleanup routine evicts entries older than 14 days.
 */

const DB_NAME = 'epsa_report_sections';
const STORE_NAME = 'sections';
const DB_VERSION = 1;
const DEFAULT_TTL_MS = 14 * 24 * 60 * 60 * 1000; // 14 days

interface CachedSection {
  data: unknown;
  timestamp: number;
  ttl: number;
}

let dbPromise: Promise<IDBDatabase> | null = null;

function openDB(): Promise<IDBDatabase> {
  if (typeof window === 'undefined') {
    return Promise.reject(new Error('No window environment'));
  }
  if (dbPromise) return dbPromise;
  dbPromise = new Promise((resolve, reject) => {
    const req = window.indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(STORE_NAME)) {
        db.createObjectStore(STORE_NAME);
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => {
      dbPromise = null;
      reject(req.error || new Error('IndexedDB open error'));
    };
  });
  return dbPromise;
}

function makeKey(jobId: string, sectionId: string): string {
  return `${jobId}::${sectionId}`;
}

export async function getCachedSection(jobId: string, sectionId: string): Promise<unknown | null> {
  if (!jobId || !sectionId) return null;
  try {
    const db = await openDB();
    return new Promise((resolve) => {
      const tx = db.transaction(STORE_NAME, 'readonly');
      const store = tx.objectStore(STORE_NAME);
      const req = store.get(makeKey(jobId, sectionId));
      req.onsuccess = () => {
        const cached = req.result as CachedSection | undefined;
        if (!cached) {
          resolve(null);
          return;
        }
        const expired = Date.now() - cached.timestamp > cached.ttl;
        resolve(expired ? null : cached.data);
      };
      req.onerror = () => resolve(null);
    });
  } catch {
    return null;
  }
}

export async function setCachedSection(
  jobId: string,
  sectionId: string,
  data: unknown,
  ttlMs: number = DEFAULT_TTL_MS,
): Promise<void> {
  if (!jobId || !sectionId) return;
  try {
    const db = await openDB();
    const entry: CachedSection = { data, timestamp: Date.now(), ttl: ttlMs };
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, 'readwrite');
      const store = tx.objectStore(STORE_NAME);
      store.put(entry, makeKey(jobId, sectionId));
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
  } catch {
    // Silently ignore write failures
  }
}

export async function clearJobCache(jobId: string): Promise<void> {
  if (!jobId) return;
  try {
    const db = await openDB();
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, 'readwrite');
      const store = tx.objectStore(STORE_NAME);
      const cursorReq = store.openCursor();
      cursorReq.onsuccess = () => {
        const cursor = cursorReq.result as IDBCursorWithValue | null;
        if (!cursor) return;
        if (String(cursor.key).startsWith(`${jobId}::`)) {
          store.delete(cursor.key);
        }
        cursor.continue();
      };
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
  } catch {
    // Silently ignore
  }
}

/**
 * Evict all cached entries older than 14 days.
 * Call once at app startup to keep IndexedDB from growing unbounded.
 */
export async function evictExpiredCache(): Promise<void> {
  if (typeof window === 'undefined') return;
  try {
    const db = await openDB();
    const now = Date.now();
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, 'readwrite');
      const store = tx.objectStore(STORE_NAME);
      const cursorReq = store.openCursor();
      cursorReq.onsuccess = () => {
        const cursor = cursorReq.result as IDBCursorWithValue | null;
        if (!cursor) return;
        const entry = cursor.value as CachedSection | undefined;
        if (entry && now - entry.timestamp > entry.ttl) {
          store.delete(cursor.key);
        }
        cursor.continue();
      };
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
  } catch {
    // Silently ignore — cleanup is best-effort
  }
}
