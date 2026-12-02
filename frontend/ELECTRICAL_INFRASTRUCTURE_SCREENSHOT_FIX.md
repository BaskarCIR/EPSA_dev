# Electrical Infrastructure Screenshot Processing Fix

## Problem Statement

The EPSA report generation system had a critical issue with **sections containing tabs** (specifically Electrical Infrastructure with 4 tabs: Service Territory, Distribution Lines, Transmission Lines, Substations). 

### Original Issue
- **Simple sections** (without tabs) worked fine with parallel processing
- **Tabbed sections** failed because each tab needed its own data and screenshot
- **Screenshot timing conflicts** occurred when multiple tabs tried to capture simultaneously
- **Same screenshot for all tabs** - layers weren't being properly managed between tabs

## Solution Overview

Implemented a **two-phase processing system**:
- **Phase 1**: Process simple/chart sections in parallel
- **Phase 2**: Process tabbed sections sequentially (one tab at a time)

## Implementation Details

### 1. Section Categorization

**Created section types in `sectionConfigs.ts`:**
```typescript
type SectionType = 'simple' | 'tabbed-charts' | 'tabbed-screenshots';

interface TabConfig {
  id: string;
  label: string;
}

interface SectionConfig {
  id: string;
  title: string;
  sectionType?: SectionType;
  tabs?: TabConfig[];
}
```

**Categorized all sections:**
- **Simple sections (10)**: Executive Summary, Site Access, Land Ownership, Solar Resource, Constraint Map Analysis, System Design, Energy Yield Analysis, Topography Analysis, Zoning, Hurricane Analysis
- **Tabbed with charts (1)**: Meteorological Assessment (uses charts, no screenshots)
- **Tabbed with screenshots (4)**: Electrical Infrastructure tabs

### 2. Execution Plan Processor

**Created `sectionProcessor.ts` with execution planning logic:**
```typescript
interface ProcessableSection {
  id: string;
  tabConfig?: TabConfig;
  tabId?: string;
}

interface SectionExecutionPlan {
  simpleAndChartSections: ProcessableSection[];
  tabbedScreenshotSections: ProcessableSection[];
}

function createSectionExecutionPlan(): SectionExecutionPlan {
  // Separates sections into Phase 1 (parallel) and Phase 2 (sequential)
}
```

### 3. Two-Phase Processing System

**Phase 1: Simple & Chart Sections (Parallel)**
```typescript
useEffect(() => {
  if (currentPhase !== 'phase1') return;
  
  // Process all simple sections in parallel
  executionPlan.simpleAndChartSections.forEach(section => {
    // Add layers, capture screenshot, store results
  });
  
  // Transition to Phase 2 when complete
  setCurrentPhase('phase2');
}, [currentPhase, ...dependencies]);
```

**Phase 2: Tabbed Screenshot Sections (Sequential)**
```typescript
useEffect(() => {
  if (currentPhase !== 'phase2' || phase2Processing) return;
  
  setPhase2Processing(true); // Prevent parallel execution
  
  const processNextTab = async (tabIndex: number) => {
    const tabSection = executionPlan.tabbedScreenshotSections[tabIndex];
    
    // 1. Clear all electrical layers
    // 2. Add tab-specific layers
    // 3. Fit map bounds with buffer
    // 4. Wait for layers to render
    // 5. Capture screenshot
    // 6. Store with dual keys
    // 7. Process next tab
  };
  
  processNextTab(0);
}, [currentPhase, phase2Processing]);
```

### 4. Layer Management & Bounds Fitting

**Sequential Layer Processing:**
```typescript
// Clear ALL electrical infrastructure layers before each tab
const electricalLayers = [
  'service-territories-fill', 'service-territories-outline',
  'distribution-lines-layer', 'transmission-lines-layer',
  'substations-circle'
];

// Add tab-specific layers
if (tabSection.tabConfig?.id === 'service-territory') {
  mapInstance.addSource('service-territories-source', {
    type: 'geojson',
    data: { type: 'FeatureCollection', features }
  });
  // Add fill and outline layers
}
```

**Smart Bounds Fitting:**
```typescript
// Calculate bounds from actual geometry data
const bounds = new mapboxgl.LngLatBounds();
features.forEach(feature => {
  // Handle Point, LineString, MultiLineString, Polygon geometries
  // Extend bounds with proper coordinate casting
});

// Apply appropriate buffers
const bufferMiles = tabSection.tabConfig?.id === 'distribution' ? 5 :
                   tabSection.tabConfig?.id === 'transmission' ? 10 : 10;

mapInstance.fitBounds(bounds, {
  padding: { top: 50, bottom: 50, left: 50, right: 50 },
  maxZoom: 15
});
```

### 5. Layer Loading Detection

**Replaced arbitrary timeouts with proper event detection:**
```typescript
// Wait for map to finish rendering after adding layers
mapInstance.once('idle', () => {
  console.log(`🎯 Map idle - all layers rendered for ${tabSection.tabConfig?.id}`);
  captureMapScreenshot(/* ... */);
});

// Safety fallback with flag-based protection
setTimeout(() => {
  if (captured) return; // Prevent double execution
  captured = true;
  console.log(`⚠️ Fallback timeout - forcing capture for ${tabSection.tabConfig?.id}`);
  captureMapScreenshot(/* ... */);
}, 3000);
```

### 6. Parallel Execution Prevention

**Added processing flag to prevent useEffect re-runs:**
```typescript
const [phase2Processing, setPhase2Processing] = useState(false);

// Only run if Phase 2 is starting and not already processing
if (!mapInstance || !aoiFeatures?.length || currentPhase !== 'phase2' || phase2Processing) return;

setPhase2Processing(true); // Set flag to prevent re-runs

// Reset flag when complete or on error
setPhase2Processing(false);
```

