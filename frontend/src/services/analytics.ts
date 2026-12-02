import { analytics } from '../lib/firebase';
import { logEvent, setUserProperties, setUserId } from 'firebase/analytics';
import { getPostHog } from '../lib/posthog';
import { projectComponents, type ProjectTypeFields } from '../constants/projectTypes';

// Event names for analytics tracking
const EVENT_NAMES = {
  LOGIN: 'login',
  LOGOUT: 'logout',
  SESSION_START: 'session_start',
  SESSION_END: 'session_end',
  REPORT_GENERATED: 'report_generated',
  MAP_INTERACTION: 'map_interaction',
  LAYER_TOGGLE: 'layer_toggle',
  SEARCH_PERFORMED: 'search_performed',
  BOOKMARK_CREATED: 'bookmark_created',
  PROJECT_CREATED: 'project_created',
  PROJECT_UPDATED: 'project_updated',
  PDF_DOWNLOADED: 'pdf_downloaded',
  ERROR_OCCURRED: 'error_occurred'
} as const;

export interface AnalyticsEventParams {
  [key: string]: any;
}

/** A project's type: the primary type alone, or the project's type fields (hybrids). */
export type AnalyticsProjectType = string | ProjectTypeFields;

/**
 * `project_type` (primary type) plus, for hybrid projects, `project_components`
 * as a comma-separated string ("solar,bess") so GA keeps it as a scalar param.
 */
export const projectTypeParams = (project: AnalyticsProjectType) => {
  const fields = typeof project === 'string' ? { projectType: project } : project;
  const components = projectComponents(fields);
  return {
    project_type: fields.projectType,
    ...(components.length > 0 && { project_components: components.join(',') }),
  };
};

class AnalyticsService {
  /**
   * Track a user event (sends to both Firebase Analytics and PostHog)
   */
  trackEvent(eventName: string, params?: AnalyticsEventParams) {
    try {
      // Track in Firebase Analytics
      if (analytics) {
        logEvent(analytics, eventName, params);
      }
    } catch (error) {
      console.error('Failed to track event in Firebase Analytics:', error);
    }

    try {
      // Track in PostHog
      const posthog = getPostHog();
      if (posthog) {
        posthog.capture(eventName, params);
        // Debug logging in development
        if (import.meta.env.MODE === 'development') {
          console.log('[PostHog] ✅ Event tracked:', eventName, params);
        }
      } else {
        // Log warning if PostHog not initialized (important for debugging)
        console.warn('[PostHog] ⚠️ Not initialized, event not tracked:', eventName, {
          hasPostHog: !!posthog,
          windowPostHog: typeof window !== 'undefined' ? !!(window as any).posthog : false
        });
      }
    } catch (error) {
      console.error('[PostHog] ❌ Failed to track event:', error, {
        eventName,
        params
      });
    }
  }

  /**
   * Set user properties for better segmentation (sends to both Firebase Analytics and PostHog)
   * Note: For PostHog, properties are set via $set event if user is not identified yet
   */
  setUserProperties(properties: { [key: string]: any }) {
    try {
      // Set in Firebase Analytics
      if (analytics) {
        setUserProperties(analytics, properties);
      }
    } catch (error) {
      console.error('Failed to set user properties in Firebase Analytics:', error);
    }

    try {
      // Set in PostHog
      const posthog = getPostHog();
      if (posthog) {
        // Use $set event to set properties without requiring identify first
        // This avoids the warning about missing user ID
        posthog.capture('$set', properties);
      }
    } catch (error) {
      console.error('Failed to set user properties in PostHog:', error);
    }
  }

  /**
   * Set user identifier for analytics (sends to both Firebase Analytics and PostHog)
   * @param userId - Firebase user ID (used for Firebase Analytics)
   * @param userProperties - User properties including email
   */
  setUser(userId: string, userProperties?: AnalyticsEventParams) {
    try {
      // Set in Firebase Analytics
      if (analytics) {
        setUserId(analytics, userId);
        // Avoid PII; only set non-PII properties as needed
        this.setUserProperties({ user_id: userId, ...userProperties });
      }
    } catch (error) {
      console.error('Failed to set user identifier in Firebase Analytics:', error);
    }

    try {
      // Set in PostHog - use email as primary identifier if available
      const posthog = getPostHog();
      if (posthog) {
        // Use email as primary identifier, fallback to userId if email not available
        const email = userProperties?.email_id || userProperties?.email;
        const distinctId = email || userId;
        
        // Prepare properties without email_id or user_id, just the properties
        const posthogProperties: any = { ...userProperties };
        
        // Remove email_id if it exists (we'll use email as the identifier)
        if (posthogProperties.email_id) {
          delete posthogProperties.email_id;
        }
        
        // Set email property if we have it
        if (email) {
          posthogProperties.email = email;
        }
        
        // Identify user with email as primary identifier
        posthog.identify(distinctId, posthogProperties);
      }
    } catch (error) {
      console.error('Failed to set user identifier in PostHog:', error);
    }
  }

