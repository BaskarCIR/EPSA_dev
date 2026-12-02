// Minimal IndexedDB helper for storing screenshot dataURLs with TTL

const DB_NAME = 'epsa_screenshot_cache';
const STORE_NAME = 'screenshots';
const DEFAULT_TTL_DAYS = 1; // Screenshots expire after 1 days

interface CachedScreenshot {
  dataUrl: string;
  timestamp: number;
  ttl: number; // Time to live in milliseconds
}

let dbPromise: Promise<IDBDatabase> | null = null;

function openDB(): Promise<IDBDatabase> {
  if (typeof window === 'undefined') {
    return Promise.reject(new Error('No window environment'));
  }
  if (dbPromise) return dbPromise;
  dbPromise = new Promise((resolve, reject) => {
    const req = window.indexedDB.open(DB_NAME, 1);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(STORE_NAME)) {
        db.createObjectStore(STORE_NAME);
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error || new Error('IndexedDB open error'));
  });
  return dbPromise;
}

function makeKey(projectNo: string, sectionId: string): string {
  return `${projectNo}::${sectionId}`;
}

export async function idbSaveScreenshot(projectNo: string, sectionId: string, dataUrl: string, ttlDays: number = DEFAULT_TTL_DAYS): Promise<void> {
  if (!projectNo || !sectionId) return;
  try {
    const db = await openDB();
    const cachedData: CachedScreenshot = {
      dataUrl,
      timestamp: Date.now(),
      ttl: ttlDays * 24 * 60 * 60 * 1000 // Convert days to milliseconds
    };
    
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, 'readwrite');
      const store = tx.objectStore(STORE_NAME);
      store.put(cachedData, makeKey(projectNo, sectionId));
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error || new Error('IndexedDB write error'));
    });
  } catch {
    // ignore storage failures
  }
}

export async function idbLoadAllScreenshots(projectNo: string): Promise<Record<string, string>> {
  const result: Record<string, string> = {};
  if (!projectNo) return result;
  try {
    const db = await openDB();
    const expiredKeys: string[] = [];
    
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, 'readwrite'); // Use readwrite to delete expired
      const store = tx.objectStore(STORE_NAME);
      const cursorReq = store.openCursor();
      
      cursorReq.onsuccess = () => {
        const cursor = cursorReq.result as IDBCursorWithValue | null;
        if (!cursor) return;
        
        const key = String(cursor.key);
        const prefix = `${projectNo}::`;
        
        if (key.startsWith(prefix)) {
          const sectionId = key.substring(prefix.length);
          const cachedData = cursor.value as CachedScreenshot;
          
          // Check if screenshot is expired
          const now = Date.now();
          const isExpired = (now - cachedData.timestamp) > cachedData.ttl;
          
          if (isExpired) {
            // Mark for deletion
            expiredKeys.push(key);
          } else {
            // Use valid screenshot
            result[sectionId] = cachedData.dataUrl;
          }
        }
        cursor.continue();
      };
      
      tx.oncomplete = () => {
        // Delete expired entries
        if (expiredKeys.length > 0) {
          const deleteTx = db.transaction(STORE_NAME, 'readwrite');
          const deleteStore = deleteTx.objectStore(STORE_NAME);
          expiredKeys.forEach(key => deleteStore.delete(key));
        }
        resolve();
      };
      
      tx.onerror = () => reject(tx.error || new Error('IndexedDB read error'));
    });
  } catch {
    // ignore read failures
  }
  return result;
}

export async function idbClearProject(projectNo: string): Promise<void> {
  if (!projectNo) return;
  try {
    const db = await openDB();
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, 'readwrite');
      const store = tx.objectStore(STORE_NAME);
      const cursorReq = store.openCursor();
      cursorReq.onsuccess = () => {
        const cursor = cursorReq.result as IDBCursorWithValue | null;
        if (!cursor) return;
        const key = String(cursor.key);
        const prefix = `${projectNo}::`;
        if (key.startsWith(prefix)) {
          store.delete(key);
        }
        cursor.continue();
      };
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error || new Error('IndexedDB clear error'));
    });
  } catch {
    // ignore failures
  }
}

// Delete a single screenshot entry for a project/section
export async function idbDeleteScreenshot(projectNo: string, sectionId: string): Promise<void> {
  if (!projectNo || !sectionId) return;
  try {
    const db = await openDB();
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, 'readwrite');
      const store = tx.objectStore(STORE_NAME);
      store.delete(makeKey(projectNo, sectionId));
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error || new Error('IndexedDB delete error'));
    });
  } catch {
    // ignore failures
  }
}

// Utility function to clean up all expired screenshots across all projects
export async function idbCleanupExpiredScreenshots(): Promise<number> {
  let deletedCount = 0;
  try {
    const db = await openDB();
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, 'readwrite');
      const store = tx.objectStore(STORE_NAME);
      const cursorReq = store.openCursor();
      
      cursorReq.onsuccess = () => {
        const cursor = cursorReq.result as IDBCursorWithValue | null;
        if (!cursor) return;
        
        const cachedData = cursor.value as CachedScreenshot;
        const now = Date.now();
        const isExpired = (now - cachedData.timestamp) > cachedData.ttl;
        
        if (isExpired) {
          store.delete(cursor.key);
          deletedCount++;
        }
        cursor.continue();
      };
      
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error || new Error('IndexedDB cleanup error'));
    });
  } catch {
    // ignore failures
  }
  return deletedCount;
}