**Fixed problematic useEffect dependencies:**
```typescript
// ❌ BEFORE: Caused re-runs when screenshots were captured
}, [currentPhase, aoiFeatures, executionPlan.tabbedScreenshotSections, reportSections, screenshots, updateSectionScreenshot]);

// ✅ AFTER: Only essential dependencies
}, [currentPhase, phase2Processing]);
```

### 7. Substations Geometry Fix

**Fixed substations rendering (point vs polygon mismatch):**
```typescript
// ❌ BEFORE: Wrong for point geometries
mapInstance.addLayer({
  id: 'substations-fill',
  type: 'fill',        // Wrong - fill is for polygons
  paint: { 'fill-color': '#FF0000' }
});

// ✅ AFTER: Correct for point geometries
mapInstance.addLayer({
  id: 'substations-circle',
  type: 'circle',      // Correct - circle is for points
  paint: {
    'circle-radius': [interpolated by zoom],
    'circle-color': '#FF0000',
    'circle-opacity': 0.8,
    'circle-stroke-color': '#000000',
    'circle-stroke-width': 2
  }
});
```

## Key Technical Challenges Solved

### 1. Screenshot Timing Conflicts
- **Problem**: Multiple tabs trying to capture simultaneously
- **Solution**: Sequential processing with proper layer cleanup

### 2. Layer Management
- **Problem**: Layers from previous tabs remaining visible
- **Solution**: Clear all electrical layers before each tab

### 3. Bounds Fitting
- **Problem**: Map not showing tab-specific data properly
- **Solution**: Calculate bounds from actual geometry with appropriate buffers

### 4. Layer Loading Detection
- **Problem**: Arbitrary timeouts not waiting for actual rendering
- **Solution**: Event-driven detection using `map.idle` event

### 5. Parallel Execution
- **Problem**: useEffect re-running multiple times in parallel
- **Solution**: Processing flag and fixed dependencies

### 6. Geometry Type Mismatch
- **Problem**: Substations not rendering (point vs polygon)
- **Solution**: Changed from fill/line layers to circle layers

## File Changes Summary

### Modified Files:
1. **`sectionConfigs.ts`** - Added section types and electrical infrastructure configuration
2. **`sectionProcessor.ts`** - New file with execution plan logic
3. **`ReportLayout.tsx`** - Major modifications for two-phase processing

### Key Functions Added:
- `createSectionExecutionPlan()` - Separates sections into phases
- `processNextTab()` - Sequential tab processing
- `waitForLayersToLoad()` - Event-driven layer loading detection

### State Management:
- `currentPhase` - Tracks processing phase
- `phase1Complete` - Phase 1 completion flag
- `phase2Processing` - Prevents parallel execution

## Testing Results

### Before Fix:
- ❌ Screenshots showing only AOI without electrical data
- ❌ Same screenshot for all electrical tabs
- ❌ Process terminating with "Map not ready" errors
- ❌ Parallel execution chaos

### After Fix:
- ✅ Each tab shows unique electrical infrastructure data
- ✅ Proper bounds fitting with tab-specific buffers
- ✅ Sequential processing without conflicts
- ✅ Event-driven layer loading detection
- ✅ Substations rendering as point markers

## Console Output Example

```
🔄 Starting Phase 2: Tabbed Screenshot Sections
📸 Processing tab: electrical-service-territory
🗺️ Adding service territory layers
📍 Map fitted to bounds for service-territory with no buffer
🔄 Waiting for map to finish rendering service-territory layers...
🎯 Map idle - all layers rendered for service-territory
✅ Tab screenshot captured: electrical-service-territory → stored as both "electrical-service-territory" and "service-territory"

📸 Processing tab: electrical-distribution
🗺️ Adding distribution lines layers
📍 Map fitted to bounds for distribution with 5-mile buffer
🔄 Waiting for map to finish rendering distribution layers...
🎯 Map idle - all layers rendered for distribution
✅ Tab screenshot captured: electrical-distribution → stored as both "electrical-distribution" and "distribution"

📸 Processing tab: electrical-transmission
🗺️ Adding transmission lines layers
📍 Map fitted to bounds for transmission with 10-mile buffer
🔄 Waiting for map to finish rendering transmission layers...
🎯 Map idle - all layers rendered for transmission
✅ Tab screenshot captured: electrical-transmission → stored as both "electrical-transmission" and "transmission"

📸 Processing tab: electrical-substations
🗺️ Adding substations layers
📍 Found 15 substations features
📍 Map fitted to bounds for substations with 10-mile buffer
🔄 Waiting for map to finish rendering substations layers...
🎯 Map idle - all layers rendered for substations
✅ Tab screenshot captured: electrical-substations → stored as both "electrical-substations" and "substations"

✅ Phase 2 Complete - All sections processed
```

## Lessons Learned

1. **Event-driven is better than time-based** - Wait for actual events rather than arbitrary timeouts
2. **Sequential beats parallel for dependent operations** - When operations depend on each other, sequential processing prevents conflicts
3. **State management is critical** - Proper flags and dependencies prevent unwanted re-execution
4. **Geometry types matter** - Point geometries need different layer types than polygons
5. **Layer cleanup is essential** - Always clear previous layers before adding new ones
6. **Bounds calculation from actual data** - Don't assume bounds, calculate from the actual geometry

## Future Improvements

1. **Error recovery** - Add retry logic for failed screenshots
2. **Progress indicators** - Show visual progress during processing
3. **Memory optimization** - Clean up large GeoJSON data after processing
4. **Caching** - Cache processed results to avoid re-processing
5. **Validation** - Add validation for screenshot quality and completeness 