import { getAuthToken } from '@/lib/api';

const GEOSERVER_PATH = '/geoserver/';

/**
 * Same-origin GeoServer base in local dev (mirrors resolveApiBaseUrl for /api).
 * Production on epsa.app keeps the configured absolute URL.
 */
export function resolveGeoserverBaseUrl(): string {
  const configured = (import.meta.env.VITE_GEOSERVER_URL as string | undefined)?.replace(/\/$/, '') ?? '';
  if (!configured) {
    return '/geoserver/epsa';
  }
  if (import.meta.env.DEV && typeof window !== 'undefined') {
    try {
      const parsed = new URL(configured, window.location.origin);
      if (parsed.origin !== window.location.origin) {
        const path = parsed.pathname.replace(/\/$/, '');
        return path || '/geoserver/epsa';
      }
    } catch {
      // relative path — use as configured
    }
  }
  return configured;
}

export const GEOSERVER_BASE_URL = resolveGeoserverBaseUrl();

export function isGeoserverUrl(url: string): boolean {
  return url.includes(GEOSERVER_PATH);
}

/** Backend tile proxies that require the same JWT as /api/v1 (Mapbox vector sources). */
const AUTHENTICATED_MAP_TILE_PATHS = [
  '/geoprocessing/secure-reportall-tiles/',
  '/geoprocessing/secure-zoneomics-tiles/',
  '/hurricane/tiles/',
] as const;

export function isAuthenticatedMapTileUrl(url: string): boolean {
  return (
    isGeoserverUrl(url) ||
    AUTHENTICATED_MAP_TILE_PATHS.some((path) => url.includes(path))
  );
}

function getCachedAuthHeader(): string | undefined {
  const token = localStorage.getItem('token');
  return token ? `Bearer ${token}` : undefined;
}

/** Mapbox transformRequest — sync; uses token cached in localStorage by AuthProvider. */
export function mapTransformRequest(url: string, _resourceType?: string) {
  if (!isAuthenticatedMapTileUrl(url)) {
    return { url };
  }
  const authorization = getCachedAuthHeader();
  if (!authorization) {
    return { url };
  }
  return { url, headers: { Authorization: authorization } };
}

/** @deprecated Use mapTransformRequest — kept for existing imports. */
export const geoserverTransformRequest = mapTransformRequest;

/** Authenticated fetch for GeoServer WFS/WMS (same JWT pattern as apiClient). */
export async function fetchGeoserver(input: string | URL, init?: RequestInit): Promise<Response> {
  const token = await getAuthToken();
  const headers = new Headers(init?.headers);
  headers.set('Authorization', `Bearer ${token}`);
  return fetch(input, { ...init, headers });
}
