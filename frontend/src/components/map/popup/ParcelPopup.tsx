import { GISFeature } from '../GISLayerManager';
import { BasePopup, GroupedProperties } from '../BasePopup';
import { removeEmptyGroups } from '../popupUtils';
import { addAOIFeature, createAOIMapLayers } from '../../../utils/fileUploadHandler';
import { toast } from 'sonner';
import type { Map as MapboxMap } from 'mapbox-gl';

export const resolveParcelDisplayId = (
  properties: Record<string, any>,
  featureId?: string | number
): string | number | undefined =>
  properties.parcel_id ?? properties.objectid ?? featureId;

/**
 * A gated value: the label stays crisp so the user can see what is on offer,
 * the value is blurred. The filler is deliberately not a plausible value - a
 * reader who unblurs it in devtools finds a label, not fabricated data.
 */
const blurredValue = (filler: string): string =>
  `<span style="display:inline-block; filter:blur(4.5px); user-select:none;` +
  ` pointer-events:none; color:rgba(226,232,240,0.8);">${filler}</span>`;

const unlockCard = (): string => `<div style="margin:6px 0 2px 0; padding:12px; border-radius:10px; background:linear-gradient(135deg,#0c4a6e 0%,#075985 100%); border:1px solid rgba(56,189,248,0.35);">
    <p style="margin:0 0 4px 0; font-size:13px; font-weight:600; color:#7dd3fc;">
      View all parcel info
    </p>
    <p style="margin:0; font-size:12px; color:#bae6fd; line-height:1.5;">
      Explorer unlocks the owner on every parcel and lets you add it to a project
      for acreage, market value, flood zones and ownership details.
    </p>
  </div>`;

export const processParcelProperties = (
  properties: Record<string, any>,
  locked = false
): GroupedProperties => {
  // Display tile-available data + CTA for full details
  // Tile fields: parcel_id, owner (paid), county_name, state_abbr, muni_name (free)
  // Filtered search fields: objectid, owner_name, acres, hosting_capacity_kw
  // Full parcel details are fetched when generating a report
  const groups: GroupedProperties = {
    'Parcel Info': {},
    'Location': {},
    '': {}  // Empty group name for the CTA message
  };
  
  const displayId = resolveParcelDisplayId(properties);
  if (displayId !== undefined && displayId !== null && displayId !== '') {
    groups['Parcel Info'][properties.parcel_id ? 'APN/PIN' : 'Object ID'] = String(displayId);
  }
  const owner = properties.owner ?? properties.owner_name;
  if (owner) {
    groups['Parcel Info']['Owner'] = owner;
  }
  
  // Location - free fields from tile
  if (properties.muni_name) {
    groups['Location']['Municipality'] = properties.muni_name;
  }
  if (properties.county_name) {
    groups['Location']['County'] = properties.county_name;
  }
  if (properties.state_abbr) {
    groups['Location']['State'] = properties.state_abbr;
  }
  
  if (locked) {
    // Acreage is the one figure worth seeing before buying, so it stays readable.
    // The parcel id and the owner are what Explorer sells: their labels show so
    // the offer is legible, their values are blurred, and the real values are
    // never written into the markup.
    // Acreage only when the feature actually reports it. It cannot be derived
    // from the clicked shape: the parcels layer is ReportAll vector tiles, whose
    // geometry is simplified per zoom and clipped at tile edges, so one parcel
    // measured 3.07 acres at one zoom and 3.40 at another. A correct figure
    // needs the ReportAll lookup, which is the thing being gated.
    const teaser: Record<string, string> = {};
    if (properties.acres !== undefined && properties.acres !== null && properties.acres !== '') {
      teaser['Acres'] = String(properties.acres);
    }

    // Rebuilt in display order: what is free, the pitch, then what is behind it.
    return removeEmptyGroups({
      'Parcel Info': teaser,
      '': { '': unlockCard() },
      'With Explorer': {
        'Parcel ID': blurredValue('Parcel ID withheld'),
        Owner: blurredValue('Owner name withheld'),
      },
      Location: groups['Location'],
    });
  }

  // Add CTA message encouraging report generation for full details
  groups[''][''] = `<div style="margin-top: 8px; padding: 12px; background: linear-gradient(135deg, #1a365d 0%, #2d4a6f 100%); border-radius: 8px; border-left: 3px solid #4299e1;">
    <p style="margin: 0 0 8px 0; font-size: 13px; color: #e2e8f0; line-height: 1.4;">
      <strong style="color: #90cdf4;">Want more details?</strong>
    </p>
    <p style="margin: 0; font-size: 12px; color: #cbd5e0; line-height: 1.5;">
      Add this parcel to your project and generate a report to view acreage, market value, flood zones, ownership details, and more.
    </p>
  </div>`;

  return removeEmptyGroups(groups);
};

