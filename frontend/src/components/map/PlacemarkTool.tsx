import { useEffect, useRef } from 'react';
import type { Map, MapMouseEvent } from 'mapbox-gl';
import mapboxgl from 'mapbox-gl';
import { toast } from 'sonner';

interface PlacemarkToolProps {
  map: Map;
  isActive: boolean;
}

type Placed = { marker: mapboxgl.Marker; popup?: mapboxgl.Popup };

const copy = async (text: string) => {
  try {
    await navigator.clipboard.writeText(text);
  } catch {
    const ta = document.createElement('textarea');
    ta.value = text; ta.style.position = 'fixed'; ta.style.opacity = '0';
    document.body.appendChild(ta); ta.select();
    try { document.execCommand('copy'); } catch {}
    document.body.removeChild(ta);
  }
};

const createMarkerEl = () => {
  const size = 28;
  const el = document.createElement('div');
  el.style.width = `${size}px`;
  el.style.height = `${size}px`;
  el.style.display = 'flex';
  el.style.alignItems = 'center';
  el.style.justifyContent = 'center';
  el.style.cursor = 'pointer';
  el.innerHTML = `
    <svg width="${size}" height="${size}" viewBox="0 0 48 48" fill="none" xmlns="http://www.w3.org/2000/svg">
      <defs>
        <radialGradient id="gpm" cx="50%" cy="35%" r="65%">
          <stop offset="0%" stop-color="#9ad6ff"/>
          <stop offset="100%" stop-color="#2da9de"/>
        </radialGradient>
        <filter id="shadow" x="-20%" y="-20%" width="140%" height="140%">
          <feDropShadow dx="0" dy="2" stdDeviation="2" flood-color="rgba(0,0,0,0.35)"/>
        </filter>
      </defs>
      <path filter="url(#shadow)" fill="url(#gpm)" d="M24 3c9 0 15 6.4 15 15.1 0 10.2-12.3 24.4-15 28-2.7-3.6-15-17.8-15-28C9 9.4 15 3 24 3z"/>
      <circle cx="24" cy="18" r="5" fill="#ffffff"/>
    </svg>`;
  return el;
};

// Ensure our popup styles are applied (once per page)
const ensurePlacemarkStyles = () => {
  if (document.getElementById('placemark-popup-styles')) return;
  const style = document.createElement('style');
  style.id = 'placemark-popup-styles';
  style.textContent = `
    /* Container + tip use theme variables */
    .placemark-card .mapboxgl-popup-content { 
      padding: 12px 14px 14px; 
      border-radius: 10px; 
      background: var(--card);
      color: var(--card-foreground);
      border: 1px solid var(--border);
    }
    .placemark-card .mapboxgl-popup-close-button { 
      position: absolute; 
      top: 6px; 
      right: 6px; 
      width: 28px; 
      height: 28px; 
      font-size: 20px; 
      color: var(--card-foreground); 
      background: transparent; 
      border: 0; 
      border-radius: 6px; 
    }
    .placemark-card .mapboxgl-popup-close-button:hover { background: rgba(0,0,0,0.06); }

    /* Field + buttons */
    .placemark-card .pm-input {
      width: 100%;
      padding: 8px 10px;
      font-size: 13px;
      border: 1px solid var(--border);
      border-radius: 8px;
      background: var(--card);
      color: var(--card-foreground);
      outline: none;
    }
    .placemark-card .pm-buttons { display:flex; gap:12px; align-items:center; justify-content:flex-start; }
    .placemark-card .pm-copy,
    .placemark-card .pm-remove {
      display: inline-flex;
      align-items: center;
      justify-content: center;
      min-width: 96px;
      height: 36px;
      border-radius: 18px;
      font-weight: 600;
      border: 1px solid transparent;
      cursor: pointer;
      transition: filter 0.15s ease, transform 0.06s ease;
    }
    .placemark-card .pm-copy {
      background: var(--primary);
      color: var(--primary-foreground);
      border-color: var(--primary);
    }
    .placemark-card .pm-copy:hover { filter: brightness(0.95); }
    .placemark-card .pm-copy:active { transform: scale(0.98); }
    .placemark-card .pm-remove {
      background: var(--destructive);
      color: #ffffff;
      border-color: var(--destructive);
    }
    .placemark-card .pm-remove:hover { filter: brightness(0.95); }
    .placemark-card .pm-remove:active { transform: scale(0.98); }
  `;
  document.head.appendChild(style);
};