  /**
   * Clear user identifier when logging out (clears in both Firebase Analytics and PostHog)
   */
  clearUser() {
    try {
      // Clear in Firebase Analytics
      if (analytics) {
        setUserId(analytics, null);
        // No need to clear properties explicitly; avoid sending nulls
      }
    } catch (error) {
      console.error('Failed to clear user identifier in Firebase Analytics:', error);
    }

    try {
      // Reset in PostHog
      const posthog = getPostHog();
      if (posthog) {
        posthog.reset();
      }
    } catch (error) {
      console.error('Failed to clear user identifier in PostHog:', error);
    }
  }

  /**
   * Track page view (PostHog specific - Firebase handles this automatically)
   */
  trackPageView(path?: string) {
    try {
      const posthog = getPostHog();
      if (posthog) {
        posthog.capture('$pageview', {
          $current_url: path || window.location.href,
        });
      }
    } catch (error) {
      console.error('Failed to track page view in PostHog:', error);
    }
  }

  // Convenience methods for common events
  trackLogin(method: string) {
    this.trackEvent(EVENT_NAMES.LOGIN, { method });
  }

  trackLogout() {
    this.trackEvent(EVENT_NAMES.LOGOUT);
  }

  trackReportGenerated(reportId: string, reportType: string, additionalParams?: AnalyticsEventParams) {
    this.trackEvent(EVENT_NAMES.REPORT_GENERATED, { reportId, reportType, ...additionalParams });
  }

  trackMapInteraction(action: string, layerName?: string, additionalParams?: AnalyticsEventParams) {
    this.trackEvent(EVENT_NAMES.MAP_INTERACTION, { action, layerName, ...additionalParams });
  }

  trackLayerToggle(layerName: string, enabled: boolean) {
    this.trackEvent(EVENT_NAMES.LAYER_TOGGLE, { layerName, enabled });
  }

  trackSearch(query: string, resultCount: number) {
    this.trackEvent(EVENT_NAMES.SEARCH_PERFORMED, { query, resultCount });
  }

  trackBookmarkCreated(name: string) {
    this.trackEvent(EVENT_NAMES.BOOKMARK_CREATED, { name });
  }

  trackProjectCreated(projectId: string, project: AnalyticsProjectType) {
    const { project_type: projectType, project_components: projectComponents } = projectTypeParams(project);
    this.trackEvent(EVENT_NAMES.PROJECT_CREATED, { projectId, projectType, ...(projectComponents && { projectComponents }) });
  }

  trackProjectUpdated(projectId: string, updateType: string, additionalParams?: AnalyticsEventParams) {
    this.trackEvent(EVENT_NAMES.PROJECT_UPDATED, { projectId, updateType, ...additionalParams });
  }

  trackPdfDownload(reportId: string, additionalParams?: AnalyticsEventParams) {
    this.trackEvent(EVENT_NAMES.PDF_DOWNLOADED, { reportId, ...additionalParams });
  }

  trackError(errorCode: string, errorMessage: string, additionalParams?: AnalyticsEventParams) {
    this.trackEvent(EVENT_NAMES.ERROR_OCCURRED, { errorCode, errorMessage, ...additionalParams });
  }

  /**
   * Track session start with user context
   */
  trackSessionStart(_: AnalyticsEventParams = {}) {
    // Do not manually log GA's built-in session_start to avoid conflicts
  }

  /**
   * Track session end with duration
   */
  trackSessionEnd(sessionDurationSeconds: number, additionalParams?: AnalyticsEventParams) {
    // Optionally keep a custom event name to avoid confusion with GA's sessioning
    this.trackEvent('app_session_end', {
      session_duration_seconds: sessionDurationSeconds,
      ...additionalParams,
    });
  }

  // ========== PROJECT FUNNEL TRACKING ==========