interface ParcelPopupProps {
  feature: GISFeature;
  lngLat: mapboxgl.LngLat;
  map: mapboxgl.Map;
  /** Basic org without Explorer: no APN, no owner, no adding to a project. */
  locked?: boolean;
  /** Where the Get Explorer button goes. Required whenever `locked` is set. */
  onUnlock?: () => void;
}

export class ParcelPopup extends BasePopup {
  private isLoading: boolean = false;

  constructor({ feature, lngLat, map, locked = false, onUnlock }: ParcelPopupProps) {
    const displayId = resolveParcelDisplayId(feature.properties ?? {}, feature.id);
    super({
      feature,
      lngLat,
      map,
      // The title carries the APN, so it cannot stay as-is when that is withheld.
      title: locked ? 'Parcel' : `Parcel ID: ${displayId ?? 'Unknown'}`,
      processProperties: (properties) => processParcelProperties(properties, locked),
      customButtons: locked
        ? [
            {
              text: 'Get Explorer',
              className: 'get-explorer-btn',
              onClick: () => onUnlock?.()
            }
          ]
        : [
            {
              text: 'Add to Project',
              className: 'add-to-aoi-btn',
              onClick: () => this.handleAddToAOI()
            }
          ]
    });
  }

  private async handleAddToAOI() {
    if (this.isLoading) return;
    
    this.isLoading = true;
    this.updateButtonState();
    
    try {
      const objectId = this.feature.properties?.objectid;
      const robustId = (!objectId)
        ? (this.feature.id?.toString() || this.feature.properties?.robust_id?.toString())
        : undefined;
      
      console.log('🔍 Add to Project clicked - Feature:', {
        featureId: this.feature.id,
        propertiesRobustId: this.feature.properties?.robust_id,
        objectId,
        resolvedRobustId: robustId,
        tileGeometry: this.feature.geometry?.type
      });
      
      let featureToUse = this.feature;
      let hasFullData = false;
      const baseUrl = import.meta.env.VITE_API_BASE_URL || '/api/v1';
      const token = await this.getAuthToken();
      
      if (objectId) {
        // Find Parcel feature from us_parcels – fetch exact geometry by objectid
        try {
          console.log('🔍 Fetching exact geometry from us_parcels for objectid:', objectId);
          const response = await fetch(`${baseUrl}/geoprocessing/parcel-exact-geometry/${objectId}`, {
            headers: { 'Authorization': `Bearer ${token}` }
          });
          
          if (response.ok) {
            const data = await response.json();
            if (data.status === 'OK' && data.features?.[0]) {
              const fullParcel = data.features[0];
              if (fullParcel.geometry) {
                featureToUse = {
                  ...this.feature,
                  geometry: fullParcel.geometry,
                  properties: {
                    ...this.feature.properties,
                    ...fullParcel.attributes,
                  }
                } as any;
                hasFullData = true;
                console.log('✅ Got exact geometry from us_parcels:', fullParcel.geometry.type);
              }
            }
          } else {
            console.error('❌ Exact geometry request failed:', response.status);
          }
        } catch (apiError) {
          console.error('❌ Could not fetch exact geometry:', apiError);
        }
      } else if (robustId) {
        // ReportAll tile feature – fetch full details by robust_id (consumes 1 parcel credit)
        try {
          console.log('🔍 Fetching full parcel details from ReportAll API for robust_id:', robustId);
          const response = await fetch(`${baseUrl}/geoprocessing/secure-parcel-details/${robustId}`, {
            headers: { 'Authorization': `Bearer ${token}` }
          });
          
          if (response.ok) {
            const data = await response.json();
            if (data.status === 'OK' && data.features?.[0]) {
              const fullParcel = data.features[0];
              if (fullParcel.geometry) {
                featureToUse = {
                  ...this.feature,
                  geometry: fullParcel.geometry,
                  properties: {
                    ...this.feature.properties,
                    ...fullParcel.attributes,
                    robust_id: robustId
                  }
                } as any;
                hasFullData = true;
                console.log('✅ Got full parcel details with accurate geometry:', fullParcel.geometry.type);
              } else {
                console.warn('⚠️ API returned parcel but no geometry');
              }
            } else {
              console.warn('⚠️ API response not OK or no features:', data);
            }
          } else {
            console.error('❌ API request failed:', response.status, await response.text());
          }
        } catch (apiError) {
          console.error('❌ Could not fetch full parcel details:', apiError);
        }
      }
      
      if (!hasFullData) {
        console.log('📐 Using feature geometry as-is (API fetch failed or no identifier)');
      }
      
      // Convert the parcel feature to an AOI feature
      const aoiFeature = this.convertParcelToAOI(featureToUse, hasFullData);
      console.log('💾 Saving AOI feature:', {
        hasFullData,
        geometryType: aoiFeature.geometry?.type,
        source: aoiFeature.properties?.source,
        robustId: aoiFeature.properties?.robust_id
      });
      
      // Add to AOI storage and check result
      const newId = await addAOIFeature(aoiFeature);
      if (!newId) {
        // addition was blocked (e.g. over 5 000 ac), so skip success path
        this.isLoading = false;
        this.updateButtonState();
        return;
      }
      
      // Update map layers
      await createAOIMapLayers(this.map);
      
      // Close the popup
      this.remove();
      
      // Show success message
      toast.success('Parcel added to Project');
    } catch (error) {
      console.error('Error adding parcel to Project:', error);
      toast.error('Failed to add parcel to Project. Please try again.');
    } finally {
      this.isLoading = false;
      this.updateButtonState();
    }
  }
  
