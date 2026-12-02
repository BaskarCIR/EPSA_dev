import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const storage = new Map<string, string>();

function mockLocalStorage() {
  return {
    getItem: (key: string) => storage.get(key) ?? null,
    setItem: (key: string, value: string) => {
      storage.set(key, value);
    },
    removeItem: (key: string) => {
      storage.delete(key);
    },
    clear: () => {
      storage.clear();
    },
  };
}

describe('GeoServer URL tightening and auth headers', () => {
  beforeEach(() => {
    vi.resetModules();
    vi.unstubAllEnvs();
    storage.clear();
    vi.stubGlobal('localStorage', mockLocalStorage());
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    vi.unstubAllEnvs();
  });

  it('resolveGeoserverBaseUrl uses same-origin path in dev for cross-origin configured URL', async () => {
    vi.stubEnv('DEV', 'true');
    vi.stubEnv('VITE_GEOSERVER_URL', 'https://epsa.app/geoserver/epsa');
    vi.stubGlobal('window', {
      location: { origin: 'http://127.0.0.1:5173' },
    });

    const { resolveGeoserverBaseUrl } = await import('@/lib/geoserver');
    expect(resolveGeoserverBaseUrl()).toBe('/geoserver/epsa');
  });

  it('resolveGeoserverBaseUrl keeps configured URL in production', async () => {
    vi.stubEnv('DEV', '');
    vi.stubEnv('VITE_GEOSERVER_URL', 'https://epsa.app/geoserver/epsa');

    const { resolveGeoserverBaseUrl } = await import('@/lib/geoserver');
    expect(resolveGeoserverBaseUrl()).toBe('https://epsa.app/geoserver/epsa');
  });

  it('isGeoserverUrl detects geoserver paths', async () => {
    const { isGeoserverUrl } = await import('@/lib/geoserver');
    expect(isGeoserverUrl('https://epsa.app/geoserver/epsa/wms')).toBe(true);
    expect(isGeoserverUrl('https://example.com/tiles/1/2/3')).toBe(false);
  });

  it('mapTransformRequest adds Authorization for geoprocessing parcel tiles', async () => {
    globalThis.localStorage.setItem('token', 'cached-jwt');
    const { mapTransformRequest } = await import('@/lib/geoserver');

    const result = mapTransformRequest(
      'https://epsa.app/backend/api/v1/geoprocessing/secure-reportall-tiles/14/4823/6156'
    );
    expect(result.headers?.Authorization).toBe('Bearer cached-jwt');
  });

  it('mapTransformRequest adds Authorization for hurricane tiles', async () => {
    globalThis.localStorage.setItem('token', 'cached-jwt');
    const { mapTransformRequest } = await import('@/lib/geoserver');

    const result = mapTransformRequest('https://epsa.app/backend/api/v1/hurricane/tiles/5/10/20.pbf');
    expect(result.headers?.Authorization).toBe('Bearer cached-jwt');
  });

  it('geoserverTransformRequest adds Authorization when token is cached', async () => {
    globalThis.localStorage.setItem('token', 'cached-jwt');
    const { geoserverTransformRequest } = await import('@/lib/geoserver');

    const result = geoserverTransformRequest('http://127.0.0.1:5173/geoserver/epsa/wms?SERVICE=WMS');
    expect(result.headers?.Authorization).toBe('Bearer cached-jwt');
  });

  it('geoserverTransformRequest leaves non-geoserver URLs unchanged', async () => {
    globalThis.localStorage.setItem('token', 'cached-jwt');
    const { geoserverTransformRequest } = await import('@/lib/geoserver');

    const result = geoserverTransformRequest('https://api.mapbox.com/styles/v1/mapbox/streets-v12');
    expect(result).toEqual({ url: 'https://api.mapbox.com/styles/v1/mapbox/streets-v12' });
  });

  it('fetchGeoserver sends Bearer token from getAuthToken', async () => {
    vi.doMock('@/lib/api', () => ({
      getAuthToken: vi.fn(async () => 'fresh-jwt'),
    }));

    const fetchMock = vi.fn(async () => new Response('ok'));
    vi.stubGlobal('fetch', fetchMock);

    const { fetchGeoserver } = await import('@/lib/geoserver');
    await fetchGeoserver('/geoserver/epsa/wfs?service=WFS');

    expect(fetchMock).toHaveBeenCalledOnce();
    const [, init] = fetchMock.mock.calls[0] as [string, RequestInit];
    expect(new Headers(init?.headers).get('Authorization')).toBe('Bearer fresh-jwt');
  });
});
