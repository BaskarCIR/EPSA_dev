import { useEffect, useRef } from 'react';
import { useLocation } from 'react-router-dom';
import { analyticsService } from '@/services/analytics';
import { isOnlyMapParamsChange } from '@/utils/analyticsUtils';

/**
 * Component that tracks page views for PostHog when route changes
 * This should be used inside RouterProvider
 * Filters out pageviews when only map parameters (lat/lng/zoom) change
 */
export function PostHogPageView() {
  const location = useLocation();
  const prevLocationRef = useRef<string>('');

  useEffect(() => {
    const fullUrl = window.location.href;
    const pagePath = location.pathname + location.search;
    
    // Check if this is just a map parameter change
    const isMapOnlyChange = prevLocationRef.current && 
      isOnlyMapParamsChange(prevLocationRef.current, fullUrl);
    
    // Only track in PostHog if it's not just a map parameter change
    // This prevents excessive pageview events when user pans/zooms the map
    if (!isMapOnlyChange) {
      analyticsService.trackPageView(pagePath);
    }
    
    // Update previous location
    prevLocationRef.current = fullUrl;
  }, [location]);

  return null;
}

