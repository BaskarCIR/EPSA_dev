import { useState, useEffect, useCallback, useRef } from "react";
import { isAbortOrCancelError, makeAuthenticatedRequest } from "@/lib/api";
import type { FilterAvailability } from "@/types/filterAudit";

interface UseFilterAvailabilityOptions {
  state: string;
  county: string;
  enabled?: boolean;
}

interface UseFilterAvailabilityReturn {
  availability: FilterAvailability | null;
  isLoading: boolean;
  error: Error | null;
  refetch: () => Promise<void>;
}

// Simple in-memory cache with TTL
const availabilityCache = new Map<string, { data: FilterAvailability; timestamp: number }>();
const CACHE_TTL_MS = 60 * 60 * 1000; // 1 hour

function getCacheKey(state: string, county: string): string {
  return `${state.toUpperCase()}-${county.toLowerCase()}`;
}

/**
 * Hook to fetch filter availability for a given state/county.
 * 
 * Returns which filters are available (have data) for the selected county.
 * Results are cached for 1 hour to avoid repeated API calls.
 */
export function useFilterAvailability({
  state,
  county,
  enabled = true,
}: UseFilterAvailabilityOptions): UseFilterAvailabilityReturn {
  const [availability, setAvailability] = useState<FilterAvailability | null>(null);
  const [isLoading, setIsLoading] = useState(false);
  const [error, setError] = useState<Error | null>(null);
  const abortControllerRef = useRef<AbortController | null>(null);

  const fetchAvailability = useCallback(async () => {
    if (!state || !county || !enabled) {
      setAvailability(null);
      return;
    }

    const cacheKey = getCacheKey(state, county);
    
    // Check cache first
    const cached = availabilityCache.get(cacheKey);
    if (cached && Date.now() - cached.timestamp < CACHE_TTL_MS) {
      setAvailability(cached.data);
      return;
    }

    // Abort any in-flight request
    if (abortControllerRef.current) {
      abortControllerRef.current.abort();
    }
    abortControllerRef.current = new AbortController();

    setIsLoading(true);
    setError(null);

    try {
      const response = await makeAuthenticatedRequest(
        `/geoprocessing/filter-availability?state=${encodeURIComponent(state)}&county=${encodeURIComponent(county)}`,
        { signal: abortControllerRef.current.signal }
      );

      if (!response.ok) {
        throw new Error(`Failed to fetch filter availability: ${response.status}`);
      }

      const data: FilterAvailability = await response.json();
      
      // Cache the result
      availabilityCache.set(cacheKey, { data, timestamp: Date.now() });
      
      setAvailability(data);
    } catch (err) {
      if (isAbortOrCancelError(err)) {
        return;
      }
      console.error("Error fetching filter availability:", err);
      setError(err instanceof Error ? err : new Error("Unknown error"));
      setAvailability(null);
    } finally {
      setIsLoading(false);
    }
  }, [state, county, enabled]);

  // Fetch when state/county changes
  useEffect(() => {
    fetchAvailability();
    
    return () => {
      if (abortControllerRef.current) {
        abortControllerRef.current.abort();
      }
    };
  }, [fetchAvailability]);

  return {
    availability,
    isLoading,
    error,
    refetch: fetchAvailability,
  };
}

/**
 * Clear the availability cache (useful for testing or forced refresh)
 */
export function clearAvailabilityCache(): void {
  availabilityCache.clear();
}
