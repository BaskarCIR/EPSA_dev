import axios, { AxiosRequestConfig, AxiosResponse, AxiosError } from 'axios';
import { toast } from 'sonner';
import { auth } from '@/lib/firebase';

/** Use same-origin `/api/v1` in local dev so Vite proxies to the backend (avoids CORS OPTIONS preflight). */
const resolveApiBaseUrl = (): string => {
  const configured = import.meta.env.VITE_API_BASE_URL;
  if (!configured) return '/api/v1';
  if (
    import.meta.env.DEV &&
    /^https?:\/\/(127\.0\.0\.1|localhost):8000(\/|$)/i.test(configured)
  ) {
    return '/api/v1';
  }
  return configured;
};

export const API_BASE_URL = resolveApiBaseUrl();

export const getAuthToken = async (): Promise<string> => {
  const user = auth.currentUser;
  if (!user) {
    throw new Error('No authenticated user');
  }
  
  // Use cached token; Firebase SDK auto-refreshes expired/near-expiry tokens
  return user.getIdToken();
};

// Create axios instance with base configuration for your backend API
const apiClient = axios.create({
  baseURL: API_BASE_URL,
  headers: {
    'Content-Type': 'application/json',
  },
});

// Create separate axios instance for 3rd party APIs (no authentication)
const thirdPartyClient = axios.create({
  headers: {
    'Content-Type': 'application/json',
  },
});

// Request interceptor to add authentication token (only for your backend)
apiClient.interceptors.request.use(
  async (config) => {
    try {
      const token = await getAuthToken();
      config.headers.Authorization = `Bearer ${token}`;
      return config;
    } catch (error) {
      console.error('Failed to get auth token:', error);
      // If no authenticated user, redirect to login
      localStorage.removeItem('token');
      window.location.href = '/auth/login';
      return Promise.reject(error);
    }
  },
  (error) => {
    return Promise.reject(error);
  }
);

// Response interceptor to handle token refresh (only for your backend)
apiClient.interceptors.response.use(
  (response) => {
    return response;
  },
  async (error: AxiosError) => {
    const originalRequest = error.config as AxiosRequestConfig & { _retry?: boolean };
    
    if (error.response?.status === 401 && !originalRequest._retry) {
      originalRequest._retry = true;
      
      try {
        console.warn('Token expired, refreshing and retrying...');
        
        // Force refresh token on unauthorized
        const currentUser = auth.currentUser;
        if (!currentUser) {
          throw new Error('No authenticated user');
        }
        const freshToken = await currentUser.getIdToken(true);
        
        // Update localStorage with fresh token
        localStorage.setItem('token', freshToken);
        
        // Update the authorization header and retry the request
        if (originalRequest.headers) {
          originalRequest.headers.Authorization = `Bearer ${freshToken}`;
        }
        if (
          originalRequest.data &&
          typeof originalRequest.data === 'object' &&
          'idToken' in originalRequest.data
        ) {
          originalRequest.data = { ...originalRequest.data, idToken: freshToken };
        }
        
        return apiClient(originalRequest);
      } catch (refreshError) {
        console.error('Token refresh failed:', refreshError);
        localStorage.removeItem('token');
        toast.error('Your session expired. Please sign in again.');
        window.location.href = '/auth/login';
        return Promise.reject(refreshError);
      }
    }
    
    return Promise.reject(error);
  }
);

/** True when the request was aborted or canceled (fetch AbortSignal or axios). */
export function isAbortOrCancelError(error: unknown): boolean {
  if (error instanceof DOMException && error.name === 'AbortError') return true;
  if (axios.isCancel(error)) return true;
  if (axios.isAxiosError(error) && error.code === 'ERR_CANCELED') return true;
  return false;
}

// Enhanced API call helper with automatic token refresh (maintains backward compatibility)
export const makeAuthenticatedRequest = async (
  url: string, 
  options: RequestInit = {}
): Promise<Response> => {
  try {
    // Convert fetch options to axios config
    const axiosConfig: AxiosRequestConfig = {
      method: (options.method as any) || 'GET',
      url: url.startsWith('http') ? url : `${API_BASE_URL}${url}`,
      data: options.body,
      headers: options.headers as Record<string, string>,
      signal: options.signal ?? undefined,
    };

    const response = await apiClient(axiosConfig);
    
    // Convert axios response to fetch-like response for backward compatibility
    const fetchResponse = new Response(JSON.stringify(response.data), {
      status: response.status,
      statusText: response.statusText,
      headers: new Headers(response.headers as Record<string, string>),
    });

    return fetchResponse;
  } catch (error) {
    if (isAbortOrCancelError(error)) {
      throw error;
    }

    console.error('API request failed:', error);
    
    if (axios.isAxiosError(error)) {
      // Convert axios error to fetch-like error for backward compatibility
      const fetchResponse = new Response(
        JSON.stringify(error.response?.data || { error: error.message }), 
        {
          status: error.response?.status || 500,
          statusText: error.response?.statusText || 'Internal Server Error',
          headers: new Headers(error.response?.headers as Record<string, string>),
        }
      );
      return fetchResponse;
    }
    
    throw error;
  }
};

