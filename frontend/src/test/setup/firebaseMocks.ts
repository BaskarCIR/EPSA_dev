/**
 * Shared Firebase mocks for Vitest (unit + browser test projects).
 * Prevents real Firebase init when modules import @/lib/firebase or firebase/firestore.
 */
import { vi } from 'vitest';

export const mockFirebaseUser = {
  uid: 'test-user-id',
  email: 'test@example.com',
  emailVerified: true,
  getIdToken: vi.fn(async () => 'test-token'),
  displayName: 'Test User',
};

vi.mock('@/lib/firebase', () => ({
  auth: {
    currentUser: mockFirebaseUser,
    onAuthStateChanged: vi.fn((cb: (u: unknown) => void) => {
      cb(mockFirebaseUser);
      return vi.fn();
    }),
  },
  db: {},
  storage: {},
  analytics: null,
  default: {},
  initAnalyticsIfSupported: vi.fn(async () => {}),
}));

vi.mock('firebase/firestore', () => ({
  getFirestore: vi.fn(),
  collection: vi.fn(),
  query: vi.fn((...args: unknown[]) => ({ queryArgs: args })),
  where: vi.fn(),
  orderBy: vi.fn(),
  limit: vi.fn((n: number) => ({ _limit: n })),
  startAfter: vi.fn(),
  startAt: vi.fn(),
  endAt: vi.fn(),
  getDocs: vi.fn(async () => ({
    docs: [],
    forEach: (_fn: (doc: unknown) => void) => {},
    empty: true,
  })),
  getCountFromServer: vi.fn(async () => ({ data: () => ({ count: 0 }) })),
  doc: vi.fn(),
  getDoc: vi.fn(async () => ({
    exists: () => true,
    data: () => ({
      organizationId: 'org-test',
      projectName: 'Test Project',
      projectType: 'solar',
      userId: mockFirebaseUser.uid,
    }),
  })),
  addDoc: vi.fn(async () => ({ id: 'doc-test' })),
  updateDoc: vi.fn(async () => {}),
  deleteDoc: vi.fn(async () => {}),
  deleteField: vi.fn(),
  Timestamp: class {
    toMillis() {
      return Date.now();
    }
    toDate() {
      return new Date();
    }
  },
}));

vi.mock('firebase/analytics', () => ({
  getAnalytics: vi.fn(),
  isSupported: vi.fn(async () => false),
  logEvent: vi.fn(),
}));
