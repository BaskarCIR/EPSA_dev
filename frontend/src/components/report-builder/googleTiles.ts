
/**
 * Google satellite imagery through the Google Map Tiles API (2D tiles).
 *
 * This is Google's supported way to show its imagery on a non-Google map:
 * create a session, then request tiles with it. Google requires its
 * attribution on the map; the on-screen control shows it and captured map
 * pictures have it drawn in (see captureMapImage).
 * Docs: https://developers.google.com/maps/documentation/tile/2d-tiles-overview
 */

const API = "https://tile.googleapis.com";
const SESSION_KEY = "epsa.reportBuilder.googleTilesSession.v2";
// Sessions last about two weeks; renew well before that.
const SESSION_MAX_AGE_MS = 7 * 24 * 60 * 60 * 1000;

interface StoredSession {
  session: string;
  createdAt: number;
}

function apiKey(): string | null {
  return (import.meta.env.VITE_GOOGLE_MAPS_API_KEY as string | undefined) || null;
}

export type GoogleMapKind = "satellite" | "hybrid";

const pending = new Map<GoogleMapKind, Promise<string>>();

async function createSession(key: string, kind: GoogleMapKind): Promise<string> {
  const response = await fetch(`${API}/v1/createSession?key=${encodeURIComponent(key)}`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    // 2x tiles stay sharp on high-density screens and in captured map pictures.
    body: JSON.stringify({
      mapType: "satellite",
      language: "en-US",
      region: "US",
      scale: "scaleFactor2x",
      highDpi: true,
      // Hybrid: Google's place names, roads and borders over the imagery.
      ...(kind === "hybrid" ? { layerTypes: ["layerRoadmap"] } : {}),
    }),
  });
  if (!response.ok) {
    let detail = "";
    try {
      detail = ((await response.json()) as { error?: { message?: string } }).error?.message ?? "";
    } catch {
      /* not JSON */
    }
    throw new Error(`Google Map Tiles session failed (${response.status})${detail ? `: ${detail}` : ""}`);
  }
  const body = (await response.json()) as { session?: string };
  if (!body.session) throw new Error("Google Map Tiles did not return a session");
  return body.session;
}

/** A Map Tiles session token, reused across pages and reloads while it is fresh. */
export function googleSession(kind: GoogleMapKind = "satellite"): Promise<string> {
  const key = apiKey();
  if (!key) return Promise.reject(new Error("VITE_GOOGLE_MAPS_API_KEY is not set"));
  const storageKey = `${SESSION_KEY}.${kind}`;
  try {
    const stored = JSON.parse(sessionStorage.getItem(storageKey) ?? "null") as StoredSession | null;
    if (stored?.session && Date.now() - stored.createdAt < SESSION_MAX_AGE_MS) return Promise.resolve(stored.session);
  } catch {
    /* storage blocked: just create one */
  }
  let request = pending.get(kind);
  if (!request) {
    request = createSession(key, kind)
      .then((session) => {
        try {
          sessionStorage.setItem(storageKey, JSON.stringify({ session, createdAt: Date.now() }));
        } catch {
          /* ignore */
        }
        return session;
      })
      .finally(() => pending.delete(kind));
    pending.set(kind, request);
  }
  return request;
}

export const GOOGLE_ATTRIBUTION = "Imagery ©Google";

/** Mapbox style with Google satellite tiles (with labels for "hybrid") as the only layer. */
export async function googleSatelliteStyle(kind: GoogleMapKind = "satellite"): Promise<mapboxgl.Style> {
  const session = await googleSession(kind);
  const key = apiKey()!;
  return {
    version: 8,
    // Fonts for labels drawn by our own layers (e.g. parcel IDs).
    glyphs: "mapbox://fonts/mapbox/{fontstack}/{range}.pbf",
    sources: {
      "google-satellite": {
        type: "raster",
        tiles: [`${API}/v1/2dtiles/{z}/{x}/{y}?session=${encodeURIComponent(session)}&key=${encodeURIComponent(key)}`],
        tileSize: 256,
        maxzoom: 22,
        attribution: GOOGLE_ATTRIBUTION,
      },
    },
    layers: [{ id: "google-satellite", type: "raster", source: "google-satellite" }],
  } as mapboxgl.Style;
}

/** Copyright text Google requires for the area shown (e.g. "Imagery ©2026 Airbus, Maxar Technologies"). */
export async function googleCopyright(bounds: mapboxgl.LngLatBounds, zoom: number): Promise<string> {
  try {
    const session = await googleSession();
    const params = new URLSearchParams({
      session,
      key: apiKey()!,
      zoom: String(Math.max(0, Math.min(22, Math.round(zoom)))),
      north: bounds.getNorth().toFixed(6),
      south: bounds.getSouth().toFixed(6),
      east: bounds.getEast().toFixed(6),
      west: bounds.getWest().toFixed(6),
    });
    const response = await fetch(`${API}/tile/v1/viewport?${params.toString()}`);
    if (!response.ok) return GOOGLE_ATTRIBUTION;
    const body = (await response.json()) as { copyright?: string };
    return body.copyright ? `Google · ${body.copyright}` : GOOGLE_ATTRIBUTION;
  } catch {
    return GOOGLE_ATTRIBUTION;
  }
}