/** Filter keys sent to search-parcels-geojson (strings/numbers; backend coerces) */
export interface ParcelSearchFilters {
  minAcres?: number | string;
  maxAcres?: number | string;
  txEnabled?: boolean | string;
  txBuf?: number | string;
  txMinKv?: number | string;
  txMaxKv?: number | string;
  ssEnabled?: boolean | string;
  ssBuf?: number | string;
  ssMinKv?: number | string;
  ssMaxKv?: number | string;
  hcEnabled?: boolean | string;
  hcBuf?: number | string;
  hcMinKw?: number | string;
  hcMaxKw?: number | string;
}

/**
 * Fetch parcels as GeoJSON FeatureCollection for a given boundary and filters (supports pagination).
 * POST /api/v1/geoprocessing/search-parcels-geojson
 */
export async function searchParcelsGeometry(
  boundary: Record<string, unknown>,
  filters: ParcelSearchFilters = {},
  limit: number = 500,
  offset: number = 0,
  signal?: AbortSignal
): Promise<import('@/types/parcelSearch').ParcelSearchResponseBatch> {
  const response = await makeAuthenticatedRequest('/geoprocessing/search-parcels-geojson', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ boundary, filters, limit, offset }),
    signal,
  });
  if (!response.ok) {
    const err = await response.json().catch(() => ({}));
    throw new Error((err as { error?: string }).error ?? `Parcel search failed (${response.status})`);
  }
  return response.json();
}

export interface ParcelSearchStreamHandlers {
  onBatch: (payload: {
    offset: number;
    features: import('@/types/parcelSearch').ParcelFeature[];
    batch_count: number;
  }) => void;
  onMetadata?: (payload: {
    total_count: number;
    filter_summary?: import('@/types/filterAudit').FilterRunSummary;
  }) => void;
  onAuditStep?: (payload: {
    step: import('@/types/filterAudit').FilterStepResult;
    step_index: number;
    steps_total: number;
    filter_summary?: import('@/types/filterAudit').FilterRunSummary;
  }) => void;
  onAuditComplete?: (filter_summary: import('@/types/filterAudit').FilterRunSummary) => void;
  onStatus?: (payload: Record<string, unknown>) => void;
  onComplete?: (total_count: number) => void;
  onError?: (message: string) => void;
}

/**
 * Start async parcel search job (filter once, stream via SSE).
 * POST /api/v1/geoprocessing/parcel-search/jobs
 */
export async function createParcelSearchJob(
  boundary: Record<string, unknown>,
  filters: ParcelSearchFilters = {},
  state: string = '',
  county: string = '',
  signal?: AbortSignal
): Promise<import('@/types/parcelSearch').ParcelSearchJobCreateResponse> {
  const response = await makeAuthenticatedRequest('/geoprocessing/parcel-search/jobs', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ boundary, filters, state, county }),
    signal,
  });
  if (!response.ok) {
    const err = await response.json().catch(() => ({}));
    throw new Error((err as { detail?: string; error?: string }).detail ?? (err as { error?: string }).error ?? `Parcel search job failed (${response.status})`);
  }
  return response.json();
}

/**
 * Stream parcel search batches over SSE (Bearer auth via fetch).
 * GET /api/v1/geoprocessing/parcel-search/jobs/{jobId}/stream
 */
export async function streamParcelSearchBatches(
  jobId: string,
  handlers: ParcelSearchStreamHandlers,
  signal?: AbortSignal
): Promise<void> {
  const { auth } = await import('@/lib/firebase');
  const token = await auth.currentUser?.getIdToken();
  const base = import.meta.env.VITE_API_BASE_URL || '/api/v1';
  const url = `${base.replace(/\/$/, '')}/geoprocessing/parcel-search/jobs/${encodeURIComponent(jobId)}/stream`;

  const response = await fetch(url, {
    headers: token ? { Authorization: `Bearer ${token}` } : {},
    signal,
  });

  if (!response.ok) {
    const err = await response.json().catch(() => ({}));
    throw new Error((err as { detail?: string }).detail ?? `Parcel search stream failed (${response.status})`);
  }

  const reader = response.body?.getReader();
  if (!reader) {
    throw new Error('Parcel search stream unavailable');
  }

  const decoder = new TextDecoder();
  let buffer = '';

  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    buffer += decoder.decode(value, { stream: true });
    const lines = buffer.split('\n');
    buffer = lines.pop() || '';
    for (const line of lines) {
      if (!line.startsWith('data: ')) continue;
      try {
        const event = JSON.parse(line.slice(6)) as import('@/types/parcelSearch').ParcelSearchStreamEvent;
        switch (event.type) {
          case 'batch':
            handlers.onBatch({
              offset: event.offset,
              features: event.features,
              batch_count: event.batch_count,
            });
            break;
          case 'metadata':
            handlers.onMetadata?.({
              total_count: event.total_count,
              filter_summary: event.filter_summary,
            });
            break;
          case 'filter_audit_step':
            handlers.onAuditStep?.({
              step: event.step,
              step_index: event.step_index,
              steps_total: event.steps_total,
              filter_summary: event.filter_summary,
            });
            break;
          case 'filter_audit_complete':
            handlers.onAuditComplete?.(event.filter_summary);
            break;
          case 'status':
            handlers.onStatus?.(event as Record<string, unknown>);
            break;
          case 'complete':
            handlers.onComplete?.(event.total_count);
            return;
          case 'error':
            handlers.onError?.(event.message);
            throw new Error(event.message);
          default:
            break;
        }
      } catch (parseErr) {
        if (parseErr instanceof Error && parseErr.message && handlers.onError) {
          throw parseErr;
        }
      }
    }
  }
}

