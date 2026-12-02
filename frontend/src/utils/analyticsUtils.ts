/**
 * Analytics utility functions
 */

/**
 * Check if URL only differs by map parameters (lat, lng, zoom)
 * Returns true if only map params changed, false otherwise
 * 
 * This is used to filter out excessive pageview events when users
 * pan/zoom the map, which updates the URL with new coordinates.
 */
export function isOnlyMapParamsChange(prevUrl: string, currentUrl: string): boolean {
  try {
    const prevUrlObj = new URL(prevUrl, window.location.origin);
    const currentUrlObj = new URL(currentUrl, window.location.origin);
    
    // If pathname changed, it's not just map params
    if (prevUrlObj.pathname !== currentUrlObj.pathname) {
      return false;
    }
    
    // Get all query parameters
    const prevParams = new URLSearchParams(prevUrlObj.search);
    const currentParams = new URLSearchParams(currentUrlObj.search);
    
    // Map parameters to ignore (these change frequently during map navigation)
    const mapParams = ['lat', 'lng', 'zoom'];
    
    // Check if all non-map params are the same
    const allParams = new Set([...prevParams.keys(), ...currentParams.keys()]);
    
    for (const param of allParams) {
      if (!mapParams.includes(param)) {
        if (prevParams.get(param) !== currentParams.get(param)) {
          return false; // A non-map parameter changed
        }
      }
    }
    
    // If we get here, only map params (or nothing) changed
    return true;
  } catch (error) {
    // If URL parsing fails, track the pageview to be safe
    return false;
  }
}