const PlacemarkTool = ({ map, isActive }: PlacemarkToolProps) => {
  const placementsRef = useRef<Placed[]>([]);

  useEffect(() => {
    if (!map || !isActive) {
      try { map.getCanvas().style.cursor = ''; } catch {}
      return;
    }

    const addPlacemark = (e: MapMouseEvent) => {
      const lat = Number(e.lngLat.lat.toFixed(6));
      const lng = Number(e.lngLat.lng.toFixed(6));
      const pair = `${lat}, ${lng}`;
      const marker = new mapboxgl.Marker({ element: createMarkerEl(), draggable: false, anchor: 'bottom' })
        .setLngLat([lng, lat])
        .addTo(map);

      // Track this placement for cleanup
      const placed: Placed = { marker };
      placementsRef.current.push(placed);

      // Open a styled popup when the marker is clicked
      const onMarkerClick = (ev: MouseEvent) => {
        ev.stopPropagation();
        ensurePlacemarkStyles();
        const html = `
          <div class="pm-card" style="display:flex;flex-direction:column;gap:10px;min-width:220px;">
            <div style="font-weight:600;font-size:14px;margin-bottom:2px;">Placemark</div>
            <input class="pm-input" type="text" readonly value="${pair}" />
            <div class="pm-buttons">
              <button class="pm-copy">Copy</button>
              <button class="pm-remove">Remove</button>
            </div>
          </div>`;

        const popup = new mapboxgl.Popup({ closeButton: true, closeOnClick: true, className: 'placemark-card', offset: 28, maxWidth: '280px' })
          .setLngLat([lng, lat])
          .setHTML(html)
          .addTo(map);

        placed.popup = popup;

        setTimeout(() => {
          const el = popup.getElement();
          if (!el) return;
          const inputEl = el.querySelector('.pm-input') as HTMLInputElement | null;
          inputEl?.addEventListener('focus', () => { try { inputEl.select(); } catch {} });
          el.querySelector('.pm-copy')?.addEventListener('click', (e2) => { 
            e2.stopPropagation(); 
            const text = inputEl?.value || pair; 
            copy(text);
            // Visual + toast feedback
            try { inputEl?.select(); } catch {}
            const btn = el.querySelector('.pm-copy') as HTMLButtonElement | null;
            if (btn) {
              const prev = btn.textContent || 'Copy';
              btn.textContent = 'Copied!';
              btn.setAttribute('disabled', 'true');
              btn.style.filter = 'brightness(0.92)';
              setTimeout(() => { 
                btn.textContent = prev; 
                btn.removeAttribute('disabled'); 
                btn.style.filter = '';
              }, 1200);
            }
            try { toast.success('Coordinates copied'); } catch {}
          });
          el.querySelector('.pm-remove')?.addEventListener('click', (e2) => {
            e2.stopPropagation();
            try { popup.remove(); } catch {}
            try { marker.remove(); } catch {}
            placementsRef.current = placementsRef.current.filter(p => p.marker !== marker);
            try { toast.message('Placemark removed'); } catch {}
          });
        }, 0);
      };

      marker.getElement().addEventListener('click', onMarkerClick);
    };

    map.on('click', addPlacemark);
    try { map.getCanvas().style.cursor = 'pointer'; } catch {}

    return () => {
      map.off('click', addPlacemark);
      try { map.getCanvas().style.cursor = ''; } catch {}
      // Do not remove existing markers so user can keep them after deactivating
    };
  }, [map, isActive]);

  // Cleanup when component unmounts: keep markers, just close popups
  useEffect(() => {
    return () => {
      placementsRef.current.forEach((p) => { try { p.popup?.remove(); } catch {}; });
    };
  }, []);

  return null;
};

export default PlacemarkTool;


