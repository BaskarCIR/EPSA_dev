// Custom event name for feature updates
export const FEATURE_UPDATE_EVENT = 'aoi-features-updated';

/**
 * Notifies the application that AOI features have been updated.
 * Call this function whenever features are modified from any tool.
 */
export const notifyFeaturesUpdated = () => {
  const event = new CustomEvent(FEATURE_UPDATE_EVENT);
  window.dispatchEvent(event);
}; 