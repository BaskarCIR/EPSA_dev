/**
 * Shared mocks for component / a11y / perf tests (happy-dom).
 * Loaded via vitest setupFiles on browser-environment projects.
 */
import './firebaseMocks';
import React from 'react';
import { vi } from 'vitest';

function ensureMemoryStorage(): Storage {
  const store = new Map<string, string>();
  return {
    getItem: (key: string) => (store.has(key) ? store.get(key)! : null),
    setItem: (key: string, value: string) => {
      store.set(String(key), String(value));
    },
    removeItem: (key: string) => {
      store.delete(String(key));
    },
    clear: () => store.clear(),
    key: (index: number) => Array.from(store.keys())[index] ?? null,
    get length() {
      return store.size;
    },
  } as Storage;
}

function installStorage(name: 'localStorage' | 'sessionStorage') {
  const current = (globalThis as Record<string, unknown>)[name] as Storage | undefined;
  if (current && typeof current.getItem === 'function') return;
  const storage = ensureMemoryStorage();
  Object.defineProperty(globalThis, name, { value: storage, configurable: true });
  if (typeof window !== 'undefined') {
    Object.defineProperty(window, name, { value: storage, configurable: true });
  }
}

installStorage('localStorage');
installStorage('sessionStorage');

vi.mock('@/contexts/UserContext', () => ({
  useUser: () => ({
    user: {
      id: 'test-user',
      firstName: 'Test',
      lastName: 'User',
      email: 'test@example.com',
      organizationId: 'org-test',
    },
    loading: false,
    error: null,
    refreshUserInfo: vi.fn(async () => {}),
    reloadUser: vi.fn(async () => {}),
  }),
  UserProvider: ({ children }: { children: React.ReactNode }) => children,
}));

vi.mock('@/services/userService', () => ({
  userService: {
    getUserInfo: vi.fn(async () => ({
      id: 'test-user',
      firstName: 'Test',
      lastName: 'User',
      email: 'test@example.com',
    })),
  },
}));

vi.mock('@/contexts/auth-context', async () => {
  const { mockFirebaseUser } = await import('./firebaseMocks');
  return {
  useAuth: () => ({
    user: {
      uid: mockFirebaseUser.uid,
      email: mockFirebaseUser.email,
      emailVerified: true,
      organizationId: 'org-test',
      role: 'super_admin',
    },
    loading: false,
    login: vi.fn(),
    logout: vi.fn(),
    isAuthenticated: true,
    userRole: 'super_admin',
    refreshToken: vi.fn(async () => 'test-token'),
    getToken: vi.fn(async () => 'test-token'),
  }),
  AuthProvider: ({ children }: { children: React.ReactNode }) => children,
  };
});

vi.mock('@/lib/api', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/lib/api')>();
  return {
    ...actual,
    api: {
      get: vi.fn(async () => ({ data: [] })),
      post: vi.fn(async () => ({ data: {} })),
      put: vi.fn(async () => ({ data: {} })),
      delete: vi.fn(async () => ({ data: {} })),
    },
    makeAuthenticatedRequest: vi.fn(async () => ({
      ok: true,
      status: 200,
      json: async () => ({}),
    })),
  };
});

vi.mock('@/services/api', () => ({
  getAllUsers: vi.fn(async () => []),
  updateUser: vi.fn(async (user: unknown) => user),
}));

const emptyPaginated = async () => ({
  items: [],
  page: 1,
  page_size: 10,
  total: 0,
  total_pages: 0,
});

const emptyTxPaginated = async () => ({
  items: [],
  pagination: { page: 1, page_size: 10, total_records: 0, total_pages: 0 },
});