  private async getAuthToken(): Promise<string> {
    try {
      const { auth } = await import('@/lib/firebase');
      const user = auth.currentUser;
      if (user) {
        return await user.getIdToken();
      }
    } catch (e) {
      console.warn('Could not get auth token:', e);
    }
    return '';
  }

  private updateButtonState() {
    const element = this.getElement();
    if (!element) return;
    
    const button = element.querySelector('.add-to-aoi-btn') as HTMLButtonElement | null;
    if (button) {
      button.disabled = this.isLoading;
      if (this.isLoading) {
        button.innerHTML = `
          <div class="flex items-center justify-center gap-2">
            <div class="w-4 h-4 animate-spin">
              <svg class="w-4 h-4" viewBox="0 0 24 24">
                <circle class="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" stroke-width="4" fill="none"></circle>
                <path class="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4zm2 5.291A7.962 7.962 0 014 12H0c0 3.042 1.135 5.824 3 7.938l3-2.647z"></path>
              </svg>
            </div>
            <span>Adding...</span>
          </div>
        `;
      } else {
        button.innerHTML = '<span>Add to Project</span>';
      }
    }
  }

  private convertParcelToAOI(feature: GISFeature, hasFullData: boolean = false) {
    const parcelId = feature.properties.parcel_id || 'Unknown';
    const owner = feature.properties.owner || 'Unknown Owner';
    
    // Use the provided geometry (either from API or tile)
    const cleanGeometry = JSON.parse(JSON.stringify(feature.geometry));
    console.log(hasFullData ? '✅ Using accurate geometry from ReportAll API' : '📐 Using vector tile geometry');
    
    // Create a robust function to clean properties for Firebase
    const cleanPropertiesForFirebase = (props: any): any => {
      const cleaned: any = {};
      
      for (const [key, value] of Object.entries(props)) {
        // Skip internal properties and problematic values
        if (key.startsWith('_') || 
            value === undefined || 
            value === null ||
            (typeof value === 'number' && !isFinite(value))) {
          continue;
        }
        
        // Handle nested objects recursively
        if (typeof value === 'object' && value !== null) {
          const cleanedNested = cleanPropertiesForFirebase(value);
          if (Object.keys(cleanedNested).length > 0) {
            cleaned[key] = cleanedNested;
          }
        } else {
          cleaned[key] = value;
        }
      }
      
      return cleaned;
    };
    
    // Clean properties to avoid Firebase errors
    const cleanProperties = cleanPropertiesForFirebase(feature.properties);
    
    // Create AOI feature with all required properties
    const aoiFeature = {
      type: 'Feature' as const,
      id: crypto.randomUUID(),
      geometry: cleanGeometry,
      properties: {
        // Preserve cleaned parcel properties for report generation
        ...cleanProperties,
        
        // Override essential AOI properties that must not be changed
        name: `Parcel ${parcelId}${owner !== 'Unknown Owner' ? ` - ${owner}` : ''}`,
        source: 'parcel' as const,
        addedAt: new Date().toISOString(),
        visible: true,
        fillColor: 'transparent',
        fillOpacity: 0.3,
        strokeColor: '#0966FF',
        strokeWidth: 3,
        // Flag indicating full data has been fetched from ReportAll API
        // When true, backend can skip fetching again during report generation
        hasFullData: hasFullData
      }
    };
    
    return aoiFeature;
  }
}

