import { useEffect, useRef, useState } from "react";
import mapboxgl from "mapbox-gl/dist/mapbox-gl.js";
import { Input } from "@/components/ui/input";
import { MapPin, Search } from "lucide-react";

interface GeocodeFeature {
  id?: string;
  text?: string;
  place_name?: string;
  place_type?: string[];
  center?: [number, number];
}

interface Props {
  map: mapboxgl.Map | null;
  onLocate?: (lng: number, lat: number) => void;
}

function zoomForPlace(result: GeocodeFeature): number {
  const types = result.place_type ?? [];
  if (types.includes("country")) return 4;
  if (types.includes("region")) return 6;
  if (types.includes("place")) return 10;
  if (types.includes("locality")) return 12;
  if (types.includes("neighborhood")) return 14;
  if (types.includes("address")) return 16;
  return 10;
}

export function CountySearch({ map, onLocate }: Props) {
  const [query, setQuery] = useState("");
  const [results, setResults] = useState<GeocodeFeature[]>([]);
  const [selectedIndex, setSelectedIndex] = useState(-1);
  const [searching, setSearching] = useState(false);
  const boxRef = useRef<HTMLDivElement>(null);
  const abortRef = useRef<AbortController | null>(null);
  const requestIdRef = useRef(0);
  const markerRef = useRef<mapboxgl.Marker | null>(null);

  useEffect(() => {
    if (query.trim().length < 2) {
      setResults([]);
      return;
    }
    const handle = window.setTimeout(async () => {
      abortRef.current?.abort();
      const controller = new AbortController();
      abortRef.current = controller;
      const requestId = ++requestIdRef.current;
      setSearching(true);
      try {
        const token = mapboxgl.accessToken || import.meta.env.VITE_MAPBOX_ACCESS_TOKEN;
        const url =
          `https://api.mapbox.com/geocoding/v5/mapbox.places/${encodeURIComponent(query)}.json` +
          `?access_token=${token}&limit=6&country=us&types=region,district,place,postcode`;
        const response = await fetch(url, { signal: controller.signal });
        if (requestId !== requestIdRef.current) return;
        if (!response.ok) throw new Error("Search failed");
        const data = await response.json();
        setResults(data.features || []);
        setSelectedIndex(-1);
      } catch (error) {
        if (error instanceof DOMException && error.name === "AbortError") return;
        setResults([]);
      } finally {
        if (requestId === requestIdRef.current) setSearching(false);
      }
    }, 250);
    return () => {
      window.clearTimeout(handle);
    };
  }, [query]);

  useEffect(() => {
    const onDocClick = (event: MouseEvent) => {
      if (boxRef.current && !boxRef.current.contains(event.target as Node)) {
        setResults([]);
      }
    };
    document.addEventListener("mousedown", onDocClick);
    return () => document.removeEventListener("mousedown", onDocClick);
  }, []);

  useEffect(() => {
    return () => {
      markerRef.current?.remove();
    };
  }, []);

  const applyResult = (result: GeocodeFeature) => {
    if (!map || !result.center) return;
    const [lng, lat] = result.center;
    markerRef.current?.remove();
    markerRef.current = new mapboxgl.Marker({ color: "#3b82f6" }).setLngLat([lng, lat]).addTo(map);
    map.flyTo({
      center: [lng, lat],
      zoom: zoomForPlace(result),
      essential: true,
      duration: 1600,
    });
    setResults([]);
    setQuery(result.place_name || result.text || "");
    onLocate?.(lng, lat);
  };

  return (
    <div ref={boxRef} className="relative w-80">
      <Search className="pointer-events-none absolute left-2 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
      <Input
        value={query}
        onChange={(e) => setQuery(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === "ArrowDown") {
            e.preventDefault();
            setSelectedIndex((prev) => Math.min(prev + 1, results.length - 1));
          } else if (e.key === "ArrowUp") {
            e.preventDefault();
            setSelectedIndex((prev) => Math.max(prev - 1, 0));
          } else if (e.key === "Enter" && selectedIndex >= 0 && results[selectedIndex]) {
            e.preventDefault();
            applyResult(results[selectedIndex]);
          } else if (e.key === "Escape") {
            setResults([]);
          }
        }}
        placeholder="Search by county, state, or ZIP code..."
        className="h-8 pl-8"
        aria-label="Search by county, state, or ZIP code"
      />
      {(searching || results.length > 0) && query.trim() && (
        <div className="absolute top-full z-50 mt-1 max-h-60 w-full overflow-auto rounded-md border bg-background shadow-lg">
          {searching && results.length === 0 ? (
            <div className="p-3 text-sm text-muted-foreground">Searching...</div>
          ) : (
            results.map((result, index) => (
              <button
                key={result.id ?? `${result.place_name}-${index}`}
                type="button"
                className={`flex w-full items-start gap-2 p-2 text-left text-sm ${
                  index === selectedIndex ? "bg-accent/70" : "hover:bg-accent/50"
                }`}
                onClick={() => applyResult(result)}
                onMouseEnter={() => setSelectedIndex(index)}
              >
                <MapPin className="mt-0.5 h-4 w-4 shrink-0 text-muted-foreground" />
                <div>
                  <div className="font-medium">{result.text}</div>
                  <div className="text-xs text-muted-foreground">{result.place_name}</div>
                </div>
              </button>
            ))
          )}
        </div>
      )}
    </div>
  );
}