  /**
   * Track project creation (Funnel Step 1.1)
   * @param projectId - Project ID
   * @param project - Project type (solar, bess, datacenter) or the project's type fields
   * @param emailID - User email ID
   * @param projectName - Project name
   */
  trackProjectCreatedFunnel(projectId: string, project: AnalyticsProjectType, emailID: string, projectName?: string) {
    console.log('[PostHog] Tracking project_created_funnel:', {
      project_id: projectId,
      ...projectTypeParams(project),
      email_id: emailID,
      project_name: projectName
    });
    
    this.trackEvent('project_created_funnel', {
      project_id: projectId,
      ...projectTypeParams(project),
      email_id: emailID,
      email: emailID, // Also set as email for PostHog standard property
      project_name: projectName,
      funnel_step: '1.1_project_created',
    });
  }

  /**
   * Track AOI added to project (Funnel Step 1.2)
   * @param projectId - Project ID
   * @param project - Project type or the project's type fields
   * @param emailID - User email ID
   * @param acreage - Total acreage of AOI
   * @param aoiCount - Number of AOI features added
   */
  trackAOIAddedFunnel(projectId: string, project: AnalyticsProjectType, emailID: string, acreage: number, aoiCount: number = 1) {
    this.trackEvent('aoi_added_funnel', {
      project_id: projectId,
      ...projectTypeParams(project),
      email_id: emailID,
      acreage: acreage,
      aoi_count: aoiCount,
      funnel_step: '1.2_aoi_added',
    });
  }

  /**
   * Track constraint map generation (Funnel Step 1.3)
   * @param projectId - Project ID
   * @param project - Project type or the project's type fields
   * @param emailID - User email ID
   * @param buildableArea - Buildable area in acres
   * @param totalArea - Total boundary area in acres
   * @param buildablePercentage - Percentage of buildable area
   */
  trackConstraintMapGeneratedFunnel(
    projectId: string,
    project: AnalyticsProjectType,
    emailID: string,
    buildableArea: number,
    totalArea: number,
    buildablePercentage?: number
  ) {
    const calculatedPercentage = buildablePercentage ?? (totalArea > 0 ? (buildableArea / totalArea) * 100 : 0);
    
    this.trackEvent('constraint_map_generated_funnel', {
      project_id: projectId,
      ...projectTypeParams(project),
      email_id: emailID,
      buildable_area_acres: buildableArea,
      total_area_acres: totalArea,
      buildable_percentage: calculatedPercentage,
      funnel_step: '1.3_constraint_map_generated',
    });
  }

  /**
   * Track report generation (Funnel Step 1.4)
   * @param projectId - Project ID
   * @param project - Project type or the project's type fields
   * @param emailID - User email ID
   * @param format - Report format (pdf, docx)
   * @param sectionsCount - Number of sections included
   */
  trackReportGeneratedFunnel(
    projectId: string,
    project: AnalyticsProjectType,
    emailID: string,
    format: string,
    sectionsCount?: number
  ) {
    this.trackEvent('report_generated_funnel', {
      project_id: projectId,
      ...projectTypeParams(project),
      email_id: emailID,
      format_type: format,
      sections_count: sectionsCount,
      funnel_step: '1.4_report_generated',
    });
  }

  /**
   * Track report download (Funnel Step 1.5)
   * @param projectId - Project ID
   * @param project - Project type or the project's type fields
   * @param emailID - User email ID
   * @param formatType - Download format (pdf, docx)
   */
  trackReportDownloadedFunnel(projectId: string, project: AnalyticsProjectType, emailID: string, formatType: string) {
    this.trackEvent('report_downloaded_funnel', {
      project_id: projectId,
      ...projectTypeParams(project),
      email_id: emailID,
      format_type: formatType,
      funnel_step: '1.5_report_downloaded',
    });
  }

  // ========== USER ACTIVITY TRACKING ==========

  /**
   * Track active session with time spent
   * @param emailID - User email ID
   * @param sessionDurationSeconds - Session duration in seconds
   * @param pageViews - Number of page views in session
   */
  trackActiveSession(emailID: string, sessionDurationSeconds: number, pageViews?: number) {
    this.trackEvent('active_session', {
      email_id: emailID,
      session_duration_seconds: sessionDurationSeconds,
      session_duration_minutes: Math.round(sessionDurationSeconds / 60 * 100) / 100,
      page_views: pageViews,
    });
  }

  /**
   * Track GIS map layer usage
   * @param layerName - Name of the layer
   * @param enabled - Whether layer was enabled (true) or disabled (false)
   * @param projectId - Project ID if used within a project context (optional)
   * @param emailID - User email ID
   */
  trackLayerUsage(layerName: string, enabled: boolean, emailID: string, projectId?: string) {
    this.trackEvent('layer_usage', {
      layer_name: layerName,
      layer_enabled: enabled,
      email_id: emailID,
      project_id: projectId || null,
      has_project_context: !!projectId,
    });
  }
}

export const analyticsService = new AnalyticsService();