export async function addParcelToProject(map: MapboxMap, inputFeature: GISFeature): Promise<boolean> {
  try {
    const objectId = inputFeature.properties?.objectid;
    const robustId = (!objectId)
      ? (inputFeature.id?.toString() || inputFeature.properties?.robust_id?.toString())
      : undefined;
    
    console.log('🔍 addParcelToProject called - Feature:', {
      featureId: inputFeature.id,
      propertiesRobustId: inputFeature.properties?.robust_id,
      objectId,
      resolvedRobustId: robustId,
      tileGeometry: inputFeature.geometry?.type
    });
    
    let featureToUse = inputFeature;
    let hasFullData = false;
    
    const { auth } = await import('@/lib/firebase');
    const user = auth.currentUser;
    const token = user ? await user.getIdToken() : '';
    const baseUrl = import.meta.env.VITE_API_BASE_URL || '/api/v1';
    
    if (objectId) {
      // Find Parcel feature from us_parcels – fetch exact geometry by objectid
      try {
        console.log('🔍 Fetching exact geometry from us_parcels for objectid:', objectId);
        const response = await fetch(`${baseUrl}/geoprocessing/parcel-exact-geometry/${objectId}`, {
          headers: { 'Authorization': `Bearer ${token}` }
        });
        
        if (response.ok) {
          const data = await response.json();
          if (data.status === 'OK' && data.features?.[0]) {
            const fullParcel = data.features[0];
            if (fullParcel.geometry) {
              featureToUse = {
                ...inputFeature,
                geometry: fullParcel.geometry,
                properties: {
                  ...inputFeature.properties,
                  ...fullParcel.attributes,
                }
              } as any;
              hasFullData = true;
              console.log('✅ Got exact geometry from us_parcels:', fullParcel.geometry.type);
            }
          }
        } else {
          console.error('❌ Exact geometry request failed:', response.status);
        }
      } catch (apiError) {
        console.error('❌ Could not fetch exact geometry:', apiError);
      }
    } else if (robustId) {
      // ReportAll tile feature – fetch full details by robust_id (consumes 1 parcel credit)
      try {
        console.log('🔍 Fetching full parcel details from ReportAll API for robust_id:', robustId);
        const response = await fetch(`${baseUrl}/geoprocessing/secure-parcel-details/${robustId}`, {
          headers: { 'Authorization': `Bearer ${token}` }
        });
        
        if (response.ok) {
          const data = await response.json();
          if (data.status === 'OK' && data.features?.[0]) {
            const fullParcel = data.features[0];
            if (fullParcel.geometry) {
              featureToUse = {
                ...inputFeature,
                geometry: fullParcel.geometry,
                properties: {
                  ...inputFeature.properties,
                  ...fullParcel.attributes,
                  robust_id: robustId
                }
              } as any;
              hasFullData = true;
              console.log('✅ Got full parcel details with accurate geometry:', fullParcel.geometry.type);
            } else {
              console.warn('⚠️ API returned parcel but no geometry');
            }
          } else {
            console.warn('⚠️ API response not OK or no features:', data);
          }
        } else {
          console.error('❌ API request failed:', response.status, await response.text());
        }
      } catch (apiError) {
        console.error('❌ Could not fetch full parcel details:', apiError);
      }
    } else {
      console.warn('⚠️ No objectid or robust_id found, cannot fetch exact geometry');
    }

    // Convert to AOI (inline conversion logic)
    const cleanPropertiesForFirebase = (props: any): any => {
      const cleaned: any = {};
      for (const [key, value] of Object.entries(props || {})) {
        if (key.startsWith('_') || value === undefined || value === null || (typeof value === 'number' && !isFinite(value))) continue;
        if (typeof value === 'object' && value !== null) {
          const nested = cleanPropertiesForFirebase(value);
          if (Object.keys(nested).length > 0) cleaned[key] = nested;
        } else {
          cleaned[key] = value;
        }
      }
      return cleaned;
    };

    const parcelId = featureToUse.properties?.parcel_id || 'Unknown';
    const owner = featureToUse.properties?.owner || 'Unknown Owner';
    const cleanGeometry = JSON.parse(JSON.stringify(featureToUse.geometry));
    const cleanProps = cleanPropertiesForFirebase(featureToUse.properties || {});
    const aoiFeature = {
      type: 'Feature' as const,
      id: crypto.randomUUID(),
      geometry: cleanGeometry,
      properties: {
        ...cleanProps,
        name: `Parcel ${parcelId}${owner !== 'Unknown Owner' ? ` - ${owner}` : ''}`,
        source: 'parcel' as const,
        addedAt: new Date().toISOString(),
        visible: true,
        fillColor: 'transparent',
        fillOpacity: 0.3,
        strokeColor: '#0966FF',
        strokeWidth: 3,
        hasFullData: hasFullData
      }
    };

    console.log('💾 Saving AOI feature:', {
      hasFullData,
      geometryType: aoiFeature.geometry?.type,
      source: aoiFeature.properties?.source,
      robustId: aoiFeature.properties?.robust_id
    });

    const newId = await addAOIFeature(aoiFeature as any);
    if (!newId) return false;
    await createAOIMapLayers(map);
    toast.success('Parcel added to Project');
    return true;
  } catch (err) {
    toast.error('Failed to add parcel to Project');
    return false;
  }
} 