// API methods for your backend (with authentication)
export const api = {
  get: <T = any>(url: string, config?: AxiosRequestConfig): Promise<AxiosResponse<T>> => {
    return apiClient.get(url, config);
  },
  
  post: <T = any>(url: string, data?: any, config?: AxiosRequestConfig): Promise<AxiosResponse<T>> => {
    return apiClient.post(url, data, config);
  },
  
  put: <T = any>(url: string, data?: any, config?: AxiosRequestConfig): Promise<AxiosResponse<T>> => {
    return apiClient.put(url, data, config);
  },
  
  delete: <T = any>(url: string, config?: AxiosRequestConfig): Promise<AxiosResponse<T>> => {
    return apiClient.delete(url, config);
  },
  
  patch: <T = any>(url: string, data?: any, config?: AxiosRequestConfig): Promise<AxiosResponse<T>> => {
    return apiClient.patch(url, data, config);
  },
};

// API methods for 3rd party APIs (no authentication)
export const thirdPartyApi = {
  get: <T = any>(url: string, config?: AxiosRequestConfig): Promise<AxiosResponse<T>> => {
    return thirdPartyClient.get(url, config);
  },
  
  post: <T = any>(url: string, data?: any, config?: AxiosRequestConfig): Promise<AxiosResponse<T>> => {
    return thirdPartyClient.post(url, data, config);
  },
  
  put: <T = any>(url: string, data?: any, config?: AxiosRequestConfig): Promise<AxiosResponse<T>> => {
    return thirdPartyClient.put(url, data, config);
  },
  
  delete: <T = any>(url: string, config?: AxiosRequestConfig): Promise<AxiosResponse<T>> => {
    return thirdPartyClient.delete(url, config);
  },
  
  patch: <T = any>(url: string, data?: any, config?: AxiosRequestConfig): Promise<AxiosResponse<T>> => {
    return thirdPartyClient.patch(url, data, config);
  },
};

// Utility function for 3rd party APIs with API keys
export const createApiKeyClient = (apiKey: string, keyHeader: string = 'X-API-Key') => {
  const client = axios.create({
    headers: {
      'Content-Type': 'application/json',
      [keyHeader]: apiKey,
    },
  });

  return {
    get: <T = any>(url: string, config?: AxiosRequestConfig): Promise<AxiosResponse<T>> => {
      return client.get(url, config);
    },
    
    post: <T = any>(url: string, data?: any, config?: AxiosRequestConfig): Promise<AxiosResponse<T>> => {
      return client.post(url, data, config);
    },
    
    put: <T = any>(url: string, data?: any, config?: AxiosRequestConfig): Promise<AxiosResponse<T>> => {
      return client.put(url, data, config);
    },
    
    delete: <T = any>(url: string, config?: AxiosRequestConfig): Promise<AxiosResponse<T>> => {
      return client.delete(url, config);
    },
    
    patch: <T = any>(url: string, data?: any, config?: AxiosRequestConfig): Promise<AxiosResponse<T>> => {
      return client.patch(url, data, config);
    },
  };
};

// Utility function for 3rd party APIs with Bearer token
export const createBearerTokenClient = (token: string) => {
  const client = axios.create({
    headers: {
      'Content-Type': 'application/json',
      'Authorization': `Bearer ${token}`,
    },
  });

  return {
    get: <T = any>(url: string, config?: AxiosRequestConfig): Promise<AxiosResponse<T>> => {
      return client.get(url, config);
    },
    
    post: <T = any>(url: string, data?: any, config?: AxiosRequestConfig): Promise<AxiosResponse<T>> => {
      return client.post(url, data, config);
    },
    
    put: <T = any>(url: string, data?: any, config?: AxiosRequestConfig): Promise<AxiosResponse<T>> => {
      return client.put(url, data, config);
    },
    
    delete: <T = any>(url: string, config?: AxiosRequestConfig): Promise<AxiosResponse<T>> => {
      return client.delete(url, config);
    },
    
    patch: <T = any>(url: string, data?: any, config?: AxiosRequestConfig): Promise<AxiosResponse<T>> => {
      return client.patch(url, data, config);
    },
  };
};

// Export the axios instances for direct use if needed
export { apiClient, thirdPartyClient }; 