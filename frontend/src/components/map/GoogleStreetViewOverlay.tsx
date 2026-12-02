import React, { useImperativeHandle, useRef, useState, forwardRef } from 'react';

export interface StreetViewOpenOptions {
  lat: number;
  lng: number;
  heading?: number;
  pitch?: number;
  zoom?: number; // Street View zoom (0-3 default granularity)
}

export interface GoogleStreetViewOverlayRef {
  open: (opts: StreetViewOpenOptions) => Promise<boolean>; // returns true if coverage exists
  close: () => void;
  isOpen: () => boolean;
}

interface GoogleStreetViewOverlayProps {
  onClose?: () => void;
}

export const GoogleStreetViewOverlay = forwardRef<GoogleStreetViewOverlayRef, GoogleStreetViewOverlayProps>(
  ({ onClose }, ref) => {
    const wrapperRef = useRef<HTMLDivElement | null>(null);
    const containerRef = useRef<HTMLDivElement | null>(null);
    const panoRef = useRef<any>(null);
    const [visible, setVisible] = useState(false);
    const [initialized, setInitialized] = useState(false);
    const loaderPromiseRef = useRef<Promise<any> | null>(null);

    const loadGoogleMapsApi = (apiKey: string): Promise<any> => {
      const w = window as any;
      if (w.google && w.google.maps) {
        return Promise.resolve(w.google);
      }
      if (loaderPromiseRef.current) return loaderPromiseRef.current;
      loaderPromiseRef.current = new Promise((resolve, reject) => {
        const existing = document.getElementById('google-maps-js');
        if (existing) {
          // If script exists but global isn't ready yet, wait for callback
          (w.__onGMapsLoaded = () => resolve(w.google));
          return;
        }
        (w.__onGMapsLoaded = () => resolve(w.google));
        const script = document.createElement('script');
        script.id = 'google-maps-js';
        script.async = true;
        script.defer = true;
        script.src = `https://maps.googleapis.com/maps/api/js?key=${encodeURIComponent(apiKey)}&v=quarterly&loading=async&callback=__onGMapsLoaded`;
        script.onerror = () => reject(new Error('Failed to load Google Maps JS API'));
        document.head.appendChild(script);
      });
      return loaderPromiseRef.current;
    };

    // Lazy initialize Google Maps
    const ensureInitialized = async () => {
      if (initialized) return true;
      const apiKey = import.meta.env.VITE_GOOGLE_MAPS_API_KEY as string | undefined;
      if (!apiKey) {
        console.error('VITE_GOOGLE_MAPS_API_KEY is not set');
        return false;
      }
      await loadGoogleMapsApi(apiKey);
      setInitialized(true);
      return true;
    };

    const open = async ({ lat, lng, heading, pitch, zoom }: StreetViewOpenOptions): Promise<boolean> => {
      const ok = await ensureInitialized();
      if (!ok) return false;

      if (!containerRef.current) return false;

      const g = (window as any).google as any;
      // Make overlay visible first to avoid black canvas
      try {
        const wrap = wrapperRef.current;
        if (wrap) {
          wrap.style.opacity = '1';
          wrap.style.pointerEvents = 'auto';
        }
        setVisible(true);
      } catch {}
      // Only create a StreetViewPanorama (no Map required)
      if (!panoRef.current) {
        panoRef.current = new g.maps.StreetViewPanorama(containerRef.current, {
          position: { lat, lng },
          pov: { heading: heading ?? 0, pitch: pitch ?? 0 },
          visible: false,
        });
        try { console.debug('[StreetView] Panorama created'); } catch {}
      }

      // Coverage check using callback style (more consistent reporting)
      const svs = new (window as any).google.maps.StreetViewService();
      const hasCoverage: boolean = await new Promise((resolve) => {
        try {
          svs.getPanorama(
            {
              location: { lat, lng },
              radius: 750,
              preference: g.maps.StreetViewPreference.NEAREST,
              source: g.maps.StreetViewSource.DEFAULT,
            },
            (data: any, status: any) => {
              const ok = status === g.maps.StreetViewStatus.OK && data && data.location && data.location.pano;
              if (ok) {
                try { panoRef.current!.setPano(data.location.pano); } catch {}
              }
              try { console.debug('[StreetView] Coverage status:', status, ok ? 'OK' : 'NO'); } catch {}
              resolve(!!ok);
            }
          );
        } catch {
          resolve(false);
        }
      });
      if (!hasCoverage) return false;

      // Update panorama viewpoint
      try { panoRef.current!.setPosition({ lat, lng }); } catch {}
      if (heading !== undefined || pitch !== undefined) {
        try {
          panoRef.current!.setPov({
            heading: heading ?? panoRef.current!.getPov().heading,
            pitch: pitch ?? panoRef.current!.getPov().pitch,
          });
        } catch {}
      }
      if (zoom !== undefined) {
        try { (panoRef.current! as any).setZoom?.(zoom); } catch {}
      }

      // Make pano visible and trigger resize to fix black screen
      try { panoRef.current!.setVisible(true); } catch {}
      try { g.maps.event.trigger(panoRef.current, 'resize'); } catch {}
      setTimeout(() => {
        try { g.maps.event.trigger(panoRef.current, 'resize'); } catch {}
      }, 50);
      return true;
    };

    const close = () => {
      setVisible(false);
      const wrap = wrapperRef.current;
      if (wrap) {
        wrap.style.opacity = '0';
        wrap.style.pointerEvents = 'none';
      }
      if (panoRef.current) {
        try { panoRef.current.setVisible(false); } catch {}
      }
      onClose?.();
    };

    useImperativeHandle(ref, () => ({
      open,
      close,
      isOpen: () => visible,
    }));

    // Base styles for overlay
    const baseStyle: React.CSSProperties = {
      position: 'absolute',
      inset: 0,
      zIndex: 50,
      background: '#000',
      transition: 'opacity 200ms ease',
      opacity: 0,
      pointerEvents: 'none',
    };

    return (
      <div ref={wrapperRef} style={baseStyle} aria-hidden={!visible} role="dialog">
        <div ref={containerRef} style={{ width: '100%', height: '100%' }} />
        {/* Close button */}
        <button
          onClick={close}
          aria-label="Exit Street View"
          title="Exit Street View"
          style={{
            position: 'absolute',
            top: 12,
            right: 12,
            zIndex: 60,
            background: 'rgba(0,0,0,0.65)',
            color: '#fff',
            border: '1px solid rgba(255,255,255,0.25)',
            borderRadius: 9999,
            width: 36,
            height: 36,
            display: 'inline-flex',
            alignItems: 'center',
            justifyContent: 'center',
            cursor: 'pointer'
          }}
        >
          <svg width="16" height="16" viewBox="0 0 24 24" fill="none" xmlns="http://www.w3.org/2000/svg">
            <path d="M6 6l12 12M18 6L6 18" stroke="currentColor" strokeWidth="2" strokeLinecap="round" />
          </svg>
        </button>
      </div>
    );
  }
);

GoogleStreetViewOverlay.displayName = 'GoogleStreetViewOverlay';


