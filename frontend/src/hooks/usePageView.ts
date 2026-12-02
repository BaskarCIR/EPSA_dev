import { useEffect, useRef } from 'react';
import { useLocation } from 'react-router-dom';
import { analytics } from '@/lib/firebase';
import { logEvent } from 'firebase/analytics';
import { analyticsService } from '@/services/analytics';
import { isOnlyMapParamsChange } from '@/utils/analyticsUtils';

export function usePageView() {
  const location = useLocation();
  const prevLocationRef = useRef<string>('');

  useEffect(() => {
    const pagePath = location.pathname + location.search;
    const pageTitle = document.title;
    const fullUrl = window.location.href;
    
    // Check if this is just a map parameter change
    const isMapOnlyChange = prevLocationRef.current && 
      isOnlyMapParamsChange(prevLocationRef.current, fullUrl);
    
    // Track in Firebase Analytics (always track for Firebase)
    if (analytics) {
      logEvent(analytics, 'page_view', {
        page_path: pagePath,
        page_title: pageTitle,
      });
    }

    // Only track in PostHog if it's not just a map parameter change
    // This prevents excessive pageview events when user pans/zooms the map
    if (!isMapOnlyChange) {
      analyticsService.trackPageView(pagePath);
    }
    
    // Update previous location
    prevLocationRef.current = fullUrl;
  }, [location]);
}

export default usePageView;