vi.mock('@/lib/stripe', () => ({
  getStripe: vi.fn(async () => null),
  // Builds carry a publishable key; the panel refuses to start checkout without one.
  hasStripePublishableKey: vi.fn(() => true),
  stripeApi: {
    getMyWallet: vi.fn(async () => ({
      walletId: 'w-test',
      organizationId: 'org-test',
      credits: 10,
      totalCreditsEarned: 10,
      totalCreditsUsed: 0,
      lastTopUp: null,
      createdAt: '',
      updatedAt: '',
    })),
    getMyTransactions: vi.fn(async () => []),
    getMyTransactionsPaginated: vi.fn(emptyTxPaginated),
    getPlans: vi.fn(async () => []),
    checkReportAccess: vi.fn(async () => ({
      can_generate: true,
      message: 'ok',
      requires_payment: false,
      requires_topup: false,
      credits_remaining: 10,
      plan_type: 'pro',
    })),
    listWallets: vi.fn(async () => []),
    listWalletsPaginated: vi.fn(emptyPaginated),
    listSubscriptions: vi.fn(async () => []),
    listTransactionsPaginated: vi.fn(emptyPaginated),
    getAnalytics: vi.fn(async () => ({
      mrr: { mrr: 0, arr: 0, subscriptions: { pro: 0, premium: 0, enterprise: 0, total: 0 } },
      revenue_summary: {
        period: { start: '', end: '' },
        revenue: { total: 0, subscription: 0, report_purchases: 0, credit_topups: 0 },
        credits: { added: 0, used: 0 },
        transaction_count: 0,
      },
    })),
    getWallet: vi.fn(async () => ({
      walletId: 'w-test',
      organizationId: 'org-test',
      credits: 10,
      totalCreditsEarned: 10,
      totalCreditsUsed: 0,
      lastTopUp: null,
      createdAt: '',
      updatedAt: '',
    })),
    verifySession: vi.fn(async () => ({ status: 'complete' })),
    createProCheckout: vi.fn(async () => ({ checkout_url: '', session_id: '', transaction_id: '' })),
    createPremiumCheckout: vi.fn(async () => ({ checkout_url: '', session_id: '', transaction_id: '' })),
    changeSubscriptionPlan: vi.fn(async () => ({ message: 'ok', planType: 'pro', organizationId: 'org-test' })),
    createTopUpPayment: vi.fn(async () => ({ checkout_url: '', session_id: '', transaction_id: '' })),
    createReportPayment: vi.fn(async () => ({ checkout_url: '', session_id: '', transaction_id: '' })),
    createTopUpPaymentEmbedded: vi.fn(async () => ({ client_secret: '', session_id: '', transaction_id: '' })),
    createReportPaymentEmbedded: vi.fn(async () => ({ client_secret: '', session_id: '', transaction_id: '' })),
    getStripeInvoiceHostedUrl: vi.fn(async () => ({ url: '' })),
    addCredits: vi.fn(async () => ({})),
    cancelSubscription: vi.fn(async () => ({})),
    deleteSubscription: vi.fn(async () => ({})),
    syncSubscription: vi.fn(async () => ({})),
    createTrialSubscription: vi.fn(async () => ({})),
    createCustomPlan: vi.fn(async () => ({})),
  },
}));

vi.mock('@/services/analytics', () => ({
  analyticsService: {
    trackEvent: vi.fn(),
    trackError: vi.fn(),
    trackPageView: vi.fn(),
  },
}));

vi.mock('posthog-js', () => ({
  default: { capture: vi.fn(), identify: vi.fn() },
}));

vi.mock('@sentry/react', () => ({
  captureException: vi.fn(),
  withScope: vi.fn((fn: (scope: { setTag: () => void }) => void) =>
    fn({ setTag: vi.fn() })
  ),
}));

vi.mock('mapbox-gl', () => {
  class Popup {
    on = vi.fn();
    off = vi.fn();
    remove = vi.fn();
    setLngLat = vi.fn().mockReturnThis();
    setHTML = vi.fn().mockReturnThis();
    addTo = vi.fn().mockReturnThis();
  }
  class Map {
    on = vi.fn();
    off = vi.fn();
    remove = vi.fn();
    addControl = vi.fn();
    getCanvas = () => document.createElement('canvas');
    getCenter = () => ({ lng: 0, lat: 0 });
    getZoom = () => 10;
    fitBounds = vi.fn();
    flyTo = vi.fn();
  }
  return {
    default: {
      Map,
      Popup,
      NavigationControl: class {},
      ScaleControl: class {},
      accessToken: '',
    },
  };
});

vi.mock('@mapbox/mapbox-gl-draw', () => ({
  default: class {
    on = vi.fn();
    getAll = () => ({ type: 'FeatureCollection', features: [] });
  },
}));

vi.mock('@/components/USProjectMap', () => ({
  USProjectMap: () => null,
}));

vi.mock('framer-motion', async () => {
  const React = await import('react');
  return {
    AnimatePresence: ({ children }: { children: React.ReactNode }) => children,
    motion: {
      div: ({ children, ...props }: React.ComponentProps<'div'>) =>
        React.createElement('div', props, children),
    },
  };
});

vi.mock('react-joyride', () => ({
  default: () => null,
}));

Object.defineProperty(window, 'matchMedia', {
  writable: true,
  value: vi.fn().mockImplementation((query: string) => ({
    matches: false,
    media: query,
    onchange: null,
    addListener: vi.fn(),
    removeListener: vi.fn(),
    addEventListener: vi.fn(),
    removeEventListener: vi.fn(),
    dispatchEvent: vi.fn(),
  })),
});

// HomePage redirects
Object.defineProperty(window, 'location', {
  value: { href: '', assign: vi.fn() },
  writable: true,
  configurable: true,
});
