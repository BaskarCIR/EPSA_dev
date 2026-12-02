import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card"
import { useEffect, useRef } from "react"
import mapboxgl from 'mapbox-gl'
import 'mapbox-gl/dist/mapbox-gl.css'
import { getAOIFeatures } from '@/utils/fileUploadHandler'

// Get Mapbox token from environment variables
const MAPBOX_TOKEN = import.meta.env.VITE_MAPBOX_ACCESS_TOKEN

interface USProjectMapProps {
  data: Array<{ stateCode: string; count: number }>
  points?: Array<{ lng: number; lat: number; label?: string; stateCode?: string; city?: string; country?: string; continent?: string; projectId?: string; dcMW?: number; acMW?: number }>
  title?: string
  height?: number
}

export function USProjectMap({ points = [], title = 'Project Locations', height = 200 }: USProjectMapProps) {
  const mapContainer = useRef<HTMLDivElement>(null)
  const map = useRef<mapboxgl.Map | null>(null)
  const isLoadedRef = useRef(false)
  const boundaryCache = useRef<Map<string, GeoJSON.Feature[]>>(new Map())
  const popupRef = useRef<mapboxgl.Popup | null>(null)
  // Keep latest points available to event handlers (avoid stale closure on new tabs)
  const pointsRef = useRef<typeof points>(points)
  useEffect(() => { pointsRef.current = points }, [points])

  useEffect(() => {
    if (!mapContainer.current) return

    mapboxgl.accessToken = MAPBOX_TOKEN

    map.current = new mapboxgl.Map({
      container: mapContainer.current,
      style: 'mapbox://styles/mapbox/satellite-streets-v12',
      center: [-98.5795, 39.8283],
      zoom: 3,
      projection: 'mercator'
    })

    map.current.on('load', () => {
      if (!map.current) return

      // (State layers and labels removed)

      // Add clustered project points using provided coordinates
      const pointsFc: any = {
        type: 'FeatureCollection',
        features: (points || []).map(p => ({
          type: 'Feature',
          properties: {
            label: p.label || '',
            stateCode: p.stateCode || '',
            city: p.city || '',
            county: (p as any).county || p.city || '',
            country: p.country || '',
            continent: p.continent || '',
            projectId: p.projectId || '',
            dcMW: typeof p.dcMW === 'number' ? p.dcMW : undefined,
            acMW: typeof p.acMW === 'number' ? p.acMW : undefined
          },
          geometry: { type: 'Point', coordinates: [p.lng, p.lat] }
        }))
      }

      map.current.addSource('project-points', {
        type: 'geojson',
        data: pointsFc,
        cluster: true,
        clusterRadius: 48,
        clusterMaxZoom: 13,
        // Aggregate capacity so cluster labels can show totals
        clusterProperties: {
          sum_ac: ['+', ['coalesce', ['get', 'acMW'], 0]],
          sum_dc: ['+', ['coalesce', ['get', 'dcMW'], 0]]
        }
      })

      // Cluster bubbles
      map.current.addLayer({
        id: 'clusters',
        type: 'circle',
        source: 'project-points',
        filter: ['has', 'point_count'],
        paint: {
          'circle-color': [
            'step', ['get', 'point_count'],
            '#6bb9f0', 5,
            '#2da9de', 10,
            '#1c85b7'
          ],
          'circle-radius': [
            'step', ['get', 'point_count'],
            14, 5,
            18, 10,
            24
          ],
          'circle-opacity': 0.9
        }
      })

      // Cluster counts
      map.current.addLayer({
        id: 'cluster-count',
        type: 'symbol',
        source: 'project-points',
        filter: ['has', 'point_count'],
        layout: {
          'text-field': ['get', 'point_count_abbreviated'],
          'text-size': 11,
          'text-font': ['Open Sans Bold', 'Arial Unicode MS Bold'],
          'text-justify': 'center',
          'text-anchor': 'center'
        },
        paint: {
          'text-color': '#ffffff'
        }
      })

      // Fallback dot under the pointer icon (ensures visibility if sprite icon is unavailable)
      map.current.addLayer({
        id: 'unclustered-dot',
        type: 'circle',
        source: 'project-points',
        filter: ['!', ['has', 'point_count']],
        paint: {
          'circle-color': '#2da9de',
          'circle-radius': 4,
          'circle-stroke-width': 1,
          'circle-stroke-color': '#ffffff',
          'circle-opacity': 0.9
        }
      })

      // Register custom EPSA pin icon (SVG data URI)
      try {
        const pinSvg = `<?xml version="1.0" encoding="UTF-8"?><svg xmlns='http://www.w3.org/2000/svg' width='64' height='64' viewBox='0 0 64 64'><defs><radialGradient id='g' cx='50%' cy='35%' r='65%'><stop offset='0%' stop-color='#9ad6ff'/><stop offset='100%' stop-color='#2da9de'/></radialGradient></defs><path fill='url(#g)' d='M32 2c13 0 22 9 22 21 0 14-18 34-22 39-4-5-22-25-22-39C10 11 19 2 32 2z'/><path fill='#ffffff' d='M36 14L26 28h7l-5 12 12-16h-8z' opacity='0.95'/></svg>`;
        const img = new Image();
        img.crossOrigin = 'anonymous';
        img.onload = () => {
          try { map.current!.addImage('epsa-pin', img, { pixelRatio: 2 }); } catch {}
        };
        img.src = 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(pinSvg);
      } catch {}

      // Unclustered points — use EPSA pin icon
      map.current.addLayer({
        id: 'unclustered-point',
        type: 'symbol',
        source: 'project-points',
        filter: ['!', ['has', 'point_count']],
        layout: {
          'icon-image': ['case', ['has', 'epsa-pin-loaded'], 'epsa-pin', 'epsa-pin'],
          'icon-anchor': 'bottom',
          'icon-allow-overlap': true,
          'icon-size': ['interpolate', ['linear'], ['zoom'], 6, 0.8, 8, 1.1, 10, 1.45, 12, 1.9, 14, 2.3]
        },
        paint: {
          // icon-color works when style sprite provides SDF icons; safe no-op otherwise
          'icon-color': '#2da9de'
        }
      })

      // Labels for single projects (minimal) – show name and MW when zoomed in
      map.current.addLayer({
        id: 'unclustered-label',
        type: 'symbol',
        source: 'project-points',
        minzoom: 8,
        filter: ['!', ['has', 'point_count']],
        layout: {
          'text-field': ['format', ['get', 'label'], { 'font-scale': 1 }, '\n', {}, 'MW ', {}, ['coalesce', ['get', 'acMW'], 0], { 'font-scale': 0.95 }],
          'text-size': ['interpolate', ['linear'], ['zoom'], 8, 11, 10, 13, 12, 15, 14, 17],
          'text-variable-anchor': ['top', 'right', 'left', 'bottom'],
          'text-radial-offset': 0.8,
          'text-anchor': 'top',
          'text-offset': [0, 0.9],
          'text-font': ['Open Sans Regular', 'Arial Unicode MS Regular'],
          'text-allow-overlap': false
        },
        paint: {
          'text-color': '#ffffff',
          'text-halo-color': '#000000',
          'text-halo-width': 1.6
        }
      })

      // Boundary source/layers (updated dynamically)
      map.current.addSource('dashboard-boundaries', {
        type: 'geojson',
        data: { type: 'FeatureCollection', features: [] }
      })
      map.current.addLayer({
        id: 'dashboard-boundary-fill',
        type: 'fill',
        source: 'dashboard-boundaries',
        paint: {
          'fill-color': '#f59e0b',
          'fill-opacity': 0.15
        }
      })
      map.current.addLayer({
        id: 'dashboard-boundary-line',
        type: 'line',
        source: 'dashboard-boundaries',
        paint: {
          'line-color': '#f59e0b',
          'line-width': 2
        }
      })

      // Click boundary -> show popup with action (do not auto-navigate)
      const showBoundaryPopup = (e: any) => {
        // If a marker exists at this pixel, let the marker handler create the popup
        const markerHits = map.current!.queryRenderedFeatures(e.point, { layers: ['unclustered-point'] })
        if (markerHits && markerHits.length) return
        const f = e.features && e.features[0];
        const pid = f?.properties?.projectId as string | undefined;
        let pt = (pointsRef.current || []).find(p => p.projectId === pid);
        let title = pt?.label || f?.properties?.label || 'Project';
        let county = (pt as any)?.county || pt?.city || (f?.properties as any)?.county || f?.properties?.city;
        let stateCode = pt?.stateCode || f?.properties?.stateCode;
        let location = [county, stateCode].filter(Boolean).join(', ');
        const url = pid ? `/map?projectId=${encodeURIComponent(pid)}` : undefined;
        let dcSrc = (pt as any)?.dcMW ?? (f?.properties as any)?.dcMW
        let acSrc = (pt as any)?.acMW ?? (f?.properties as any)?.acMW
        let dc = dcSrc != null && !isNaN(Number(dcSrc)) ? Number(dcSrc) : 0;
        let ac = acSrc != null && !isNaN(Number(acSrc)) ? Number(acSrc) : 0;

        // Robust fallback: if data is still default, try to pick nearest point to click
        const looksEmpty = (!pt && (!f?.properties?.label && !f?.properties?.stateCode)) || (title === 'Project' && (!location || location === '-') && dc === 0 && ac === 0);
        if (looksEmpty && (pointsRef.current || []).length > 0) {
          try {
            const clickLng = e.lngLat?.lng
            const clickLat = e.lngLat?.lat
            if (typeof clickLng === 'number' && typeof clickLat === 'number') {
              let best: any = null;
              let bestDist = Number.POSITIVE_INFINITY;
              for (const p of (pointsRef.current || [])) {
                const dLng = (p.lng - clickLng);
                const dLat = (p.lat - clickLat);
                const dist2 = dLng * dLng + dLat * dLat;
                if (dist2 < bestDist) { bestDist = dist2; best = p; }
              }
              if (best) {
                const bp: any = best;
                title = bp.label || title;
                county = bp.county || bp.city || county;
                stateCode = bp.stateCode || stateCode;
                location = [county, stateCode].filter(Boolean).join(', ');
                dcSrc = bp.dcMW ?? dcSrc;
                acSrc = bp.acMW ?? acSrc;
                dc = dcSrc != null && !isNaN(Number(dcSrc)) ? Number(dcSrc) : dc;
                ac = acSrc != null && !isNaN(Number(acSrc)) ? Number(acSrc) : ac;
              }
            }
          } catch {}
        }
        const html = `
          <div class="popup-container">
            <div class="popup-title">${title}</div>
            <div class="popup-scroll-container">
              <div class="popup-content">
                <table class="popup-table"><tbody>
                  <tr class="group-header"><td colspan="2" class="popup-group-header">Project Details</td></tr>
                  <tr><td class="popup-label"><strong>Name</strong></td><td class="popup-value">${title}</td></tr>
                  <tr><td class="popup-label"><strong>DC/AC</strong></td><td class="popup-value">${dc} / ${ac} MW</td></tr>
                  <tr><td class="popup-label"><strong>Location</strong></td><td class="popup-value">${location || '-'}</td></tr>
                </tbody></table>
              </div>
            </div>
            ${url ? `<div class="popup-buttons"><button class="popup-action-btn" onclick="window.location.href='${url}'">Open Project</button></div>` : ''}
          </div>`;
        // Ensure only one popup is shown
        try { popupRef.current?.remove() } catch {}
        popupRef.current = new mapboxgl.Popup({ closeButton: true, closeOnClick: true, className: 'custom-popup dashboard-popup' })
          .setLngLat(e.lngLat)
          .setHTML(html)
          .addTo(map.current!);
      };
      map.current.on('click', 'dashboard-boundary-fill', showBoundaryPopup);
      map.current.on('click', 'dashboard-boundary-line', showBoundaryPopup);
      map.current.on('mouseenter', 'dashboard-boundary-fill', () => { map.current && (map.current.getCanvas().style.cursor = 'pointer'); });
      map.current.on('mouseleave', 'dashboard-boundary-fill', () => { map.current && (map.current.getCanvas().style.cursor = ''); });

      // Helper to load AOI boundaries for a project and update the dashboard boundary source
      const loadAndRenderBoundary = async (projectId: string) => {
        // Use in-memory cache to avoid refetch
        if (!boundaryCache.current.has(projectId)) {
          try {
            const aoi = await getAOIFeatures(projectId)
            const features = (aoi || [])
              .filter(f => f.geometry && (f.geometry.type === 'Polygon' || f.geometry.type === 'MultiPolygon')) as any[]
            // Enrich boundary features with project metadata so boundary clicks can show details
            const pointMeta = (pointsRef.current || []).find(p => p.projectId === projectId)
            const enriched = features.map((f: any) => {
              const props = { ...(f.properties || {}) }
              props.projectId = projectId
              if (pointMeta) {
                props.label = pointMeta.label || props.label || ''
                props.stateCode = pointMeta.stateCode || props.stateCode || ''
                props.city = pointMeta.city || props.city || ''
                ;(props as any).county = (pointMeta as any).county || pointMeta.city || (props as any).county || ''
                const dc = (pointMeta as any).dcMW
                const ac = (pointMeta as any).acMW
                if (dc != null && !isNaN(Number(dc))) (props as any).dcMW = Number(dc)
                if (ac != null && !isNaN(Number(ac))) (props as any).acMW = Number(ac)
              }
              return { ...f, properties: props }
            })
            boundaryCache.current.set(projectId, enriched as any)
          } catch (err) {
            // ignore
          }
        }
        const allFeatures: any[] = []
        boundaryCache.current.forEach(fs => allFeatures.push(...fs))
        const src = map.current!.getSource('dashboard-boundaries') as mapboxgl.GeoJSONSource
        if (src) {
          try {
            src.setData({ type: 'FeatureCollection', features: allFeatures } as any)
          } catch {}
        }
      }

      // Cursor pointer on hover (clusters and single points)
      map.current.on('mouseenter', 'unclustered-point', () => {
        map.current && (map.current.getCanvas().style.cursor = 'pointer')
      })
      map.current.on('mouseleave', 'unclustered-point', () => {
        map.current && (map.current.getCanvas().style.cursor = '')
      })
      map.current.on('mouseenter', 'clusters', () => {
        map.current && (map.current.getCanvas().style.cursor = 'pointer')
      })
      map.current.on('mouseleave', 'clusters', () => {
        map.current && (map.current.getCanvas().style.cursor = '')
      })

      // Click cluster to zoom in
      map.current.on('click', 'clusters', (e: any) => {
        const features = map.current!.queryRenderedFeatures(e.point, { layers: ['clusters'] })
        const clusterId = features[0]?.properties?.cluster_id
        const source = map.current!.getSource('project-points') as mapboxgl.GeoJSONSource
        if (clusterId && source && source.getClusterExpansionZoom) {
          source.getClusterExpansionZoom(clusterId, (err, zoom) => {
            if (err) return
            if (typeof zoom !== 'number') return
            const coordinates = (features[0].geometry as any).coordinates
            map.current!.easeTo({ center: coordinates as any, zoom })
          })
        }
      })

      // Click single point to show popup styled like parcel popup
      map.current.on('click', 'unclustered-point', async (e: any) => {
        const feature = e.features && e.features[0]
        if (!feature) return
        const coordinates = feature.geometry.coordinates.slice()
        const props = feature.properties || {}

        const title = props.label || 'Project'
        const county = (props as any).county || props.city
        const location = [county, props.stateCode].filter(Boolean).join(', ')
        const projectId = props.projectId || ''
        const url = `/map?projectId=${encodeURIComponent(projectId)}`
        // Robust numeric parse for DC/AC that tolerates strings
        const dcVal = (props as any).dcMW
        const acVal = (props as any).acMW
        const dc = dcVal != null && !isNaN(Number(dcVal)) ? Number(dcVal) : 0
        const ac = acVal != null && !isNaN(Number(acVal)) ? Number(acVal) : 0

        const html = `
          <div class="popup-container">
            <div class="popup-title">${title}</div>
            <div class="popup-scroll-container">
              <div class="popup-content">
                <table class="popup-table">
                  <tbody>
                    <tr class="group-header">
                      <td colspan="2" class="popup-group-header">Project Details</td>
                    </tr>
                    <tr>
                      <td class="popup-label"><strong>Name</strong></td>
                      <td class="popup-value">${title}</td>
                    </tr>
                    <tr>
                      <td class="popup-label"><strong>DC/AC</strong></td>
                      <td class="popup-value">${dc} / ${ac} MW</td>
                    </tr>
                    <tr>
                      <td class="popup-label"><strong>Location</strong></td>
                      <td class="popup-value">${location || '-'}</td>
                    </tr>
                  </tbody>
                </table>
              </div>
            </div>
            <div class="popup-buttons">
              <button class="popup-action-btn" onclick="window.location.href='${url}'">Open Project</button>
            </div>
          </div>
        `

        try { popupRef.current?.remove() } catch {}
        popupRef.current = new mapboxgl.Popup({ closeButton: true, closeOnClick: true, className: 'custom-popup dashboard-popup' })
          .setLngLat(coordinates as any)
          .setHTML(html)
          .addTo(map.current!)

        // Load and render boundary for this project
        if (projectId) {
          await loadAndRenderBoundary(projectId)
        }
      })

      // When zoomed in, show boundaries for visible projects (limit for performance)
      map.current.on('zoomend', async () => {
        const m = map.current!
        if (!m) return
        if (m.getZoom() < 9) return
        const features = m.queryRenderedFeatures({ layers: ['unclustered-point'] }) as any[]
        const ids = Array.from(new Set(features.map(f => f.properties?.projectId).filter(Boolean)))
        for (const id of ids.slice(0, 8)) {
          await loadAndRenderBoundary(id as string)
        }
      })

      isLoadedRef.current = true
    })

    return () => {
      map.current?.remove()
    }
  }, [])

  // Update layers when points change after initial load
  useEffect(() => {
    const m = map.current
    if (!m || !isLoadedRef.current) return

    const applyUpdates = () => {
      // Update points source
      const src = m.getSource('project-points') as mapboxgl.GeoJSONSource | undefined
      if (src) {
        const pointsFc: any = {
          type: 'FeatureCollection',
          features: (points || []).map(p => ({
            type: 'Feature',
            properties: {
              label: p.label || '',
              stateCode: p.stateCode || '',
              city: p.city || '',
              county: (p as any).county || p.city || '',
              country: p.country || '',
              continent: p.continent || '',
              projectId: p.projectId || '',
              dcMW: typeof (p as any).dcMW === 'number' ? (p as any).dcMW : undefined,
              acMW: typeof (p as any).acMW === 'number' ? (p as any).acMW : undefined
            },
            geometry: { type: 'Point', coordinates: [p.lng, p.lat] }
          }))
        }
        try { src.setData(pointsFc) } catch {}
      }

      // Re-enrich any cached boundary features with the latest point metadata and refresh the source
      try {
        if (boundaryCache.current.size > 0 && m.getSource('dashboard-boundaries')) {
          const pointsById = new Map<string, any>((points || []).filter(p => p.projectId).map(p => [p.projectId as string, p]))
          const updatedAll: any[] = []
          boundaryCache.current.forEach((features, projectId) => {
            const pointMeta = pointsById.get(projectId as string)
            const enriched = (features as any[]).map((f: any) => {
              const props = { ...(f.properties || {}) }
              props.projectId = projectId
              if (pointMeta) {
                props.label = pointMeta.label || props.label || ''
                props.stateCode = pointMeta.stateCode || props.stateCode || ''
                props.city = pointMeta.city || props.city || ''
                ;(props as any).county = (pointMeta as any).county || pointMeta.city || (props as any).county || ''
                const dc = (pointMeta as any).dcMW
                const ac = (pointMeta as any).acMW
                if (dc != null && !isNaN(Number(dc))) (props as any).dcMW = Number(dc)
                if (ac != null && !isNaN(Number(ac))) (props as any).acMW = Number(ac)
              }
              return { ...f, properties: props }
            })
            boundaryCache.current.set(projectId as string, enriched as any)
            updatedAll.push(...enriched)
          })
          const bsrc = m.getSource('dashboard-boundaries') as mapboxgl.GeoJSONSource
          try {
            bsrc.setData({ type: 'FeatureCollection', features: updatedAll } as any)
          } catch {}
        }
      } catch {}
    }

    if (m.isStyleLoaded()) {
      applyUpdates()
    } else {
      const onLoad = () => {
        try { applyUpdates() } finally { m.off('load', onLoad) }
      }
      m.on('load', onLoad)
    }
  }, [points])

  return (
    <Card className="col-span-2 border-0 rounded-xl shadow-lg">
      <CardHeader>
        <CardTitle className="">{title}</CardTitle>
      </CardHeader>
      <CardContent>
        <div
          ref={mapContainer}
          style={{
            height: `${height}px`,
            width: '100%',
            borderRadius: '8px',
            overflow: 'hidden'
          }}
        />
      </CardContent>
    </Card>
  )
} 